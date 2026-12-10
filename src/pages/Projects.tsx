import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import Avatar, { AvatarStack } from '../components/Avatar'
import { ProjectStatusBadge } from '../components/Badges'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import StarButton from '../components/StarButton'
import { UseTemplateModal } from '../components/Templates'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { api, errorMessage } from '../lib/api'
import { planning } from '../lib/planning'
import { usePermissions } from '../lib/permissions'
import type { Project, ProjectStatus } from '../lib/types'
import { useStars } from '../lib/useStars'
import { useApi } from '../lib/useApi'
import { useApp, useCurrentUser } from '../store/useApp'
import { todayISO } from '../utils/format'
import { PROJECT_STATUS_LABELS } from '../utils/labels'
import '../styles/projects.css'
import '../styles/work-items.css'

// Teamwork-style status filter (Active, Current, Late, Upcoming, Completed) plus health and starred.
type Filter = 'active' | 'current' | 'late' | 'upcoming' | 'completed' | 'all' | 'starred' | ProjectStatus
const STATUS_FILTERS: Filter[] = ['active', 'current', 'late', 'upcoming', 'completed', 'all', 'starred']
const HEALTH_FILTERS: Filter[] = ['on_track', 'at_risk', 'on_hold']
const FILTER_LABEL: Record<string, string> = { active: 'Active', current: 'Current', late: 'Late', upcoming: 'Upcoming', completed: 'Completed', all: 'All projects', starred: 'Starred' }
function matches(p: Project, f: Filter, starred: string[], today: string) {
  const done = p.status === 'completed'
  switch (f) {
    case 'all':
      return true
    case 'starred':
      return starred.includes(p.id)
    case 'active':
      return !done
    case 'current':
      return !done && (!p.start_date || p.start_date <= today) && (!p.due_date || p.due_date >= today)
    case 'late':
      return !done && !!p.due_date && p.due_date < today
    case 'upcoming':
      return !done && !!p.start_date && p.start_date > today
    case 'completed':
      return done
    default:
      return p.status === f
  }
}
type Layout = 'cards' | 'table'
type Grouping = 'none' | 'client' | 'status'
const LAYOUT_KEY = 'tt-projects-layout'

function readLayout(): Layout {
  try {
    // Table is the default, like Teamwork; Cards when you picked them.
    return localStorage.getItem(LAYOUT_KEY) === 'cards' ? 'cards' : 'table'
  } catch {
    return 'table'
  }
}

export default function Projects() {
  const projects = useApi(() => api.projects(), [], true, { cache: 'projects', persist: true })
  const [filter, setFilter] = useState<Filter>('active')
  const [onlyMine, setOnlyMine] = useState(false)
  const me = useCurrentUser()
  const today = todayISO()
  const [showNew, setShowNew] = useState(false)
  // /projects?new=1 (from the Jump-to drawer's + button) opens the New project form.
  const [search, setSearch] = useSearchParams()
  useEffect(() => {
    if (search.get('new') === '1') {
      setShowNew(true)
      setSearch({}, { replace: true })
    }
  }, [search, setSearch])
  const [showTemplates, setShowTemplates] = useState(false)
  const [layout, setLayoutState] = useState<Layout>(readLayout)
  const [q, setQ] = useState('')
  const [grouping, setGrouping] = useState<Grouping>('none')
  const stars = useStars()
  const { projectWorkspaces } = usePermissions()
  const canCreate = projectWorkspaces.length > 0
  const setLayout = (l: Layout) => {
    setLayoutState(l)
    try {
      localStorage.setItem(LAYOUT_KEY, l)
    } catch {
      // not remembered
    }
  }

  const all = projects.data ?? []
  const starredIds = stars.data ?? []
  const s = q.trim().toLowerCase()
  const visible = all
    .filter((p) => matches(p, filter, starredIds, today))
    .filter((p) => !onlyMine || p.owner_id === me.id || p.members.some((m) => m.id === me.id))
    .filter((p) => !s || p.name.toLowerCase().includes(s) || (p.client?.name.toLowerCase().includes(s) ?? false) || (p.owner?.name.toLowerCase().includes(s) ?? false))
  const count = (f: Filter) => all.filter((p) => matches(p, f, starredIds, today)).length
  const lateCount = count('late')

  return (
    <div className="page projects-page">
      <PageHeader
        crumbs={[{ label: 'Projects' }]}
        icon="folder"
        title="Projects"
        tabs={[{ id: 'list', label: 'List' }, { id: 'templates', label: 'Templates', to: '/templates', hidden: !canCreate }]}
        active="list"
        right={
          <>
          {canCreate && (
            <button type="button" className="btn btn-secondary" onClick={() => setShowTemplates(true)}>
              <Icon name="layers" size={16} /> From a template
            </button>
          )}
          {canCreate && (
            <button type="button" className="btn btn-primary" onClick={() => setShowNew(true)} data-tour="new-project">
              <Icon name="plus" size={16} /> New project
            </button>
          )}
        
          </>
        }
        sub={
          <p className="muted projects-summary">
            {projects.data ? (
              <>
                {count('active')} active
                {lateCount > 0 && <span className="is-late"> · {lateCount} late</span>} · {count('completed')} completed
              </>
            ) : (
              'Loading projects…'
            )}
          </p>
        }
      />

      <div className="projects-toolbar">
        <label className="pill-select">
          <Icon name="filter" size={15} />
          <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Filter projects">
            <optgroup label="Status">
              {STATUS_FILTERS.map((f) => (
                <option key={f} value={f}>
                  {FILTER_LABEL[f]}
                  {projects.data ? ` · ${count(f)}` : ''}
                </option>
              ))}
            </optgroup>
            <optgroup label="Health">
              {HEALTH_FILTERS.map((f) => (
                <option key={f} value={f}>
                  {PROJECT_STATUS_LABELS[f as ProjectStatus]}
                  {projects.data ? ` · ${count(f)}` : ''}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <div className="seg-pill" role="group" aria-label="Whose projects">
          <button type="button" className={!onlyMine ? 'on' : ''} onClick={() => setOnlyMine(false)}>
            All
          </button>
          <button type="button" className={onlyMine ? 'on' : ''} onClick={() => setOnlyMine(true)}>
            Mine
          </button>
        </div>
        <label className="table-search">
          <Icon name="search" size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search projects, clients and owners" />
        </label>
        {layout === 'table' && (
          <select className="input input-sm" value={grouping} onChange={(e) => setGrouping(e.target.value as Grouping)} aria-label="Group projects">
            <option value="none">No grouping</option>
            <option value="client">Group by client</option>
            <option value="status">Group by status</option>
          </select>
        )}
        <div className="segmented" role="tablist" aria-label="Layout">
          <button type="button" role="tab" aria-selected={layout === 'cards'} className={layout === 'cards' ? 'active' : ''} onClick={() => setLayout('cards')}>
            <Icon name="board" size={15} /> Cards
          </button>
          <button type="button" role="tab" aria-selected={layout === 'table'} className={layout === 'table' ? 'active' : ''} onClick={() => setLayout('table')}>
            <Icon name="table" size={15} /> Table
          </button>
        </div>
      </div>

      {projects.error && !projects.data ? (
        <div className="card">
          <ErrorState message={projects.error} onRetry={projects.reload} />
        </div>
      ) : !projects.data ? (
        <div className="card">
          <LoadingState label="Loading projects…" />
        </div>
      ) : visible.length === 0 ? (
        <div className="card">
          {all.length === 0 ? (
            <EmptyState
              icon="folder"
              title="No projects yet"
              text={canCreate ? 'Create your first project to start planning tasks with your team.' : 'An admin or manager can create projects for the team.'}
              action={
                canCreate ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowNew(true)}>
                    <Icon name="plus" size={15} /> New project
                  </button>
                ) : undefined
              }
            />
          ) : (
            <EmptyState icon="folder" title={filter === 'starred' ? 'No starred projects yet' : s ? `No projects match “${q}”` : 'No projects with this status'} text={filter === 'starred' ? 'Star a project to keep it at the top of the sidebar' : undefined} />
          )}
        </div>
      ) : layout === 'table' ? (
        <ProjectTable projects={visible} starredIds={starredIds} grouping={grouping} />
      ) : (
        <>
          <p className="table-summary muted small">
            {visible.length} project{visible.length === 1 ? '' : 's'}
          </p>
          <div className="project-grid">
            {visible.map((p) => (
              <Link key={p.id} to={`/projects/${p.id}`} className="card project-card">
                <div className="project-card-top">
                  <span className="dot" style={{ background: p.color }} aria-hidden="true" />
                  <h2 className="truncate">{p.name}</h2>
                  {p.is_private && <Icon name="lock" size={14} />}
                  <StarButton projectId={p.id} name={p.name} starredIds={starredIds} size={16} />
                </div>
                <div className="project-meta small">
                  <span className="truncate">{p.client ? p.client.name : 'Internal'}</span>
                  <ProjectStatusBadge status={p.status} />
                </div>
                {p.description && <p className="muted project-desc">{p.description}</p>}
                <Schedule p={p} today={today} />
                <div className="project-card-foot">
                  <span className="project-stat">
                    {p.open_count} open <span className="muted">of {p.task_count}</span>
                  </span>
                  <DueText p={p} today={today} />
                  <AvatarStack users={p.members} max={4} size={24} />
                </div>
              </Link>
            ))}
          </div>
        </>
      )}

      {showNew && <NewProjectModal onClose={() => setShowNew(false)} />}
      {showTemplates && <UseTemplateModal onClose={() => setShowTemplates(false)} />}
    </div>
  )
}

const DAY = 86400000
const dayDiff = (from: string, to: string) => Math.round((new Date(`${to}T00:00`).getTime() - new Date(`${from}T00:00`).getTime()) / DAY)
const shortDate = (d: string, year = false) => new Date(`${d}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) })

/**
 * Work done against time used: the bar is the share of tasks finished, the tick is where today
 * falls between the start and due dates. A bar well behind the tick turns amber.
 */
function Schedule({ p, today }: { p: Project; today: string }) {
  const pct = p.task_count ? Math.round((p.done_count / p.task_count) * 100) : 0
  const done = p.status === 'completed'
  const span = p.start_date && p.due_date ? dayDiff(p.start_date, p.due_date) : 0
  const used = !done && span > 0 && p.start_date! <= today ? Math.min(1, dayDiff(p.start_date!, today) / span) : null
  const behind = used !== null && p.task_count > 0 && pct / 100 < used - 0.15
  const title = `${pct}% of tasks done${used !== null ? ` · ${Math.round(used * 100)}% of the time used` : ''}`
  return (
    <span className={`sched${behind ? ' is-behind' : ''}${done ? ' is-done' : ''}`} title={title}>
      <span className="sched-track">
        <span className="sched-fill" style={{ width: `${pct}%` }} />
        {used !== null && <span className="sched-today" style={{ left: `${used * 100}%` }} />}
      </span>
      <span className="sched-pct num">{pct}%</span>
    </span>
  )
}

/** "Due Dec 18", or "Dec 18 · 3d late" in red when it has passed. */
function DueText({ p, today, long = false }: { p: Project; today: string; long?: boolean }) {
  if (!p.due_date) return <span className="due-text muted">{long ? '—' : 'No due date'}</span>
  const done = p.status === 'completed'
  const late = !done && p.due_date < today ? dayDiff(p.due_date, today) : 0
  return (
    <span className={`due-text num${late ? ' is-late' : ''}`}>
      {!long && (done ? 'Finished ' : late ? '' : 'Due ')}
      {shortDate(p.due_date, long)}
      {late > 0 && ` · ${late}d late`}
    </span>
  )
}

type PCol = 'client' | 'owner' | 'status' | 'progress' | 'open' | 'start' | 'due' | 'team'
type PSort = 'name' | PCol
const PCOL_LABELS: Record<PCol, string> = { client: 'Client', owner: 'Owner', status: 'Health', progress: 'Progress', open: 'Open tasks', start: 'Start', due: 'Due', team: 'Team' }
const PCOLS_KEY = 'tt-projects-cols'
const STATUS_RANK: Record<ProjectStatus, number> = { at_risk: 0, on_hold: 1, on_track: 2, completed: 3 }

function ProjectTable({ projects, starredIds, grouping }: { projects: Project[]; starredIds: string[]; grouping: Grouping }) {
  const navigate = useNavigate()
  const today = todayISO()
  const [chosen, setChosen] = useState<PCol[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(PCOLS_KEY) ?? 'null') as unknown
      return Array.isArray(v) ? (v.filter((c) => c in PCOL_LABELS) as PCol[]) : ['client', 'owner', 'status', 'progress', 'open', 'due', 'team']
    } catch {
      return ['client', 'owner', 'status', 'progress', 'open', 'due', 'team']
    }
  })
  const [showCols, setShowCols] = useState(false)
  const [sort, setSort] = useState<{ key: PSort; dir: 1 | -1 }>({ key: 'name', dir: 1 })
  const cols = (Object.keys(PCOL_LABELS) as PCol[]).filter((c) => chosen.includes(c))

  const sorted = useMemo(() => {
    const val = (p: Project): string | number => {
      switch (sort.key) {
        case 'name':
          return p.name.toLowerCase()
        case 'client':
          return p.client?.name.toLowerCase() ?? '~'
        case 'owner':
          return p.owner?.name.toLowerCase() ?? '~'
        case 'status':
          return STATUS_RANK[p.status]
        case 'progress':
          return p.task_count ? p.done_count / p.task_count : -1
        case 'open':
          return p.open_count
        case 'start':
          return p.start_date ?? '9999'
        case 'due':
          return p.due_date ?? '9999'
        case 'team':
          return p.members.length
      }
    }
    const starFirst = (p: Project) => (starredIds.includes(p.id) ? 0 : 1)
    return [...projects].sort((a, b) => {
      const x = val(a)
      const y = val(b)
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || starFirst(a) - starFirst(b)
    })
  }, [projects, sort, starredIds])

  const groups = useMemo(() => {
    if (grouping === 'none') return [{ key: 'all', label: '', rows: sorted }]
    const map = new Map<string, { key: string; label: string; rank: string | number; rows: Project[] }>()
    for (const p of sorted) {
      const [key, label, rank] = grouping === 'client' ? [p.client?.id ?? '-', p.client?.name ?? 'No client (internal)', p.client?.name ?? '~'] : [p.status, PROJECT_STATUS_LABELS[p.status], STATUS_RANK[p.status]]
      if (!map.has(key)) map.set(key, { key, label, rank, rows: [] })
      map.get(key)!.rows.push(p)
    }
    return [...map.values()].sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
  }, [sorted, grouping])

  const toggleCol = (c: PCol) => {
    const next = chosen.includes(c) ? chosen.filter((x) => x !== c) : [...chosen, c]
    setChosen(next)
    try {
      localStorage.setItem(PCOLS_KEY, JSON.stringify(next))
    } catch {
      // not remembered
    }
  }
  const head = (key: PSort, label: string) => (
    <th key={key} className={`col-${key}`} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="th-sort" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))}>
        {label}
        {sort.key === key && <Icon name={sort.dir === 1 ? 'chevronDown' : 'chevronUp'} size={12} />}
      </button>
    </th>
  )
  const date = (d: string | null) => (d ? new Date(`${d}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—')

  return (
    <div className="wt-wrap">
      <div className="table-summary muted small">
        {projects.length} project{projects.length === 1 ? '' : 's'}
        <div className="table-cols">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowCols((v) => !v)} aria-expanded={showCols}>
            <Icon name="table" size={15} /> Columns
          </button>
          {showCols && (
            <div className="dropdown table-cols-menu">
              {(Object.keys(PCOL_LABELS) as PCol[]).map((c) => (
                <label key={c} className="dropdown-item check-item">
                  <input type="checkbox" checked={chosen.includes(c)} onChange={() => toggleCol(c)} /> {PCOL_LABELS[c]}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="card wt-card">
        <table className="wt-table project-table">
          <thead>
            <tr>
              <th className="col-check" aria-label="Star" />
              {head('name', 'Project')}
              {cols.map((c) => head(c, PCOL_LABELS[c]))}
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.key}>
              {grouping !== 'none' && (
                <tr className="group-row">
                  <td colSpan={cols.length + 2}>
                    {g.label} <span className="muted">· {g.rows.length}</span>
                  </td>
                </tr>
              )}
              {g.rows.map((p) => {
                return (
                  <tr key={p.id} className="wt-row" onClick={() => navigate(`/projects/${p.id}`)}>
                    <td className="col-check" onClick={(e) => e.stopPropagation()}>
                      <StarButton projectId={p.id} name={p.name} starredIds={starredIds} size={15} />
                    </td>
                    <td className="col-title">
                      <Link to={`/projects/${p.id}`} className="link-cell cell-project" onClick={(e) => e.stopPropagation()}>
                        <span className="dot" style={{ background: p.color }} />
                        <span className="truncate">{p.name}</span>
                        {p.is_private && <Icon name="lock" size={12} />}
                      </Link>
                    </td>
                    {cols.map((c) => (
                      <td key={c} className={`col-${c}`}>
                        {c === 'client' && (p.client ? <span className="cell-project"><span className="dot" style={{ background: p.client.color }} /><span className="truncate">{p.client.name}</span></span> : <span className="muted">Internal</span>)}
                        {c === 'owner' && (p.owner ? <span className="with-avatar"><Avatar user={p.owner} size={20} /><span className="truncate">{p.owner.name}</span></span> : <span className="muted">—</span>)}
                        {c === 'status' && <ProjectStatusBadge status={p.status} />}
                        {c === 'progress' && <Schedule p={p} today={today} />}
                        {c === 'open' && <span className="num">{p.open_count} <span className="muted">/ {p.task_count}</span></span>}
                        {c === 'start' && <span className="num">{date(p.start_date)}</span>}
                        {c === 'due' && <DueText p={p} today={today} long />}
                        {c === 'team' && (p.members.length ? <AvatarStack users={p.members} max={4} size={22} /> : <span className="muted">—</span>)}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  )
}

const COLORS = ['#4461d7', '#0891b2', '#059669', '#d97706', '#db2777', '#7c3aed', '#e11d48', '#475569']

export function NewProjectModal({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const { showToast, invalidate } = useApp()
  const { projectWorkspaces } = usePermissions()
  const [workspaceId, setWorkspaceId] = useState(projectWorkspaces[0]?.id ?? '')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [startDate, setStartDate] = useState('')
  const [clientId, setClientId] = useState('')
  // Clients of the chosen organization (hidden if there are none, or before migration 013).
  const clients = useApi(() => planning.clients(workspaceId), [workspaceId], !!workspaceId)
  const clientOptions = (clients.data ?? []).filter((c) => c.status === 'active')
  const [color, setColor] = useState(COLORS[0])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, saving])

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    setError(null)
    try {
      const project = await api.createProject({ name: name.trim(), workspace_id: workspaceId || undefined, description: description.trim(), color, due_date: dueDate || null, start_date: startDate || null, client_id: clientId || null })
      showToast(`Project "${project.name}" created`)
      invalidate()
      navigate(`/projects/${project.id}`)
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  return (
    <>
      <div className="modal-backdrop" onClick={() => !saving && onClose()} />
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="new-project-title" onSubmit={onSubmit}>
        <header className="modal-header">
          <div>
            <h2 id="new-project-title">New project</h2>
            <p className="muted small">You'll be the project owner.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" disabled={saving}>
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-body">
          {error && <p className="form-error">{error}</p>}
          {projectWorkspaces.length > 1 && (
            <label className="field">
              <span>Workspace</span>
              <select id="np-workspace" className="input" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
                {projectWorkspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            <span>Name</span>
            <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Customer Portal" required maxLength={120} />
          </label>
          <label className="field">
            <span>Description</span>
            <textarea className="input textarea" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What is this project about?" />
          </label>
          {clientOptions.length > 0 && (
            <label className="field">
              <span>Client</span>
              <select id="np-client" className="input" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                <option value="">No client (internal project)</option>
                {clientOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="modal-row modal-row-even">
            <label className="field">
              <span>Start date</span>
              <input id="np-start" className="input" type="date" value={startDate} max={dueDate || undefined} onChange={(e) => setStartDate(e.target.value)} />
            </label>
            <label className="field">
              <span>Due date</span>
              <input id="np-due" className="input" type="date" value={dueDate} min={startDate || undefined} onChange={(e) => setDueDate(e.target.value)} />
            </label>
          </div>
          <div className="modal-row">
            <div className="field">
              <span>Colour</span>
              <div className="color-picker" role="radiogroup" aria-label="Colour">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={color === c}
                    aria-label={c}
                    className={`color-swatch ${color === c ? 'selected' : ''}`}
                    style={{ background: c }}
                    onClick={() => setColor(c)}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
        <footer className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!name.trim() || saving}>
            {saving ? 'Creating…' : 'Create project'}
          </button>
        </footer>
      </form>
    </>
  )
}
