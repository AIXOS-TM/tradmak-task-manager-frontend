/**
 * Sign-up approval (migration 026): people who sign up wait until the website admin approves them.
 * Readers return null before 026 runs.
 */
import { ApiError, check, client } from './api'
import type { ApprovalStatus } from './types'

export const NEEDS_026 = 'This needs a database update: run database/migrations/026_site_admin_signup_approval.sql in the Supabase SQL Editor.'
const isMissing = (err: { code?: string; message?: string } | null) =>
  !!err && (err.code === '42P01' || err.code === 'PGRST205' || err.code === 'PGRST202' || err.code === '42883' || /does not exist|could not find/i.test(err.message ?? ''))

export interface SignupRequest {
  user_id: string
  name: string
  email: string
  job_title: string
  phone: string
  message: string
  status: ApprovalStatus
  decided_at: string | null
  decision_note: string
  workspace_id: string | null
  created_at: string
}

/** Every request (admin only; RLS returns just your own otherwise), newest first. */
async function list(): Promise<SignupRequest[] | null> {
  const res = await client().from('signup_requests').select('*').order('created_at', { ascending: false }).limit(500)
  if (isMissing(res.error)) return null
  return check<SignupRequest[]>(res, 'load sign-up requests')
}

/** Your own request: shown on the "waiting for approval" screen. */
async function mine(): Promise<SignupRequest | null> {
  const res = await client().from('signup_requests').select('*').limit(1).maybeSingle()
  if (res.error) return null
  return res.data as SignupRequest | null
}

/** Every organization (the admin picks where an approved person goes). */
async function organizations(): Promise<{ id: string; name: string }[]> {
  return check<{ id: string; name: string }[]>(await client().from('workspaces').select('id, name').order('name'), 'load organizations')
}

async function decide(userId: string, approve: boolean, opts: { workspaceId?: string; role?: 'manager' | 'member'; note?: string } = {}): Promise<void> {
  const res = await client().rpc('decide_signup', { p_user: userId, p_approve: approve, p_workspace: opts.workspaceId ?? null, p_role: opts.role ?? null, p_note: opts.note ?? '' })
  if (isMissing(res.error)) throw new ApiError(500, NEEDS_026)
  check(res, approve ? 'approve this person' : 'reject this request')
}

export const NEEDS_027 = 'This needs a database update: run database/migrations/027_request_access_existing_account.sql in the Supabase SQL Editor.'

/** Signed in with an account made in another project: ask to join Task Manager (migration 027). */
async function requestAccess(details: { name: string; jobTitle: string; phone: string; message: string }): Promise<void> {
  const res = await client().rpc('request_access', {
    p_name: details.name.trim(),
    p_job_title: details.jobTitle.trim(),
    p_phone: details.phone.trim(),
    p_message: details.message.trim(),
  })
  if (isMissing(res.error)) throw new ApiError(500, NEEDS_027)
  check(res, 'send your request')
}

async function callEmail(token: string | undefined, body: object): Promise<{ sent: boolean; to?: string }> {
  const t = token ?? (await client().auth.getSession()).data.session?.access_token
  if (!t) throw new ApiError(401, 'Your session has expired. Sign in again.')
  let res: Response
  try {
    res = await fetch('/api/signup-email', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: JSON.stringify(body) })
  } catch {
    throw new ApiError(0, 'Could not reach the server to send the email.')
  }
  const data = (await res.json().catch(() => null)) as { sent?: boolean; to?: string; error?: string } | null
  if (!res.ok) throw new ApiError(res.status, data?.error ?? (res.status === 404 ? 'The email service is not deployed yet.' : `Sending the email failed (${res.status}).`))
  return { sent: !!data?.sent, to: data?.to }
}

/** Right after signing up: tell the admin by email. Never throws (the in-app notification is enough). */
export async function notifyAdminOfSignup(token: string): Promise<void> {
  try {
    await callEmail(token, { kind: 'new' })
  } catch {
    // email not set up yet: the admin still gets the notification in the app
  }
}

export const signups = {
  list,
  mine,
  organizations,
  decide,
  requestAccess,
  /** After a decision: email the person the result. */
  emailDecision: (userId: string) => callEmail(undefined, { kind: 'decision', user_id: userId }),
  /** Admin: check the SMTP settings with a test email to yourself. */
  emailTest: () => callEmail(undefined, { kind: 'test' }),
}
