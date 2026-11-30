/**
 * POST /api/fathom-connect   (signed-in managers)
 *
 * Body:   { workspace_id, api_key }     Header: Authorization: Bearer <Supabase access token>
 * Reply:  { connection_id, destination_url }
 *
 * Creates a webhook in the manager's Fathom account that points at /api/fathom-webhook, and stores
 * Fathom's webhook secret in the database (fathom_connect, migration 015). The Fathom API key is
 * used for this one call only and is NOT stored anywhere.
 *
 * Optional server env: PUBLIC_APP_URL (e.g. https://tasks.example.com) — the address Fathom should
 * call. Defaults to the address this request came in on.
 */
import { randomUUID } from 'node:crypto'
import { env, fail, isUuid, json, loadTeam } from './_ai.js'
import { missingFunction, rpc } from './_db.js'

const FATHOM_API = 'https://api.fathom.ai/external/v1'

export async function POST(request: Request): Promise<Response> {
  try {
    const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
    if (!token) return fail(401, 'Sign in first.')
    let body: { workspace_id?: unknown; api_key?: unknown }
    try {
      body = (await request.json()) as typeof body
    } catch {
      return fail(400, 'The request was not valid JSON.')
    }
    if (!isUuid(body.workspace_id)) return fail(400, 'Pick an organization.')
    const apiKey = typeof body.api_key === 'string' ? body.api_key.trim() : ''
    if (apiKey.length < 10 || apiKey.length > 500 || /\s/.test(apiKey)) return fail(400, 'Paste your Fathom API key (Fathom → Settings → API Access).')

    // Only managers of this organization (loadTeam checks the role with the user's own token).
    const team = await loadTeam(token, body.workspace_id)
    if (team instanceof Response) return team

    const origin = (env('PUBLIC_APP_URL') || new URL(request.url).origin).replace(/\/+$/, '')
    if (/^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(origin)) {
      return fail(400, 'Fathom cannot reach a site running on your own computer. Connect Fathom from the live site.')
    }
    const id = randomUUID()
    const destination = `${origin}/api/fathom-webhook?c=${id}`

    const created = await fetch(`${FATHOM_API}/webhooks`, {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        destination_url: destination,
        include_transcript: true,
        include_summary: false,
        include_action_items: false,
        include_crm_matches: false,
        triggered_for: ['my_recordings'],
      }),
    })
    if (!created.ok) {
      const detail = await created.text().catch(() => '')
      console.error('fathom create webhook failed', created.status, detail.slice(0, 300))
      if (created.status === 401 || created.status === 403) return fail(400, 'Fathom did not accept that API key. Copy it again from Fathom → Settings → API Access.')
      if (created.status === 429) return fail(429, 'Fathom is busy. Try again in a minute.')
      return fail(502, 'Fathom could not create the connection right now. Try again in a minute.')
    }
    const hook = (await created.json()) as { id?: string; secret?: string }
    if (!hook.secret) return fail(502, 'Fathom did not send back a webhook secret.')

    const saved = await rpc<string>('fathom_connect', { p_id: id, p_workspace_id: body.workspace_id, p_secret: hook.secret, p_webhook_id: hook.id ?? '' }, token)
    if (!saved.ok) {
      // Don't leave a webhook behind in Fathom that the app can't verify.
      if (hook.id) await fetch(`${FATHOM_API}/webhooks/${encodeURIComponent(hook.id)}`, { method: 'DELETE', headers: { 'x-api-key': apiKey } }).catch(() => {})
      if (missingFunction(saved)) return fail(503, 'This needs a database update: run database/migrations/015_fathom.sql in the Supabase SQL Editor.')
      return fail(saved.status === 403 ? 403 : 500, saved.message || 'Could not save the connection.')
    }
    return json(200, { connection_id: id, destination_url: destination })
  } catch (err) {
    console.error('fathom-connect failed', err)
    return fail(500, 'Something went wrong while connecting Fathom.')
  }
}
