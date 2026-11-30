/**
 * POST /api/fathom-webhook?c=<connection id>   (Fathom calls this; nobody is signed in)
 *
 * Fathom sends "new meeting content ready" after each recorded call (database migration 015).
 *   1. fathom_ingest   — the database checks Fathom's signature, saves the meeting as a draft
 *                        (once per recording) and notifies the manager who connected Fathom.
 *   2. the AI reads the transcript (./_ai.ts) and suggests action items
 *   3. fathom_save_ai  — signature checked again, suggestions stored on the draft.
 * The manager then reviews the draft in the app and saves it. No tasks are created here.
 *
 * Replies 2xx when the event was handled (or already handled), so Fathom does not resend it.
 */
import { extractActionItems, fail, isUuid, json, type Person } from './_ai.js'
import { missingFunction, rpc } from './_db.js'

const MAX_BODY = 3_000_000

interface IngestReply {
  draft_id: string
  is_new: boolean
  ai_status: 'pending' | 'done' | 'failed'
  ai_age_seconds: number
  title: string
  meeting_date: string
  transcript: string
  team: { id: string; name: string; aliases: string[] | null }[]
}

export async function POST(request: Request): Promise<Response> {
  try {
    const connection = new URL(request.url).searchParams.get('c')
    if (!isUuid(connection)) return fail(404, 'Unknown connection.')
    const msgId = request.headers.get('webhook-id') ?? ''
    const timestamp = Number(request.headers.get('webhook-timestamp') ?? '')
    const signature = request.headers.get('webhook-signature') ?? ''
    if (!msgId || !Number.isFinite(timestamp) || !signature) return fail(400, 'Missing webhook signature headers.')

    const raw = await request.text()
    if (raw.length > MAX_BODY) return fail(413, 'Too large.')

    const signed = { p_connection: connection, p_msg_id: msgId, p_timestamp: Math.trunc(timestamp), p_signature: signature, p_body: raw }
    const ingest = await rpc<IngestReply>('fathom_ingest', signed)
    if (!ingest.ok) {
      if (missingFunction(ingest)) return fail(503, 'Run database migration 015 first.')
      if (/unknown connection/.test(ingest.message)) return fail(410, 'This Fathom connection was removed in the app.')
      if (/signature|timestamp/.test(ingest.message)) return fail(401, 'Invalid signature.')
      if (/no longer a manager/.test(ingest.message)) return fail(403, 'The person who connected Fathom is no longer a manager.')
      console.error('fathom_ingest failed', ingest.status, ingest.code, ingest.message)
      return fail(500, 'Could not save the meeting.')
    }
    const info = ingest.data

    // Already read (or being read by an earlier delivery of the same event): nothing more to do.
    const needsAi = info.ai_status === 'pending' && (info.is_new || info.ai_age_seconds > 120)
    if (!needsAi) return json(200, { ok: true, draft_id: info.draft_id })

    const people: Person[] = info.team.map((p) => ({ id: p.id, name: p.name, aliases: (p.aliases ?? []).slice(0, 10) }))
    const result = await extractActionItems(people, info.transcript, info.title, info.meeting_date)
    let payload: Record<string, unknown>
    if (result instanceof Response) {
      const e = (await result.json().catch(() => ({}))) as { error?: string }
      payload = { error: e.error ?? 'The AI could not read this transcript.' }
    } else {
      payload = { summary: result.summary, items: result.items }
    }
    const saved = await rpc('fathom_save_ai', { ...signed, p_result: payload })
    if (!saved.ok) console.error('fathom_save_ai failed', saved.status, saved.code, saved.message)
    return json(200, { ok: true, draft_id: info.draft_id })
  } catch (err) {
    console.error('fathom-webhook failed', err)
    return fail(500, 'Something went wrong.')
  }
}
