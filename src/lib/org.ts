/**
 * Migration 020: timesheet approvals, and People → Roles / Teams / Skills / Statuses.
 * Before 020 runs, readers return null ("not set up yet") and the screens say so.
 */
import { ApiError, check, client, fetchByIds, me, refOf } from './api'
import type { ProfileRow } from './rows'
import type { UserRef } from './types'

export const NEEDS_020 = 'This needs a database update: run database/migrations/020_approvals_people.sql in the Supabase SQL Editor.'
const isMissing = (err: { code?: string; message?: string } | null) =>
  !!err &&
  (err.code === '42P01' || err.code === 'PGRST205' || err.code === 'PGRST202' || err.code === '42883' ||
    /does not exist|could not find the (table|function)|schema cache/i.test(err.message ?? ''))
type Res = { data: unknown; error: { code?: string; message?: string } | null }
/** check(), but a missing table / function becomes the "run migration 020" message. */
function ok<T>(res: Res, what: string): T {
  if (isMissing(res.error)) throw new ApiError(500, NEEDS_020)
  return check<T>(res as never, what)
}

// ---------------------------------------------------------------------------
// Timesheet approvals
// ---------------------------------------------------------------------------

export type TimesheetStatus = 'submitted' | 'approved' | 'rejected'
export interface Timesheet {
  id: string
  workspace_id: string
  user_id: string
  user: UserRef | null
  week_start: string
  status: TimesheetStatus
  minutes: number
  note: string
  decision_note: string
  submitted_at: string
  decided_by: UserRef | null
  decided_at: string | null
}
interface TimesheetRow extends Omit<Timesheet, 'user' | 'decided_by'> {
  decided_by: string | null
}

async function hydrate(rows: TimesheetRow[]): Promise<Timesheet[]> {
  const people = await fetchByIds<ProfileRow>('profiles', rows.flatMap((r) => [r.user_id, r.decided_by]))
  return rows.map((r) => ({ ...r, user: refOf(people, r.user_id), decided_by: refOf(people, r.decided_by) }))
}

/** My own submitted weeks (null before 020). */
async function myTimesheets(): Promise<Timesheet[] | null> {
  const uid = await me()
  const res = await client().from('timesheets').select('*').eq('user_id', uid).order('week_start', { ascending: false }).limit(60)
  if (isMissing(res.error)) return null
  return hydrate(check<TimesheetRow[]>(res, 'load timesheets'))
}

/** Everyone's weeks in the organizations I manage (RLS limits it), newest first. */
async function teamTimesheets(status: TimesheetStatus | 'all'): Promise<Timesheet[] | null> {
  let q = client().from('timesheets').select('*').order('week_start', { ascending: false }).order('submitted_at', { ascending: false }).limit(300)
  if (status !== 'all') q = q.eq('status', status)
  const res = await q
  if (isMissing(res.error)) return null
  return hydrate(check<TimesheetRow[]>(res, 'load timesheets'))
}

async function submitTimesheet(workspaceId: string, weekStart: string, note = ''): Promise<void> {
  ok(await client().rpc('submit_timesheet', { p_workspace: workspaceId, p_week: weekStart, p_note: note }), 'submit the timesheet')
}
async function withdrawTimesheet(id: string): Promise<void> {
  ok(await client().rpc('withdraw_timesheet', { p_id: id }), 'withdraw the timesheet')
}
async function decideTimesheet(id: string, status: TimesheetStatus, note = ''): Promise<void> {
  ok(await client().rpc('decide_timesheet', { p_id: id, p_status: status, p_note: note }), 'update the timesheet')
}

// ---------------------------------------------------------------------------
// Roles, teams, skills
// ---------------------------------------------------------------------------

export interface JobRole {
  id: string
  workspace_id: string
  name: string
  color: string
  /** Managers only (null for members, or when not set). */
  hourly_rate: number | null
  member_ids: string[]
}
export interface Team {
  id: string
  workspace_id: string
  name: string
  description: string
  color: string
  lead_id: string | null
  member_ids: string[]
}
export interface Skill {
  id: string
  workspace_id: string
  name: string
  /** user id → level 1-5 */
  levels: Record<string, number>
}
export interface PeopleSetup {
  roles: JobRole[]
  teams: Team[]
  skills: Skill[]
}

/** Roles, teams and skills of one organization, with who has them (null before 020). */
async function peopleSetup(workspaceId: string, manager: boolean): Promise<PeopleSetup | null> {
  const [roles, teams, skills] = await Promise.all([
    client().from('job_roles').select('id, workspace_id, name, color, created_at').eq('workspace_id', workspaceId).order('name'),
    client().from('teams').select('*').eq('workspace_id', workspaceId).order('name'),
    client().from('skills').select('*').eq('workspace_id', workspaceId).order('name'),
  ])
  if (isMissing(roles.error) || isMissing(teams.error) || isMissing(skills.error)) return null
  const roleRows = check<Omit<JobRole, 'member_ids' | 'hourly_rate'>[]>(roles, 'load roles')
  const teamRows = check<Omit<Team, 'member_ids'>[]>(teams, 'load teams')
  const skillRows = check<Omit<Skill, 'levels'>[]>(skills, 'load skills')
  const ids = (xs: { id: string }[]) => (xs.length ? xs.map((x) => x.id) : ['00000000-0000-0000-0000-000000000000'])
  const [rm, tm, sm, rates] = await Promise.all([
    client().from('member_job_roles').select('role_id, user_id').in('role_id', ids(roleRows)),
    client().from('team_members').select('team_id, user_id').in('team_id', ids(teamRows)),
    client().from('member_skills').select('skill_id, user_id, level').in('skill_id', ids(skillRows)),
    manager ? client().rpc('job_role_rates', { p_workspace: workspaceId }) : Promise.resolve({ data: [], error: null }),
  ])
  const roleLinks = check<{ role_id: string; user_id: string }[]>(rm, 'load role members')
  const teamLinks = check<{ team_id: string; user_id: string }[]>(tm, 'load team members')
  const skillLinks = check<{ skill_id: string; user_id: string; level: number }[]>(sm, 'load skills')
  const rateMap = new Map((check<{ id: string; hourly_rate: number | null }[]>(rates as Res as never, 'load rates') ?? []).map((r) => [r.id, r.hourly_rate]))
  return {
    roles: roleRows.map((r) => ({ ...r, hourly_rate: rateMap.get(r.id) ?? null, member_ids: roleLinks.filter((l) => l.role_id === r.id).map((l) => l.user_id) })),
    teams: teamRows.map((t) => ({ ...t, member_ids: teamLinks.filter((l) => l.team_id === t.id).map((l) => l.user_id) })),
    skills: skillRows.map((s) => ({ ...s, levels: Object.fromEntries(skillLinks.filter((l) => l.skill_id === s.id).map((l) => [l.user_id, l.level])) })),
  }
}

const ROLE_COLS = 'id, workspace_id, name, color, created_at'
async function saveRole(workspaceId: string, r: { id?: string; name: string; color: string; hourly_rate: number | null }): Promise<string> {
  const body = { name: r.name.trim(), color: r.color, hourly_rate: r.hourly_rate }
  const res = r.id
    ? await client().from('job_roles').update(body).eq('id', r.id).select(ROLE_COLS).single()
    : await client().from('job_roles').insert({ ...body, workspace_id: workspaceId }).select(ROLE_COLS).single()
  return ok<{ id: string }>(res, 'save the role').id
}
async function saveTeam(workspaceId: string, t: { id?: string; name: string; description: string; color: string; lead_id: string | null }): Promise<string> {
  const body = { name: t.name.trim(), description: t.description.trim(), color: t.color, lead_id: t.lead_id }
  const res = t.id
    ? await client().from('teams').update(body).eq('id', t.id).select('id').single()
    : await client().from('teams').insert({ ...body, workspace_id: workspaceId }).select('id').single()
  return ok<{ id: string }>(res, 'save the team').id
}
async function saveSkill(workspaceId: string, s: { id?: string; name: string }): Promise<string> {
  const res = s.id
    ? await client().from('skills').update({ name: s.name.trim() }).eq('id', s.id).select('id').single()
    : await client().from('skills').insert({ name: s.name.trim(), workspace_id: workspaceId }).select('id').single()
  return ok<{ id: string }>(res, 'save the skill').id
}
async function remove(table: 'job_roles' | 'teams' | 'skills', id: string): Promise<void> {
  ok(await client().from(table).delete().eq('id', id), 'delete it')
}

/** Replace who is in a role / team (adds the new people, removes the ones left out). */
async function setLinks(table: 'member_job_roles' | 'team_members', key: 'role_id' | 'team_id', id: string, before: string[], after: string[]): Promise<void> {
  const add = after.filter((u) => !before.includes(u))
  const drop = before.filter((u) => !after.includes(u))
  if (add.length) ok(await client().from(table).insert(add.map((user_id) => ({ [key]: id, user_id }))), 'add people')
  if (drop.length) ok(await client().from(table).delete().eq(key, id).in('user_id', drop), 'remove people')
}
async function setSkillLevel(skillId: string, userId: string, level: number | null): Promise<void> {
  if (level === null) ok(await client().from('member_skills').delete().eq('skill_id', skillId).eq('user_id', userId), 'remove the skill')
  else ok(await client().from('member_skills').upsert({ skill_id: skillId, user_id: userId, level }), 'save the skill')
}

// ---------------------------------------------------------------------------
// Statuses
// ---------------------------------------------------------------------------

export interface MemberStatus {
  user_id: string
  emoji: string
  text: string
  clear_at: string | null
  updated_at: string
}
/** Current statuses of people I share an organization with (expired ones left out; null before 020). */
async function statuses(): Promise<MemberStatus[] | null> {
  const res = await client().from('member_statuses').select('*')
  if (isMissing(res.error)) return null
  const now = Date.now()
  return check<MemberStatus[]>(res, 'load statuses').filter((s) => (s.text || s.emoji) && (!s.clear_at || new Date(s.clear_at).getTime() > now))
}
async function setMyStatus(s: { emoji: string; text: string; clear_at: string | null } | null): Promise<void> {
  const uid = await me()
  if (!s || (!s.text.trim() && !s.emoji)) {
    ok(await client().from('member_statuses').delete().eq('user_id', uid), 'clear your status')
    return
  }
  ok(await client().from('member_statuses').upsert({ user_id: uid, emoji: s.emoji, text: s.text.trim(), clear_at: s.clear_at }), 'save your status')
}

export const org = {
  myTimesheets,
  teamTimesheets,
  submitTimesheet,
  withdrawTimesheet,
  decideTimesheet,
  peopleSetup,
  saveRole,
  saveTeam,
  saveSkill,
  remove,
  setLinks,
  setSkillLevel,
  statuses,
  setMyStatus,
}
