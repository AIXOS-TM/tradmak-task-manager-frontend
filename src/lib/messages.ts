/**
 * Project messages + replies (migration 024). Readers return null before 024 runs.
 */
import { ApiError, check, client, fetchByIds, me, refOf } from './api'
import type { ProfileRow } from './rows'
import type { UserRef } from './types'

export const NEEDS_024 = 'This needs a database update: run database/migrations/024_prefs_messages.sql in the Supabase SQL Editor.'
const isMissing = (err: { code?: string; message?: string } | null) =>
  !!err &&
  (err.code === '42P01' || err.code === 'PGRST205' || err.code === '42703' ||
    /does not exist|could not find the table|schema cache/i.test(err.message ?? ''))
type Res = { data: unknown; error: { code?: string; message?: string } | null }
function ok<T>(res: Res, what: string): T {
  if (isMissing(res.error)) throw new ApiError(500, NEEDS_024)
  return check<T>(res as never, what)
}

export interface ProjectMessage {
  id: string
  project_id: string
  title: string
  body: string
  pinned: boolean
  author: UserRef | null
  author_id: string
  created_at: string
  updated_at: string
  last_reply_at: string | null
  reply_count: number
}
export interface MessageReply {
  id: string
  message_id: string
  body: string
  author: UserRef | null
  author_id: string
  created_at: string
  updated_at: string
}

type MessageRow = Omit<ProjectMessage, 'author' | 'reply_count'>
type ReplyRow = Omit<MessageReply, 'author'>

async function list(projectId: string): Promise<ProjectMessage[] | null> {
  const res = await client().from('project_messages').select('*').eq('project_id', projectId).order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(200)
  if (isMissing(res.error)) return null
  const rows = check<MessageRow[]>(res, 'load messages')
  const [people, replies] = await Promise.all([
    fetchByIds<ProfileRow>('profiles', rows.map((r) => r.author_id)),
    rows.length
      ? client().from('project_message_replies').select('message_id').in('message_id', rows.map((r) => r.id)).limit(5000)
      : Promise.resolve({ data: [], error: null }),
  ])
  const counts = new Map<string, number>()
  for (const r of check<{ message_id: string }[]>(replies as never, 'load replies')) counts.set(r.message_id, (counts.get(r.message_id) ?? 0) + 1)
  return rows.map((r) => ({ ...r, author: refOf(people, r.author_id), reply_count: counts.get(r.id) ?? 0 }))
}

async function replies(messageId: string): Promise<MessageReply[]> {
  const rows = ok<ReplyRow[]>(await client().from('project_message_replies').select('*').eq('message_id', messageId).order('created_at'), 'load replies')
  const people = await fetchByIds<ProfileRow>('profiles', rows.map((r) => r.author_id))
  return rows.map((r) => ({ ...r, author: refOf(people, r.author_id) }))
}

async function post(projectId: string, title: string, body: string): Promise<string> {
  const res = await client().from('project_messages').insert({ project_id: projectId, title: title.trim(), body: body.trim(), author_id: await me() }).select('id').single()
  return ok<{ id: string }>(res, 'post the message').id
}
async function update(id: string, patch: { title?: string; body?: string; pinned?: boolean }): Promise<void> {
  const rows = ok<{ id: string }[]>(await client().from('project_messages').update(patch).eq('id', id).select('id'), 'save the message')
  if (!rows.length) throw new ApiError(403, 'You can only change your own messages.')
}
async function remove(id: string): Promise<void> {
  ok(await client().from('project_messages').delete().eq('id', id), 'delete the message')
}
async function reply(messageId: string, body: string): Promise<void> {
  ok(await client().from('project_message_replies').insert({ message_id: messageId, body: body.trim(), author_id: await me() }), 'post the reply')
}
async function removeReply(id: string): Promise<void> {
  ok(await client().from('project_message_replies').delete().eq('id', id), 'delete the reply')
}

export const messages = { list, replies, post, update, remove, reply, removeReply }
