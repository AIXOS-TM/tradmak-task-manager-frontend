/**
 * POST /api/extract-action-items  (Vercel serverless function; `npm run dev` serves it too)
 *
 * Reads a meeting transcript with AI (Google Gemini or OpenAI) and returns suggested action items. It saves nothing:
 * the manager reviews the suggestions in the app, and the app saves them with save_meeting
 * (database migration 014).
 *
 * Body:   { workspace_id, transcript, title?, meeting_date? (YYYY-MM-DD) }
 * Header: Authorization: Bearer <the signed-in user's Supabase access token>
 * Reply:  { summary, items: [{ title, description, assignee_id, owner_name, speaker_id, speaker_name,
 *           quote, timestamp, due_date, priority, confidence, note }], model }
 *
 * The AI part lives in ./_ai.ts (GEMINI_API_KEY / OPENAI_API_KEY, server-only).
 * It also reads NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (already set for the app)
 * to check who is asking. Only admins, owners and managers of the organization may use it.
 */

import { extractActionItems, fail, isIsoDate, isUuid, loadTeam, MAX_TRANSCRIPT, text, json } from './_ai.js'

export async function POST(request: Request): Promise<Response> {
  try {
    const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
    if (!token) return fail(401, 'Sign in first.')

    let body: { workspace_id?: unknown; transcript?: unknown; title?: unknown; meeting_date?: unknown }
    try {
      body = (await request.json()) as typeof body
    } catch {
      return fail(400, 'The request was not valid JSON.')
    }
    if (!isUuid(body.workspace_id)) return fail(400, 'Pick an organization.')
    const transcript = typeof body.transcript === 'string' ? body.transcript.trim() : ''
    if (transcript.length < 20) return fail(400, 'Paste the meeting transcript first.')
    if (transcript.length > MAX_TRANSCRIPT) {
      return fail(413, `The transcript is too long for one go (${transcript.length.toLocaleString('en-US')} characters, the limit is ${MAX_TRANSCRIPT.toLocaleString('en-US')}). Split the meeting into parts.`)
    }
    const meetingDate = isIsoDate(body.meeting_date) ? body.meeting_date : new Date().toISOString().slice(0, 10)
    const title = text(body.title, 200)

    const team = await loadTeam(token, body.workspace_id)
    if (team instanceof Response) return team

    const result = await extractActionItems(team.people, transcript, title, meetingDate)
    if (result instanceof Response) return result
    return json(200, result)
  } catch (err) {
    console.error('extract-action-items failed', err)
    return fail(500, 'Something went wrong while reading the transcript.')
  }
}
