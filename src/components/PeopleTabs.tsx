// People → Roles / Skills / Teams / Statuses (migration 020), like Teamwork's People tabs.
import { useState, type FormEvent } from 'react'
import { errorMessage } from '../lib/api'
import { NEEDS_020, org, type JobRole, type PeopleSetup, type Team } from '../lib/org'
import type { Member } from '../lib/types'
import { useApi } from '../lib/useApi'
import { useApp, useCurrentUser } from '../store/useApp'
import Avatar, { AvatarStack } from './Avatar'
import Icon from './Icon'
import { EmptyState, ErrorState, LoadingState } from './States'
import { formatMoment } from '../utils/format'

export type PeopleTab = 'roles' | 'skills' | 'teams' | 'statuses'
const COLORS = ['#4461d7', '#0f9d8a', '#e0832f', '#be185d', '#7c3aed', '#2f855a', '#c53030', '#64697d']

export default function PeopleTabs({ tab, workspaceId, members, manager }: { tab: PeopleTab; workspaceId: string; members: Member[]; manager: boolean }) {
  if (tab === 'statuses') return <StatusesTab members={members} />
  return <SetupTabs tab={tab} workspaceId={workspaceId} members={members} manager={manager} />
}

function SetupTabs({ tab, workspaceId, members, manager }: { tab: Exclude<PeopleTab, 'statuses'>; workspaceId: string; members: Member[]; manager: boolean }) {
  const setup = useApi(() => org.peopleSetup(workspaceId, manager), [workspaceId, manager], true, { cache: `people-setup:${workspaceId}` })
  if (setup.data === null) {
    return (
      <div className="card">
        <EmptyState icon="users" title="Roles, skills and teams aren't set up yet" text={NEEDS_020} />
      </div>
    )
  }
  if (setup.error && !setup.data) {
    return (
      <div className="card">
        <ErrorState message={setup.error} onRetry={setup.reload} />
      </div>
    )
  }
  if (!setup.data) {
    return (
      <div className="card">
        <LoadingState label="Loading…" />
      </div>
    )
  }
  const props = { data: setup.data, reload: setup.reload, workspaceId, members, manager }
  return tab === 'roles' ? <RolesTab {...props} /> : tab === 'teams' ? <TeamsTab {...props} /> : <SkillsTab {...props} />
}

interface TabProps {
  data: PeopleSetup
  reload: () => void
  workspaceId: string
  members: Member[]
  manager: boolean
}

function useRun(reload: () => void) {
  const { showToast } = useApp()
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true)
    try {
      await fn()
      if (ok) showToast(ok)
      reload()
      return true
    } catch (err) {
      showToast(errorMessage(err), 'error')
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, run }
}

/** Pick people from the organization (checkbox list with search). */
function PeoplePicker({ members, value, onChange }: { members: Member[]; value: string[]; onChange: (ids: string[]) => void }) {
  const [q, setQ] = useState('')
  const s = q.trim().toLowerCase()
  return (
    <div className="people-picker">
      <input className="input input-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" />
      <ul>
        {members
          .filter((m) => !s || m.name.toLowerCase().includes(s) || m.email.toLowerCase().includes(s))
          .map((m) => (
            <li key={m.id}>
              <label className="check-inline">
                <input type="checkbox" checked={value.includes(m.id)} onChange={(e) => onChange(e.target.checked ? [...value, m.id] : value.filter((x) => x !== m.id))} />
                <Avatar user={m} size={20} /> {m.name}
              </label>
            </li>
          ))}
      </ul>
    </div>
  )
}

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="color-row" role="radiogroup" aria-label="Colour">
      {COLORS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} className={`color-dot ${value === c ? 'on' : ''}`} style={{ background: c }} onClick={() => onChange(c)} aria-label={c} />
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

function RolesTab({ data, reload, workspaceId, members, manager }: TabProps) {
  const [editing, setEditing] = useState<Partial<JobRole> | null>(null)
  const { busy, run } = useRun(reload)
  const byId = new Map(members.map((m) => [m.id, m]))
  return (
    <>
      <div className="tw-toolbar">
        <span className="muted small">
          {data.roles.length} role{data.roles.length === 1 ? '' : 's'} · job titles like Designer or Developer, used for planning and rates
        </span>
        {manager && (
          <button type="button" className="btn btn-primary btn-sm tw-toolbar-end" onClick={() => setEditing({ name: '', color: COLORS[0], hourly_rate: null, member_ids: [] })}>
            <Icon name="plus" size={15} /> Add role
          </button>
        )}
      </div>
      {editing && <RoleForm role={editing} members={members} busy={busy} onCancel={() => setEditing(null)} onSave={(r, ids) => void run(async () => { const id = await org.saveRole(workspaceId, r); await org.setLinks('member_job_roles', 'role_id', id, editing.member_ids ?? [], ids) }, 'Role saved').then((ok) => ok && setEditing(null))} />}
      {data.roles.length === 0 ? (
        <div className="card">
          <EmptyState icon="briefcase" title="No roles yet" text={manager ? 'Add roles like “Designer” or “Developer” and assign people to them.' : 'Your managers haven’t added roles yet.'} />
        </div>
      ) : (
        <div className="card wt-card">
          <table className="wt-table">
            <thead>
              <tr>
                <th>Role</th>
                <th>People</th>
                {manager && <th>Hourly rate</th>}
                {manager && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {data.roles.map((r) => (
                <tr key={r.id}>
                  <td>
                    <span className="role-name">
                      <span className="dot" style={{ background: r.color }} /> {r.name}
                    </span>
                  </td>
                  <td>{r.member_ids.length ? <AvatarStack users={r.member_ids.map((id) => byId.get(id)).filter((m): m is Member => !!m)} max={6} size={24} /> : <span className="muted small">Nobody yet</span>}</td>
                  {manager && <td>{r.hourly_rate != null ? r.hourly_rate.toFixed(2) : <span className="muted small">—</span>}</td>}
                  {manager && (
                    <td className="row-actions">
                      <button type="button" className="icon-btn" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}>
                        <Icon name="edit" size={15} />
                      </button>
                      <button type="button" className="icon-btn" aria-label={`Delete ${r.name}`} disabled={busy} onClick={() => window.confirm(`Delete the role "${r.name}"?`) && void run(() => org.remove('job_roles', r.id), 'Role deleted')}>
                        <Icon name="trash" size={15} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function RoleForm({ role, members, busy, onCancel, onSave }: { role: Partial<JobRole>; members: Member[]; busy: boolean; onCancel: () => void; onSave: (r: { id?: string; name: string; color: string; hourly_rate: number | null }, ids: string[]) => void }) {
  const [name, setName] = useState(role.name ?? '')
  const [color, setColor] = useState(role.color ?? COLORS[0])
  const [rate, setRate] = useState(role.hourly_rate != null ? String(role.hourly_rate) : '')
  const [ids, setIds] = useState<string[]>(role.member_ids ?? [])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    const n = rate.trim() === '' ? null : Number(rate)
    onSave({ id: role.id, name, color, hourly_rate: n != null && Number.isFinite(n) && n >= 0 ? n : null }, ids)
  }
  return (
    <form className="card setup-form" onSubmit={submit}>
      <h3>{role.id ? 'Edit role' : 'New role'}</h3>
      <div className="setup-form-grid">
        <label className="field">
          <span>Name</span>
          <input className="input" autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Designer" />
        </label>
        <label className="field">
          <span>Hourly rate (optional, managers only)</span>
          <input className="input" type="number" min={0} step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="0.00" />
        </label>
      </div>
      <div className="field">
        <span>Colour</span>
        <ColorPicker value={color} onChange={setColor} />
      </div>
      <div className="field">
        <span>People with this role</span>
        <PeoplePicker members={members} value={ids} onChange={setIds} />
      </div>
      <div className="setup-form-actions">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !name.trim()}>
          {busy ? 'Saving…' : 'Save role'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  )
}

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

function TeamsTab({ data, reload, workspaceId, members, manager }: TabProps) {
  const [editing, setEditing] = useState<Partial<Team> | null>(null)
  const { busy, run } = useRun(reload)
  const byId = new Map(members.map((m) => [m.id, m]))
  return (
    <>
      <div className="tw-toolbar">
        <span className="muted small">
          {data.teams.length} team{data.teams.length === 1 ? '' : 's'}
        </span>
        {manager && (
          <button type="button" className="btn btn-primary btn-sm tw-toolbar-end" onClick={() => setEditing({ name: '', description: '', color: COLORS[1], lead_id: null, member_ids: [] })}>
            <Icon name="plus" size={15} /> Add team
          </button>
        )}
      </div>
      {editing && <TeamForm team={editing} members={members} busy={busy} onCancel={() => setEditing(null)} onSave={(t, ids) => void run(async () => { const id = await org.saveTeam(workspaceId, t); await org.setLinks('team_members', 'team_id', id, editing.member_ids ?? [], ids) }, 'Team saved').then((ok) => ok && setEditing(null))} />}
      {data.teams.length === 0 ? (
        <div className="card">
          <EmptyState icon="users" title="No teams yet" text={manager ? 'Group people into teams like “Marketing” or “Support”.' : 'Your managers haven’t created teams yet.'} />
        </div>
      ) : (
        <div className="team-grid">
          {data.teams.map((t) => {
            const lead = t.lead_id ? byId.get(t.lead_id) : undefined
            const people = t.member_ids.map((id) => byId.get(id)).filter((m): m is Member => !!m)
            return (
              <section key={t.id} className="card team-card">
                <header>
                  <span className="team-badge" style={{ background: t.color }}>
                    {t.name.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min0">
                    <h3>{t.name}</h3>
                    <span className="muted small">
                      {people.length} {people.length === 1 ? 'person' : 'people'}
                      {lead ? ` · Lead: ${lead.name}` : ''}
                    </span>
                  </div>
                  {manager && (
                    <span className="row-actions">
                      <button type="button" className="icon-btn" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}>
                        <Icon name="edit" size={15} />
                      </button>
                      <button type="button" className="icon-btn" aria-label={`Delete ${t.name}`} disabled={busy} onClick={() => window.confirm(`Delete the team "${t.name}"?`) && void run(() => org.remove('teams', t.id), 'Team deleted')}>
                        <Icon name="trash" size={15} />
                      </button>
                    </span>
                  )}
                </header>
                {t.description && <p className="muted small">{t.description}</p>}
                {people.length ? <AvatarStack users={people} max={8} size={26} /> : <span className="muted small">Nobody in this team yet.</span>}
              </section>
            )
          })}
        </div>
      )}
    </>
  )
}

function TeamForm({ team, members, busy, onCancel, onSave }: { team: Partial<Team>; members: Member[]; busy: boolean; onCancel: () => void; onSave: (t: { id?: string; name: string; description: string; color: string; lead_id: string | null }, ids: string[]) => void }) {
  const [name, setName] = useState(team.name ?? '')
  const [description, setDescription] = useState(team.description ?? '')
  const [color, setColor] = useState(team.color ?? COLORS[1])
  const [lead, setLead] = useState(team.lead_id ?? '')
  const [ids, setIds] = useState<string[]>(team.member_ids ?? [])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    onSave({ id: team.id, name, description, color, lead_id: lead || null }, lead && !ids.includes(lead) ? [...ids, lead] : ids)
  }
  return (
    <form className="card setup-form" onSubmit={submit}>
      <h3>{team.id ? 'Edit team' : 'New team'}</h3>
      <div className="setup-form-grid">
        <label className="field">
          <span>Name</span>
          <input className="input" autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Marketing" />
        </label>
        <label className="field">
          <span>Team lead</span>
          <select className="input" value={lead} onChange={(e) => setLead(e.target.value)}>
            <option value="">No lead</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span>Description</span>
        <input className="input" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} placeholder="What this team works on" />
      </label>
      <div className="field">
        <span>Colour</span>
        <ColorPicker value={color} onChange={setColor} />
      </div>
      <div className="field">
        <span>People</span>
        <PeoplePicker members={members} value={ids} onChange={setIds} />
      </div>
      <div className="setup-form-actions">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !name.trim()}>
          {busy ? 'Saving…' : 'Save team'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  )
}

// ---------------------------------------------------------------------------
// Skills (matrix: people × skills, level 1-5; people can set their own)
// ---------------------------------------------------------------------------

function SkillsTab({ data, reload, workspaceId, members, manager }: TabProps) {
  const me = useCurrentUser()
  const { busy, run } = useRun(reload)
  const [name, setName] = useState('')
  // Show a changed level at once (the server copy can arrive a moment later).
  const [picked, setPicked] = useState<Record<string, number>>({})
  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    void run(() => org.saveSkill(workspaceId, { name }), 'Skill added').then((ok) => ok && setName(''))
  }
  return (
    <>
      <div className="tw-toolbar">
        <span className="muted small">Levels 1 (learning) to 5 (expert). {manager ? 'You can set anyone’s level.' : 'You can set your own levels.'}</span>
        {manager && (
          <form className="skill-add tw-toolbar-end" onSubmit={add}>
            <input className="input input-sm" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="New skill, e.g. Photoshop" aria-label="New skill" />
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !name.trim()}>
              <Icon name="plus" size={15} /> Add skill
            </button>
          </form>
        )}
      </div>
      {data.skills.length === 0 ? (
        <div className="card">
          <EmptyState icon="sparkles" title="No skills yet" text={manager ? 'Add skills, then set who has them and how well.' : 'Your managers haven’t added skills yet.'} />
        </div>
      ) : (
        <div className="card wt-card skills-wrap">
          <table className="wt-table skills-table">
            <thead>
              <tr>
                <th>Person</th>
                {data.skills.map((s) => (
                  <th key={s.id}>
                    <span className="skill-head">
                      {s.name}
                      {manager && (
                        <button type="button" className="icon-btn" aria-label={`Delete ${s.name}`} disabled={busy} onClick={() => window.confirm(`Delete the skill "${s.name}"?`) && void run(() => org.remove('skills', s.id), 'Skill deleted')}>
                          <Icon name="x" size={12} />
                        </button>
                      )}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td>
                    <span className="with-avatar">
                      <Avatar user={m} size={22} /> {m.name}
                    </span>
                  </td>
                  {data.skills.map((s) => {
                    const level = picked[`${s.id}:${m.id}`] ?? s.levels[m.id] ?? 0
                    const canEdit = manager || m.id === me.id
                    return (
                      <td key={s.id}>
                        {canEdit ? (
                          <select className={`skill-level lvl-${level}`} value={level} disabled={busy} aria-label={`${m.name}: ${s.name}`} onChange={(e) => {
                            const v = Number(e.target.value) || 0
                            const k = `${s.id}:${m.id}`
                            setPicked((p) => ({ ...p, [k]: v }))
                            void run(() => org.setSkillLevel(s.id, m.id, v || null)).then((ok) => !ok && setPicked(({ [k]: _drop, ...rest }) => (void _drop, rest)))
                          }}>
                            <option value={0}>—</option>
                            {[1, 2, 3, 4, 5].map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className={`skill-level lvl-${level}`}>{level || '—'}</span>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Statuses
// ---------------------------------------------------------------------------

const PRESETS = [
  { emoji: '📅', text: 'In a meeting', hours: 1 },
  { emoji: '🚗', text: 'Commuting', hours: 1 },
  { emoji: '🤒', text: 'Out sick', hours: 24 },
  { emoji: '🌴', text: 'On holiday', hours: 0 },
  { emoji: '🏠', text: 'Working remotely', hours: 8 },
  { emoji: '🎯', text: 'Focusing', hours: 2 },
]

function StatusesTab({ members }: { members: Member[] }) {
  const me = useCurrentUser()
  const list = useApi(() => org.statuses(), [], true, { cache: 'statuses' })
  const { busy, run } = useRun(list.reload)
  const mine = (list.data ?? []).find((s) => s.user_id === me.id)
  const [emoji, setEmoji] = useState('')
  const [text, setText] = useState('')
  const [clear, setClear] = useState('0')
  if (list.data === null) {
    return (
      <div className="card">
        <EmptyState icon="user" title="Statuses aren't set up yet" text={NEEDS_020} />
      </div>
    )
  }
  // A preset only fills the form; Save sets it (so the text and "clear after" can still be changed).
  const pick = (p: (typeof PRESETS)[number]) => {
    setEmoji(p.emoji)
    setText(p.text)
    setClear(String(p.hours))
  }
  const save = (e?: FormEvent) => {
    e?.preventDefault()
    const hours = Number(clear)
    const next = { emoji, text: text.trim(), clear_at: hours > 0 ? new Date(Date.now() + hours * 3600_000).toISOString() : null }
    void run(() => org.setMyStatus(next), 'Status updated').then((ok) => {
      if (ok) {
        // Show it at once (the list also reloads in the background).
        list.setData((cur) => [...(cur ?? []).filter((s) => s.user_id !== me.id), { user_id: me.id, ...next, updated_at: new Date().toISOString() }])
        setText('')
        setEmoji('')
        setClear('0')
      }
    })
  }
  const clearMine = () =>
    void run(() => org.setMyStatus(null), 'Status cleared').then((ok) => ok && list.setData((cur) => (cur ?? []).filter((s) => s.user_id !== me.id)))
  const byUser = new Map((list.data ?? []).map((s) => [s.user_id, s]))
  return (
    <>
      <form className="card status-form" onSubmit={save}>
        <h3>Update my status</h3>
        {mine && (
          <p className="muted small">
            Now: {mine.emoji} {mine.text}
            {mine.clear_at ? ` · clears ${formatMoment(mine.clear_at, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}{' '}
            <button type="button" className="link-btn small" disabled={busy} onClick={clearMine}>
              Clear
            </button>
          </p>
        )}
        <div className="status-presets">
          {PRESETS.map((p) => (
            <button key={p.text} type="button" className="chip" disabled={busy} onClick={() => pick(p)} aria-pressed={text === p.text}>
              {p.emoji} {p.text}
            </button>
          ))}
        </div>
        <div className="status-custom">
          <input className="input input-sm status-emoji" value={emoji} maxLength={4} onChange={(e) => setEmoji(e.target.value)} placeholder="🙂" aria-label="Emoji" />
          <input className="input input-sm" value={text} maxLength={120} onChange={(e) => setText(e.target.value)} placeholder="What's your status?" aria-label="Status" />
          <select className="input input-sm" value={clear} onChange={(e) => setClear(e.target.value)} aria-label="Clear after">
            <option value="0">Don't clear</option>
            <option value="1">1 hour</option>
            <option value="2">2 hours</option>
            <option value="4">4 hours</option>
            <option value="8">8 hours</option>
            <option value="24">Today</option>
            <option value="168">This week</option>
          </select>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || (!text.trim() && !emoji)}>
            Save
          </button>
        </div>
      </form>
      <div className="card wt-card">
        <table className="wt-table">
          <thead>
            <tr>
              <th>Person</th>
              <th>Status</th>
              <th>Clears</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const s = byUser.get(m.id)
              return (
                <tr key={m.id}>
                  <td>
                    <span className="with-avatar">
                      <Avatar user={m} size={22} /> {m.name}
                    </span>
                  </td>
                  <td>{s ? `${s.emoji} ${s.text}`.trim() : <span className="muted small">No status</span>}</td>
                  <td className="muted small">{s?.clear_at ? formatMoment(s.clear_at, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : s ? 'Not set' : ''}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
