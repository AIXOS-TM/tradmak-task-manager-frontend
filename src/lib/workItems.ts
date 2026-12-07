/**
 * Starred + recent projects, milestones (migration 016), every task I can see, and the Ctrl+K search.
 * Until migration 016 is run, stars and milestones quietly act as if there are none.
 */
import { ApiError, check, client, hydrateTasks, me } from './api'
import type { TaskRow } from './rows'
import type { Milestone, Task, TaskStatus } from './types'

export const NEEDS_016 = 'This needs a database update: run database/migrations/016_stars_milestones.sql in the Supabase SQL Editor.'

/** "relation/function does not exist" → migration 016 not run yet. */
const isMissing = (err: { code?: string; message?: string } | null) =>
  !!err && (err.code === '42P01' || err.code === 'PGRST205' || err.code === '42703' || /does not exist|could not find the table|schema cache/i.test(err.message ?? ''))

// ---------------------------------------------------------------------------
// Stars (database, so they follow you to every device)
// ---------------------------------------------------------------------------

export const STARS_CHANGED = 'tt-stars-changed'

async function starredIds(): Promise<string[]> {
  const res = await client().from('project_stars').select('project_id, created_at').order('created_at')
  if (isMissing(res.error)) return []
  return check<{ project_id: string }[]>(res, 'load starred projects').map((r) => r.project_id)
}

async function setStar(projectId: string, starred: boolean): Promise<void> {
  const db = client()
  const res = starred
    ? await db.from('project_stars').insert({ user_id: await me(), project_id: projectId })
    : await db.from('project_stars').delete().eq('project_id', projectId)
  if (isMissing(res.error)) throw new ApiError(500, NEEDS_016)
  if (res.error && res.error.code !== '23505') check(res, starred ? 'star this project' : 'unstar this project')
  window.dispatchEvent(new Event(STARS_CHANGED))
}

// ---------------------------------------------------------------------------
// Recently opened projects (this browser only)
// ---------------------------------------------------------------------------

export const RECENT_CHANGED = 'tt-recent-changed'
const recentKey = (userId: string) => `tt-recent-projects:${userId}`

export function recentProjectIds(userId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(recentKey(userId)) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 8) : []
  } catch {
    return []
  }
}

/** Recently opened tasks (Sidebar → Recent). Kept in this browser only. */
export interface RecentTask {
  id: string
  title: string
  project: string | null
  color: string | null
  at: string
}
const recentTaskKey = (userId: string) => `tt-recent-tasks:${userId}`
export function recentTasks(userId: string): RecentTask[] {
  try {
    const v = JSON.parse(localStorage.getItem(recentTaskKey(userId)) ?? '[]') as unknown
    return Array.isArray(v) ? (v as RecentTask[]).filter((x) => x && typeof x.id === 'string').slice(0, 15) : []
  } catch {
    return []
  }
}
export function rememberTask(userId: string, t: Omit<RecentTask, 'at'>): void {
  try {
    const next = [{ ...t, at: new Date().toISOString() }, ...recentTasks(userId).filter((x) => x.id !== t.id)].slice(0, 15)
    localStorage.setItem(recentTaskKey(userId), JSON.stringify(next))
    window.dispatchEvent(new Event(RECENT_CHANGED))
  } catch {
    // storage blocked
  }
}

export function rememberProject(userId: string, projectId: string): void {
  try {
    const next = [projectId, ...recentProjectIds(userId).filter((id) => id !== projectId)].slice(0, 8)
    localStorage.setItem(recentKey(userId), JSON.stringify(next))
    window.dispatchEvent(new Event(RECENT_CHANGED))
  } catch {
    // storage blocked: the sidebar just shows fewer recent projects
  }
}

// ---------------------------------------------------------------------------
// Milestones
// ---------------------------------------------------------------------------

interface MilestoneRow {
  id: string
  project_id: string
  title: string
  description: string
  due_date: string | null
  completed_at: string | null
  completed_by: string | null
  created_at: string
}

async function milestones(projectId: string): Promise<Milestone[] | null> {
  const db = client()
  const res = await db.from('milestones').select('*').eq('project_id', projectId)
  if (isMissing(res.error)) return null // migration 016 not run
  const rows = check<MilestoneRow[]>(res, 'load milestones')
  if (rows.length === 0) return []
  const tasks = check<{ milestone_id: string | null; status: string }[]>(
    await db.from('tasks').select('milestone_id, status').in('milestone_id', rows.map((r) => r.id)),
    'count milestone tasks',
  )
  return rows
    .map((r) => {
      const mine = tasks.filter((t) => t.milestone_id === r.id)
      return { ...r, task_count: mine.length, done_count: mine.filter((t) => t.status === 'done').length }
    })
    .sort((a, b) => Number(!!a.completed_at) - Number(!!b.completed_at) || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.created_at.localeCompare(b.created_at))
}

type MilestoneInput = { title: string; description?: string; due_date?: string | null }

async function createMilestone(projectId: string, input: MilestoneInput): Promise<void> {
  const res = await client().from('milestones').insert({ project_id: projectId, title: input.title.trim(), description: input.description?.trim() ?? '', due_date: input.due_date || null })
  if (isMissing(res.error)) throw new ApiError(500, NEEDS_016)
  check(res, 'add this milestone')
}

async function updateMilestone(id: string, patch: Partial<MilestoneInput> & { completed?: boolean }): Promise<void> {
  const fields: Record<string, unknown> = {}
  if (patch.title !== undefined) fields.title = patch.title.trim()
  if (patch.description !== undefined) fields.description = patch.description.trim()
  if (patch.due_date !== undefined) fields.due_date = patch.due_date || null
  if (patch.completed !== undefined) fields.completed_at = patch.completed ? new Date().toISOString() : null
  const rows = check<{ id: string }[]>(await client().from('milestones').update(fields).eq('id', id).select('id'), 'change this milestone')
  if (rows.length === 0) throw new ApiError(403, 'Only admins and managers of this project can change milestones.')
}

async function deleteMilestone(id: string): Promise<void> {
  const rows = check<{ id: string }[]>(await client().from('milestones').delete().eq('id', id).select('id'), 'delete this milestone')
  if (rows.length === 0) throw new ApiError(403, 'Only admins and managers of this project can delete milestones.')
}

// ---------------------------------------------------------------------------
// Every project task I can see (Tasks page) + search
// ---------------------------------------------------------------------------

const ORDER: Record<TaskStatus, number> = { todo: 0, in_progress: 1, done: 2 }

async function allTasks(includeDone: boolean): Promise<Task[]> {
  let q = client().from('tasks').select('*').eq('source', 'assigned').not('project_id', 'is', null).order('updated_at', { ascending: false }).limit(2000)
  if (!includeDone) q = q.neq('status', 'done')
  const rows = check<TaskRow[]>(await q, 'load tasks')
  return (await hydrateTasks(rows)).sort((a, b) => ORDER[a.status] - ORDER[b.status] || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))
}

/** Tasks whose title matches, among everything I can see (RLS decides). */
async function searchTasks(query: string, limit = 8): Promise<Task[]> {
  const q = query.trim().replace(/[%_,()]/g, ' ').trim()
  if (q.length < 2) return []
  const rows = check<TaskRow[]>(
    await client().from('tasks').select('*').ilike('title', `%${q}%`).order('updated_at', { ascending: false }).limit(limit),
    'search tasks',
  )
  return hydrateTasks(rows)
}

/** Open milestones across the projects I can see, soonest first. */
async function upcomingMilestones(limit = 8): Promise<(Milestone & { project: { id: string; name: string; color: string } | null })[] | null> {
  const db = client()
  const res = await db.from('milestones').select('*').is('completed_at', null).order('due_date', { ascending: true, nullsFirst: false }).limit(limit)
  if (isMissing(res.error)) return null
  const rows = check<MilestoneRow[]>(res, 'load milestones')
  if (rows.length === 0) return []
  const [projects, tasks] = await Promise.all([
    db.from('projects').select('id, name, color').in('id', [...new Set(rows.map((r) => r.project_id))]).then((r) => check<{ id: string; name: string; color: string }[]>(r, 'load projects')),
    db.from('tasks').select('milestone_id, status').in('milestone_id', rows.map((r) => r.id)).then((r) => check<{ milestone_id: string; status: string }[]>(r, 'count milestone tasks')),
  ])
  const byId = new Map(projects.map((p) => [p.id, p]))
  return rows.map((r) => {
    const mine = tasks.filter((t) => t.milestone_id === r.id)
    return { ...r, task_count: mine.length, done_count: mine.filter((t) => t.status === 'done').length, project: byId.get(r.project_id) ?? null }
  })
}

export const workItems = {
  upcomingMilestones, starredIds, setStar, milestones, createMilestone, updateMilestone, deleteMilestone, allTasks, searchTasks }
