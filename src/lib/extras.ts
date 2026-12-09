/**
 * Time tracking, budgets, custom fields, automations, project files and the inbox (migration 017).
 * Before migration 017 runs, readers return null ("not set up yet") and the screens say so.
 */
import { ApiError, ATTACHMENT_BUCKET, ATTACHMENT_LINK_SECONDS, check, client, fetchByIds, me, refOf } from './api'
import type { ProfileRow, TaskRow } from './rows'
import type { UserRef } from './types'

export const NEEDS_017 = 'This needs a database update: run database/migrations/017_time_budgets_fields_automations.sql in the Supabase SQL Editor.'
const isMissing = (err: { code?: string; message?: string } | null) =>
  !!err && (err.code === '42P01' || err.code === 'PGRST205' || err.code === '42703' || err.code === 'PGRST204' || /does not exist|could not find the table|schema cache/i.test(err.message ?? ''))
const need = (err: { code?: string; message?: string } | null) => {
  if (isMissing(err)) throw new ApiError(500, NEEDS_017)
}
export const TIME_CHANGED = 'tt-time-changed'
const timeChanged = () => window.dispatchEvent(new Event(TIME_CHANGED))

// ---------------------------------------------------------------------------
// Time entries
// ---------------------------------------------------------------------------

export interface TimeEntry {
  id: string
  user_id: string
  project_id: string | null
  task_id: string | null
  work_date: string
  minutes: number
  note: string
  billable: boolean
  created_at: string
  user: UserRef | null
  task: { id: string; title: string } | null
  project: { id: string; name: string; color: string } | null
}

interface TimeRow {
  id: string
  user_id: string
  project_id: string | null
  task_id: string | null
  work_date: string
  minutes: number
  note: string
  billable: boolean
  created_at: string
}

async function hydrateTime(rows: TimeRow[]): Promise<TimeEntry[]> {
  const [profiles, tasks, projects] = await Promise.all([
    fetchByIds<ProfileRow>('profiles', rows.map((r) => r.user_id)),
    fetchByIds<TaskRow>('tasks', rows.map((r) => r.task_id)),
    fetchByIds<{ id: string; name: string; color: string }>('projects', rows.map((r) => r.project_id)),
  ])
  return rows.map((r) => {
    const t = r.task_id ? tasks.get(r.task_id) : undefined
    const p = r.project_id ? projects.get(r.project_id) : undefined
    return { ...r, user: refOf(profiles, r.user_id), task: t ? { id: t.id, title: t.title } : null, project: p ? { id: p.id, name: p.name, color: p.color } : null }
  })
}

/** Time in a date range. who: 'me' (default), 'all' (what I may see), or a project. */
async function timeEntries(opts: { from: string; to: string; who?: 'me' | 'all'; projectId?: string; taskId?: string }): Promise<TimeEntry[] | null> {
  let q = client().from('time_entries').select('*').gte('work_date', opts.from).lte('work_date', opts.to)
  if ((opts.who ?? 'me') === 'me' && !opts.projectId && !opts.taskId) q = q.eq('user_id', await me())
  if (opts.projectId) q = q.eq('project_id', opts.projectId)
  if (opts.taskId) q = q.eq('task_id', opts.taskId)
  const res = await q.order('work_date', { ascending: false }).order('created_at', { ascending: false }).limit(5000)
  if (isMissing(res.error)) return null
  return hydrateTime(check<TimeRow[]>(res, 'load time'))
}

async function taskTime(taskId: string): Promise<TimeEntry[] | null> {
  return timeEntries({ from: '2000-01-01', to: '2999-12-31', taskId })
}

type TimeInput = { work_date: string; minutes: number; note?: string; billable?: boolean; task_id?: string | null; project_id?: string | null }

/**
 * Your own time in a week you have submitted (or that was approved) is locked until the
 * timesheet is withdrawn or re-opened. The database enforces this too (migration 025);
 * checking here gives a clear message straight away.
 */
async function assertWeekOpen(workDate: string | undefined, projectId: string | null | undefined): Promise<void> {
  if (!workDate) return
  const d = new Date(`${workDate}T00:00:00Z`)
  const earliest = new Date(d.getTime() - 6 * 86400_000).toISOString().slice(0, 10)
  let q = client().from('timesheets').select('status, week_start, workspace_id').eq('user_id', await me()).in('status', ['submitted', 'approved']).gte('week_start', earliest).lte('week_start', workDate)
  if (projectId) {
    const p = await client().from('projects').select('workspace_id').eq('id', projectId).maybeSingle()
    const ws = (p.data as { workspace_id?: string } | null)?.workspace_id
    if (ws) q = q.eq('workspace_id', ws)
  }
  const res = await q.limit(1)
  if (res.error) return // timesheets not set up yet: nothing to lock
  const row = (res.data as { status: string }[] | null)?.[0]
  if (row) {
    throw new ApiError(
      409,
      row.status === 'approved'
        ? "This week's timesheet is approved and locked. Ask a manager to re-open it."
        : "You've submitted this week's timesheet. Withdraw it on Time → Timesheets to change its time.",
    )
  }
}

async function logTime(input: TimeInput): Promise<void> {
  if (!(input.minutes >= 1 && input.minutes <= 1440)) throw new ApiError(400, 'Enter between 1 minute and 24 hours.')
  await assertWeekOpen(input.work_date, input.project_id)
  const res = await client().from('time_entries').insert({ user_id: await me(), ...input, note: input.note?.trim() ?? '' })
  need(res.error)
  check(res, 'log this time')
  timeChanged()
}

async function ownEntry(id: string): Promise<{ work_date: string; project_id: string | null } | null> {
  const res = await client().from('time_entries').select('work_date, project_id, user_id').eq('id', id).maybeSingle()
  const row = res.data as { work_date: string; project_id: string | null; user_id: string } | null
  return row && row.user_id === (await me()) ? row : null
}

async function updateTime(id: string, patch: Partial<TimeInput>): Promise<void> {
  const before = await ownEntry(id)
  if (before) await assertWeekOpen(before.work_date, before.project_id)
  if (patch.work_date) await assertWeekOpen(patch.work_date, patch.project_id ?? before?.project_id)
  const rows = check<{ id: string }[]>(await client().from('time_entries').update(patch).eq('id', id).select('id'), 'change this time entry')
  if (rows.length === 0) throw new ApiError(403, 'You can only change your own time.')
  timeChanged()
}

async function deleteTime(id: string): Promise<void> {
  const before = await ownEntry(id)
  if (before) await assertWeekOpen(before.work_date, before.project_id)
  const rows = check<{ id: string }[]>(await client().from('time_entries').delete().eq('id', id).select('id'), 'delete this time entry')
  if (rows.length === 0) throw new ApiError(403, 'You can only delete your own time.')
  timeChanged()
}

// ---------------------------------------------------------------------------
// Timer
// ---------------------------------------------------------------------------

export interface RunningTimer {
  user_id: string
  project_id: string | null
  task_id: string | null
  note: string
  started_at: string
  task: { id: string; title: string } | null
}

async function timer(): Promise<RunningTimer | null | undefined> {
  const res = await client().from('time_timers').select('*').eq('user_id', await me()).maybeSingle()
  if (isMissing(res.error)) return undefined // not set up
  const row = check<Omit<RunningTimer, 'task'> | null>(res, 'load your timer')
  if (!row) return null
  const t = row.task_id ? (await fetchByIds<TaskRow>('tasks', [row.task_id])).get(row.task_id) : undefined
  return { ...row, task: t ? { id: t.id, title: t.title } : null }
}

async function startTimer(input: { task_id?: string | null; project_id?: string | null; note?: string }): Promise<void> {
  const uid = await me()
  const res = await client().from('time_timers').upsert({ user_id: uid, task_id: input.task_id ?? null, project_id: input.project_id ?? null, note: input.note ?? '', started_at: new Date().toISOString() })
  need(res.error)
  check(res, 'start the timer')
  timeChanged()
}

/** Stops the timer and logs the time (at least 1 minute). Returns the minutes logged. */
async function stopTimer(save = true): Promise<number> {
  const t = await timer()
  if (!t) return 0
  const minutes = Math.max(1, Math.min(1440, Math.round((Date.now() - new Date(t.started_at).getTime()) / 60000)))
  if (save) await logTime({ work_date: localDate(new Date(t.started_at)), minutes, note: t.note, task_id: t.task_id, project_id: t.task_id ? null : t.project_id })
  check(await client().from('time_timers').delete().eq('user_id', t.user_id), 'stop the timer')
  timeChanged()
  return save ? minutes : 0
}

export function localDate(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

// ---------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------

export interface Budget {
  project_id: string
  kind: 'hours' | 'money'
  amount: number
  hourly_rate: number | null
  currency: string
}

async function budget(projectId: string): Promise<Budget | null | undefined> {
  const res = await client().from('project_budgets').select('*').eq('project_id', projectId).maybeSingle()
  if (isMissing(res.error)) return undefined
  const row = check<Budget | null>(res, 'load the budget')
  return row ? { ...row, amount: Number(row.amount), hourly_rate: row.hourly_rate === null ? null : Number(row.hourly_rate) } : null
}

async function saveBudget(b: Budget): Promise<void> {
  const res = await client().from('project_budgets').upsert({ ...b, updated_at: new Date().toISOString() })
  need(res.error)
  check(res, 'save the budget')
}

async function deleteBudget(projectId: string): Promise<void> {
  check(await client().from('project_budgets').delete().eq('project_id', projectId), 'remove the budget')
}

// ---------------------------------------------------------------------------
// Custom fields
// ---------------------------------------------------------------------------

export type FieldKind = 'text' | 'number' | 'date' | 'select' | 'checkbox'
export interface CustomField {
  id: string
  project_id: string
  name: string
  kind: FieldKind
  options: string[]
  position: number
}

async function fields(projectId: string): Promise<CustomField[] | null> {
  const res = await client().from('custom_fields').select('*').eq('project_id', projectId).order('position').order('created_at')
  if (isMissing(res.error)) return null
  return check<CustomField[]>(res, 'load custom fields')
}

async function saveField(f: Omit<CustomField, 'id'> & { id?: string }): Promise<void> {
  const body = { project_id: f.project_id, name: f.name.trim(), kind: f.kind, options: f.kind === 'select' ? f.options.map((o) => o.trim()).filter(Boolean) : [], position: f.position }
  const res = f.id ? await client().from('custom_fields').update(body).eq('id', f.id) : await client().from('custom_fields').insert(body)
  need(res.error)
  check(res, 'save this field')
}

async function deleteField(id: string): Promise<void> {
  check(await client().from('custom_fields').delete().eq('id', id), 'delete this field')
}

/** taskId → fieldId → value, for the given tasks. */
async function fieldValues(taskIds: string[]): Promise<Map<string, Map<string, string>>> {
  const out = new Map<string, Map<string, string>>()
  if (taskIds.length === 0) return out
  const res = await client().from('task_field_values').select('task_id, field_id, value').in('task_id', taskIds)
  if (isMissing(res.error)) return out
  for (const r of check<{ task_id: string; field_id: string; value: string }[]>(res, 'load field values')) {
    if (!out.has(r.task_id)) out.set(r.task_id, new Map())
    out.get(r.task_id)!.set(r.field_id, r.value)
  }
  return out
}

async function setFieldValue(taskId: string, fieldId: string, value: string | null): Promise<void> {
  const db = client()
  const res = value === null || value === '' ? await db.from('task_field_values').delete().eq('task_id', taskId).eq('field_id', fieldId) : await db.from('task_field_values').upsert({ task_id: taskId, field_id: fieldId, value })
  need(res.error)
  check(res, 'save this field')
}

// ---------------------------------------------------------------------------
// Automations
// ---------------------------------------------------------------------------

export type TriggerKind = 'task_created' | 'status_changed' | 'priority_changed' | 'assigned'
export type ActionKind = 'assign' | 'set_priority' | 'set_status' | 'set_milestone' | 'notify'
export interface AutomationRule {
  id: string
  project_id: string
  name: string
  enabled: boolean
  trigger_kind: TriggerKind
  trigger_value: string
  action_kind: ActionKind
  action_value: string
  run_count: number
  last_run_at: string | null
}

async function rules(projectId: string): Promise<AutomationRule[] | null> {
  const res = await client().from('automation_rules').select('*').eq('project_id', projectId).order('created_at')
  if (isMissing(res.error)) return null
  return check<AutomationRule[]>(res, 'load automations')
}

/** Every automation I can see, across projects (for the top-bar Automations panel). */
async function allRules(): Promise<AutomationRule[] | null> {
  const res = await client().from('automation_rules').select('*').order('created_at', { ascending: false }).limit(500)
  if (isMissing(res.error)) return null
  return check<AutomationRule[]>(res, 'load automations')
}

async function saveRule(r: Omit<AutomationRule, 'id' | 'run_count' | 'last_run_at'> & { id?: string }): Promise<void> {
  const { id, ...body } = r
  const res = id ? await client().from('automation_rules').update(body).eq('id', id) : await client().from('automation_rules').insert(body)
  need(res.error)
  check(res, 'save this automation')
}

async function deleteRule(id: string): Promise<void> {
  check(await client().from('automation_rules').delete().eq('id', id), 'delete this automation')
}

// ---------------------------------------------------------------------------
// Project files (every attachment on the project's task comments)
// ---------------------------------------------------------------------------

export interface ProjectFile {
  id: string
  file_name: string
  mime_type: string
  size_bytes: number
  created_at: string
  url: string | null
  task: { id: string; title: string } | null
  uploader: UserRef | null
}

async function projectFiles(projectId: string): Promise<ProjectFile[]> {
  const db = client()
  const tasks = check<{ id: string; title: string }[]>(await db.from('tasks').select('id, title').eq('project_id', projectId), 'load tasks')
  if (tasks.length === 0) return []
  const res = await db.from('comment_attachments').select('*').in('task_id', tasks.map((t) => t.id)).order('created_at', { ascending: false })
  if (res.error) return []
  const rows = (res.data ?? []) as { id: string; task_id: string; uploaded_by: string | null; file_name: string; storage_path: string; mime_type: string; size_bytes: number; created_at: string }[]
  if (rows.length === 0) return []
  const [signed, profiles] = await Promise.all([
    db.storage.from(ATTACHMENT_BUCKET).createSignedUrls(rows.map((r) => r.storage_path), ATTACHMENT_LINK_SECONDS),
    fetchByIds<ProfileRow>('profiles', rows.map((r) => r.uploaded_by)),
  ])
  const urls = new Map((signed.data ?? []).map((s) => [s.path, s.signedUrl]))
  const byId = new Map(tasks.map((t) => [t.id, t]))
  return rows.map((r) => ({
    id: r.id,
    file_name: r.file_name,
    mime_type: r.mime_type,
    size_bytes: Number(r.size_bytes),
    created_at: r.created_at,
    url: urls.get(r.storage_path) ?? null,
    task: byId.get(r.task_id) ?? null,
    uploader: refOf(profiles, r.uploaded_by),
  }))
}

// ---------------------------------------------------------------------------
// Inbox (archive)
// ---------------------------------------------------------------------------

async function archiveNotifications(ids: string[], archived: boolean): Promise<void> {
  if (ids.length === 0) return
  const res = await client().from('notifications').update({ archived_at: archived ? new Date().toISOString() : null, ...(archived ? { read_at: new Date().toISOString() } : {}) }).in('id', ids)
  need(res.error)
  check(res, archived ? 'archive' : 'move back to the inbox')
}

async function markUnread(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  check(await client().from('notifications').update({ read_at: null }).in('id', ids), 'mark as unread')
}

export const extras = {
  timeEntries, taskTime, logTime, updateTime, deleteTime,
  timer, startTimer, stopTimer,
  budget, saveBudget, deleteBudget,
  fields, saveField, deleteField, fieldValues, setFieldValue,
  rules, allRules, saveRule, deleteRule,
  projectFiles,
  archiveNotifications, markUnread,
}

/** "1h 30m", "1.5", "90m", "1:30" → minutes. null if it can't be read. */
export function parseDuration(input: string): number | null {
  const s = input.trim().toLowerCase()
  if (!s) return null
  let m: RegExpMatchArray | null
  if ((m = s.match(/^(\d+):(\d{1,2})$/))) return Number(m[1]) * 60 + Number(m[2])
  if ((m = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?$/)) && (m[1] || m[2])) return Math.round(Number(m[1] ?? 0) * 60) + Number(m[2] ?? 0)
  if ((m = s.match(/^(\d+(?:\.\d+)?)$/))) return Math.round(Number(m[1]) * 60)
  return null
}

export function formatHours(minutes: number): string {
  if (!minutes) return '0h'
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`
}
