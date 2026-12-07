/**
 * Task power features (migration 019): subtasks, dependencies, followers, reminders, tags,
 * saved filters, and moving / copying / duplicating tasks.
 * Before migration 019 runs, readers return null ("not set up yet") and the screens say so.
 */
import { api, ApiError, check, client, fetchByIds, hydrateTasks, me, refOf } from './api'
import type { ProfileRow, TaskRow } from './rows'
import type { Task, UserRef } from './types'

export const NEEDS_019 = 'This needs a database update: run database/migrations/019_task_power.sql in the Supabase SQL Editor.'
const isMissing = (err: { code?: string; message?: string } | null) =>
  !!err &&
  (err.code === '42P01' || err.code === 'PGRST205' || err.code === 'PGRST202' || err.code === '42703' || err.code === 'PGRST204' || err.code === '42883' ||
    /does not exist|could not find the (table|function)|schema cache/i.test(err.message ?? ''))
const need = (err: { code?: string; message?: string } | null) => {
  if (isMissing(err)) throw new ApiError(500, NEEDS_019)
}

// ---------------------------------------------------------------------------
// Subtasks
// ---------------------------------------------------------------------------

async function subtasks(parentId: string): Promise<Task[] | null> {
  const res = await client().from('tasks').select('*').eq('parent_task_id', parentId).order('created_at')
  if (isMissing(res.error)) return null
  return hydrateTasks(check<TaskRow[]>(res, 'load subtasks'))
}

async function addSubtask(parent: Task, title: string, assigneeId?: string | null): Promise<Task> {
  if (!parent.project_id) throw new ApiError(400, 'Personal tasks have no subtasks. Add a checklist in the description instead.')
  try {
    return await api.createTask({ title, project_id: parent.project_id, list_id: parent.list_id ?? undefined, parent_task_id: parent.id, assignee_id: assigneeId })
  } catch (err) {
    if (err instanceof ApiError && /parent_task_id|schema cache/i.test(err.message)) throw new ApiError(500, NEEDS_019)
    throw err
  }
}

// ---------------------------------------------------------------------------
// Dependencies
// ---------------------------------------------------------------------------

export interface Dependency {
  task_id: string
  depends_on_id: string
}

/** All dependencies touching these tasks (null before migration 019). */
async function dependencies(taskIds: string[]): Promise<Dependency[] | null> {
  if (taskIds.length === 0) return []
  const out: Dependency[] = []
  for (let i = 0; i < taskIds.length; i += 150) {
    const ids = taskIds.slice(i, i + 150)
    const res = await client().from('task_dependencies').select('task_id, depends_on_id').or(`task_id.in.(${ids.join(',')}),depends_on_id.in.(${ids.join(',')})`)
    if (isMissing(res.error)) return null
    out.push(...check<Dependency[]>(res, 'load dependencies'))
  }
  const seen = new Set<string>()
  return out.filter((d) => {
    const k = `${d.task_id}>${d.depends_on_id}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

async function addDependency(taskId: string, dependsOnId: string): Promise<void> {
  const res = await client().from('task_dependencies').insert({ task_id: taskId, depends_on_id: dependsOnId, created_by: await me() })
  need(res.error)
  if (res.error?.code === '23505') return // already there
  check(res, 'add this dependency')
}

async function removeDependency(taskId: string, dependsOnId: string): Promise<void> {
  check(await client().from('task_dependencies').delete().eq('task_id', taskId).eq('depends_on_id', dependsOnId), 'remove this dependency')
}

/** Ids of tasks that wait on an unfinished task. */
export function blockedIds(deps: Dependency[] | null | undefined, tasks: Pick<Task, 'id' | 'status'>[]): Set<string> {
  const open = new Set(tasks.filter((t) => t.status !== 'done').map((t) => t.id))
  return new Set((deps ?? []).filter((d) => open.has(d.depends_on_id)).map((d) => d.task_id))
}

// ---------------------------------------------------------------------------
// Followers
// ---------------------------------------------------------------------------

async function followers(taskId: string): Promise<UserRef[] | null> {
  const res = await client().from('task_followers').select('user_id').eq('task_id', taskId)
  if (isMissing(res.error)) return null
  const rows = check<{ user_id: string }[]>(res, 'load followers')
  const profiles = await fetchByIds<ProfileRow>('profiles', rows.map((r) => r.user_id))
  return rows.map((r) => refOf(profiles, r.user_id)).filter((u): u is UserRef => !!u)
}

async function follow(taskId: string, userId?: string): Promise<void> {
  const res = await client().from('task_followers').insert({ task_id: taskId, user_id: userId ?? (await me()) })
  need(res.error)
  if (res.error?.code === '23505') return
  check(res, 'follow this task')
}

async function unfollow(taskId: string, userId?: string): Promise<void> {
  check(await client().from('task_followers').delete().eq('task_id', taskId).eq('user_id', userId ?? (await me())), 'unfollow this task')
}

// ---------------------------------------------------------------------------
// Reminders
// ---------------------------------------------------------------------------

export interface Reminder {
  id: string
  task_id: string
  remind_at: string
  note: string
  sent_at: string | null
}

async function reminders(taskId: string): Promise<Reminder[] | null> {
  const res = await client().from('task_reminders').select('id, task_id, remind_at, note, sent_at').eq('task_id', taskId).eq('user_id', await me()).order('remind_at')
  if (isMissing(res.error)) return null
  return check<Reminder[]>(res, 'load reminders')
}

async function addReminder(taskId: string, at: Date, note = ''): Promise<void> {
  const res = await client().from('task_reminders').insert({ task_id: taskId, remind_at: at.toISOString(), note: note.trim() })
  need(res.error)
  check(res, 'set this reminder')
}

async function deleteReminder(id: string): Promise<void> {
  check(await client().from('task_reminders').delete().eq('id', id), 'remove this reminder')
}

/** Turns due reminders into notifications. Safe to call often; 0 before migration 019. */
async function runReminders(): Promise<number> {
  const res = await client().rpc('run_my_reminders')
  if (res.error) return 0
  return Number(res.data ?? 0)
}

/** Quick picks like Teamwork: later today, tomorrow morning, next Monday, on the due date. */
export function reminderPresets(due: string | null): { label: string; at: Date }[] {
  const now = new Date()
  const later = new Date(now.getTime() + 3 * 3600_000)
  const tomorrow = new Date(now)
  tomorrow.setDate(now.getDate() + 1)
  tomorrow.setHours(9, 0, 0, 0)
  const monday = new Date(now)
  monday.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7))
  monday.setHours(9, 0, 0, 0)
  const out = [
    { label: 'Later today', at: later },
    { label: 'Tomorrow, 9:00', at: tomorrow },
    { label: 'Next Monday, 9:00', at: monday },
  ]
  if (due) {
    const d = new Date(`${due}T09:00`)
    if (d.getTime() > now.getTime()) out.push({ label: 'On the due date, 9:00', at: d })
  }
  return out
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

export interface Tag {
  id: string
  workspace_id: string
  name: string
  color: string
}
export const TAG_COLORS = ['#64748b', '#4461d7', '#0891b2', '#059669', '#65a30d', '#d97706', '#dc2626', '#db2777', '#7c3aed', '#0f172a']

async function tags(workspaceId: string): Promise<Tag[] | null> {
  const res = await client().from('tags').select('id, workspace_id, name, color').eq('workspace_id', workspaceId).order('name')
  if (isMissing(res.error)) return null
  return check<Tag[]>(res, 'load tags')
}

/** Tags of many tasks: task id → tags. */
async function taskTags(taskIds: string[]): Promise<Map<string, Tag[]> | null> {
  const map = new Map<string, Tag[]>()
  if (taskIds.length === 0) return map
  const links: { task_id: string; tag_id: string }[] = []
  for (let i = 0; i < taskIds.length; i += 200) {
    const res = await client().from('task_tags').select('task_id, tag_id').in('task_id', taskIds.slice(i, i + 200))
    if (isMissing(res.error)) return null
    links.push(...check<{ task_id: string; tag_id: string }[]>(res, 'load task tags'))
  }
  const byId = await fetchByIds<Tag>('tags', links.map((l) => l.tag_id))
  for (const l of links) {
    const t = byId.get(l.tag_id)
    if (t) map.set(l.task_id, [...(map.get(l.task_id) ?? []), t])
  }
  for (const list of map.values()) list.sort((a, b) => a.name.localeCompare(b.name))
  return map
}

async function createTag(workspaceId: string, name: string, color = TAG_COLORS[Math.floor(Math.random() * TAG_COLORS.length)]): Promise<Tag> {
  const res = await client().from('tags').insert({ workspace_id: workspaceId, name: name.trim(), color, created_by: await me() }).select('id, workspace_id, name, color').single()
  need(res.error)
  if (res.error?.code === '23505') {
    const existing = (await tags(workspaceId))?.find((t) => t.name.toLowerCase() === name.trim().toLowerCase())
    if (existing) return existing
  }
  return check<Tag>(res, 'create this tag')
}

async function updateTag(id: string, patch: Partial<Pick<Tag, 'name' | 'color'>>): Promise<void> {
  const rows = check<{ id: string }[]>(await client().from('tags').update(patch).eq('id', id).select('id'), 'change this tag')
  if (rows.length === 0) throw new ApiError(403, 'Only admins and managers can change tags.')
}

async function deleteTag(id: string): Promise<void> {
  const rows = check<{ id: string }[]>(await client().from('tags').delete().eq('id', id).select('id'), 'delete this tag')
  if (rows.length === 0) throw new ApiError(403, 'Only admins and managers can delete tags.')
}

async function mergeTags(fromId: string, intoId: string): Promise<void> {
  check(await client().rpc('merge_tags', { p_from: fromId, p_into: intoId }), 'merge these tags')
}

/** How many tasks use each tag. */
async function tagUsage(tagIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>()
  if (tagIds.length === 0) return map
  const rows = check<{ tag_id: string }[]>(await client().from('task_tags').select('tag_id').in('tag_id', tagIds), 'count tag use')
  for (const r of rows) map.set(r.tag_id, (map.get(r.tag_id) ?? 0) + 1)
  return map
}

async function addTaskTag(taskId: string, tagId: string): Promise<void> {
  const res = await client().from('task_tags').insert({ task_id: taskId, tag_id: tagId })
  need(res.error)
  if (res.error?.code === '23505') return
  check(res, 'tag this task')
}

async function removeTaskTag(taskId: string, tagId: string): Promise<void> {
  check(await client().from('task_tags').delete().eq('task_id', taskId).eq('tag_id', tagId), 'remove this tag')
}

// ---------------------------------------------------------------------------
// Saved filters
// ---------------------------------------------------------------------------

export interface TaskFilter {
  q?: string
  status?: string
  who?: string
  priority?: string
  due?: string
  tags?: string[]
  excludeTags?: string[]
  blocked?: 'all' | 'blocked' | 'unblocked'
  privacy?: 'all' | 'private'
  group?: string
}
export interface SavedFilter {
  id: string
  user_id: string
  workspace_id: string | null
  name: string
  filter: TaskFilter
  shared: boolean
}

async function savedFilters(): Promise<SavedFilter[] | null> {
  const res = await client().from('saved_filters').select('id, user_id, workspace_id, name, filter, shared').order('name')
  if (isMissing(res.error)) return null
  return check<SavedFilter[]>(res, 'load saved filters')
}

async function saveFilter(name: string, filter: TaskFilter, workspaceId: string | null, shared: boolean): Promise<void> {
  const res = await client().from('saved_filters').insert({ name: name.trim(), filter, workspace_id: workspaceId, shared })
  need(res.error)
  check(res, 'save this filter')
}

async function deleteFilter(id: string): Promise<void> {
  check(await client().from('saved_filters').delete().eq('id', id), 'delete this filter')
}

// ---------------------------------------------------------------------------
// Move, copy, duplicate
// ---------------------------------------------------------------------------

/** Moves a task (and its subtasks) to another project / list. */
async function moveTask(task: Task, projectId: string, listId: string): Promise<void> {
  const patch: Partial<TaskRow> = { project_id: projectId, list_id: listId, updated_at: new Date().toISOString() }
  if (projectId !== task.project_id) patch.milestone_id = null
  const res = await client().from('tasks').update(patch).eq('id', task.id).select('id')
  const rows = check<{ id: string }[]>(res, 'move this task')
  if (rows.length === 0) throw new ApiError(403, 'You can only move tasks you can edit, into projects you manage or belong to.')
}

/** A copy of the task (and, optionally, its subtasks) in a project / list. Returns the new task. */
async function copyTask(task: Task, projectId: string, listId: string, { withSubtasks = true, titlePrefix = '' } = {}): Promise<Task> {
  const sameProject = projectId === task.project_id
  const copy = await api.createTask({
    title: `${titlePrefix}${task.title}`,
    project_id: projectId,
    list_id: listId,
    description: task.description,
    priority: task.priority,
    due_date: task.due_date,
    start_date: task.start_date,
    estimate_minutes: task.estimate_minutes,
    assignee_id: task.assignee_id,
  })
  const extra: Partial<TaskRow> = {}
  if (sameProject && task.milestone_id) extra.milestone_id = task.milestone_id
  if (task.is_private) extra.is_private = true
  if (Object.keys(extra).length) await client().from('tasks').update(extra).eq('id', copy.id)
  if (withSubtasks) {
    const subs = await subtasks(task.id)
    for (const s of subs ?? []) {
      await api.createTask({ title: s.title, project_id: projectId, list_id: listId, parent_task_id: copy.id, priority: s.priority, due_date: s.due_date, assignee_id: s.assignee_id, description: s.description })
    }
  }
  // Tags carry over inside the same organization.
  const tg = await taskTags([task.id])
  for (const t of tg?.get(task.id) ?? []) await addTaskTag(copy.id, t.id).catch(() => {})
  return copy
}

export const power = {
  subtasks, addSubtask,
  dependencies, addDependency, removeDependency,
  followers, follow, unfollow,
  reminders, addReminder, deleteReminder, runReminders,
  tags, taskTags, createTag, updateTag, deleteTag, mergeTags, tagUsage, addTaskTag, removeTaskTag,
  savedFilters, saveFilter, deleteFilter,
  moveTask, copyTask,
}
