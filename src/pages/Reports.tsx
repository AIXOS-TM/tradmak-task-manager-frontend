// /reports — built-in reports (Teamwork's Reporting): project health, time, tasks, people.
// Calculated in the browser from data you can already see; every report exports to CSV.
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { api } from '../lib/api'
import { usePermissions } from '../lib/permissions'
import { NoAccess } from './Clients'
import { extras, formatHours, NEEDS_017 } from '../lib/extras'
import type { Project, Task, UserRef } from '../lib/types'
import { useApi } from '../lib/useApi'
import { workItems } from '../lib/workItems'
import { addDays, todayISO } from '../utils/format'
import { PROJECT_STATUS_LABELS } from '../utils/labels'
import '../styles/extras.css'
import '../styles/work-items.css'

type Tab = 'projects' | 'time' | 'tasks' | 'people'
const TABS: { id: Tab; label: string }[] = [
  { id: 'projects', label: 'Project health' },
  { id: 'time', label: 'Time' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'people', label: 'People' },
]

function downloadCsv(name: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${name}-${todayISO()}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

export default function Reports() {
  const [params, setParams] = useSearchParams()
  const tab = (TABS.find((t) => t.id === params.get('tab'))?.id ?? 'projects') as Tab
  const { projectWorkspaces } = usePermissions()
  if (projectWorkspaces.length === 0) return <NoAccess what="Reports" />
  return (
    <div className="page">
      <PageHeader crumbs={[{ label: 'Reports' }]} icon="barChart" title="Reports" tabs={TABS.map((t) => ({ ...t, onClick: () => setParams(t.id === 'projects' ? {} : { tab: t.id }, { replace: true }) }))} active={tab} />
      {tab === 'projects' && <ProjectHealth />}
      {tab === 'time' && <TimeReport />}
      {tab === 'tasks' && <TasksReport />}
      {tab === 'people' && <PeopleReport />}
    </div>
  )
}

const CsvButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" className="btn btn-secondary btn-sm tw-toolbar-end" onClick={onClick}>
    <Icon name="download" size={14} /> Export CSV
  </button>
)
const Box = ({ children }: { children: React.ReactNode }) => <div className="card">{children}</div>

// ---------------------------------------------------------------------------
function ProjectHealth() {
  const projects = useApi(() => api.projects(), [], true, { cache: 'projects', persist: true })
  const tasks = useApi(() => workItems.allTasks(false), [], true, { cache: 'all-tasks' })
  const today = todayISO()
  const rows = useMemo(() => {
    const late = new Map<string, number>()
    for (const t of tasks.data ?? []) if (t.project_id && t.due_date && t.due_date < today) late.set(t.project_id, (late.get(t.project_id) ?? 0) + 1)
    return (projects.data ?? [])
      .filter((p) => !p.archived)
      .map((p) => ({ p, late: late.get(p.id) ?? 0, pct: p.task_count ? Math.round((p.done_count / p.task_count) * 100) : 0, overdue: !!p.due_date && p.due_date < today && p.status !== 'completed' }))
      .sort((a, b) => b.late - a.late || a.p.name.localeCompare(b.p.name))
  }, [projects.data, tasks.data, today])
  if (projects.error && !projects.data) return <Box><ErrorState message={projects.error} onRetry={projects.reload} /></Box>
  if (!projects.data) return <Box><LoadingState label="Loading projects…" /></Box>
  const counts = { on_track: 0, at_risk: 0, on_hold: 0, completed: 0 } as Record<Project['status'], number>
  for (const r of rows) counts[r.p.status]++
  return (
    <>
      <div className="report-kpis">
        {(Object.keys(counts) as Project['status'][]).map((s) => (
          <div key={s} className={`card report-kpi kpi-${s}`}>
            <span className="report-kpi-value">{counts[s]}</span>
            <span className="muted small">{PROJECT_STATUS_LABELS[s]}</span>
          </div>
        ))}
        <div className="card report-kpi kpi-late">
          <span className="report-kpi-value">{rows.reduce((n, r) => n + r.late, 0)}</span>
          <span className="muted small">Late tasks</span>
        </div>
      </div>
      <div className="tw-toolbar">
        <span className="muted small">{rows.length} project{rows.length === 1 ? '' : 's'} · {rows.length - counts.completed} active, {counts.completed} completed</span>
        <CsvButton onClick={() => downloadCsv('project-health', [['Project', 'Client', 'Health', 'Owner', 'Due', 'Tasks', 'Done', 'Open', 'Late', 'Progress %'], ...rows.map(({ p, late, pct }) => [p.name, p.client?.name ?? '', PROJECT_STATUS_LABELS[p.status], p.owner?.name ?? '', p.due_date ?? '', p.task_count, p.done_count, p.open_count, late, pct])])} />
      </div>
      <div className="card wt-card">
        <table className="wt-table">
          <thead>
            <tr>
              <th>Project</th>
              <th>Health</th>
              <th>Owner</th>
              <th>Due</th>
              <th className="num">Open</th>
              <th className="num">Late</th>
              <th style={{ width: '20%' }}>Progress</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, late, pct, overdue }) => (
              <tr key={p.id}>
                <td>
                  <Link to={`/projects/${p.id}`} className="with-avatar">
                    <span className="dot" style={{ background: p.color }} /> {p.name}
                  </Link>
                  {p.client && <div className="muted small">{p.client.name}</div>}
                </td>
                <td>
                  <span className={`chip chip-sm health-${p.status}`}>{PROJECT_STATUS_LABELS[p.status]}</span>
                </td>
                <td>{p.owner && <span className="with-avatar"><Avatar user={p.owner} size={20} /> {p.owner.name}</span>}</td>
                <td className={overdue ? 'text-danger' : ''}>{p.due_date ?? '—'}</td>
                <td className="num">{p.open_count}</td>
                <td className={`num ${late ? 'text-danger strong' : ''}`}>{late}</td>
                <td>
                  <div className="progress">
                    <span style={{ width: `${pct}%`, background: p.color }} />
                  </div>
                  <span className="muted small">{pct}%</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
function TimeReport() {
  const today = todayISO()
  const [from, setFrom] = useState(addDays(today, -29))
  const [to, setTo] = useState(today)
  const [by, setBy] = useState<'person' | 'project'>('person')
  const time = useApi(() => extras.timeEntries({ from, to, who: 'all' }), [from, to])
  const data = useMemo(() => {
    const rows = new Map<string, { key: string; label: string; color?: string; user?: UserRef | null; all: number; billable: number; byOther: Map<string, number> }>()
    for (const e of time.data ?? []) {
      const key = by === 'person' ? e.user_id : (e.project_id ?? '-')
      const r = rows.get(key) ?? { key, label: by === 'person' ? (e.user?.name ?? 'Someone') : (e.project?.name ?? 'No project'), color: e.project?.color, user: e.user, all: 0, billable: 0, byOther: new Map() }
      r.all += e.minutes
      if (e.billable) r.billable += e.minutes
      const other = by === 'person' ? (e.project?.name ?? 'No project') : (e.user?.name ?? 'Someone')
      r.byOther.set(other, (r.byOther.get(other) ?? 0) + e.minutes)
      rows.set(key, r)
    }
    return [...rows.values()].sort((a, b) => b.all - a.all)
  }, [time.data, by])
  const total = data.reduce((n, r) => n + r.all, 0)
  if (time.data === null) return <Box><EmptyState icon="clock" title="Time tracking isn't set up yet" text={NEEDS_017} /></Box>
  return (
    <>
      <div className="tw-toolbar">
        <div className="seg-pill" role="group" aria-label="Group by">
          <button type="button" className={by === 'person' ? 'on' : ''} onClick={() => setBy('person')}>
            By person
          </button>
          <button type="button" className={by === 'project' ? 'on' : ''} onClick={() => setBy('project')}>
            By project
          </button>
        </div>
        <input className="input input-sm" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" style={{ width: 'auto' }} />
        <span className="muted small">to</span>
        <input className="input input-sm" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" style={{ width: 'auto' }} />
        <span className="muted small">{formatHours(total)} logged</span>
        <CsvButton onClick={() => downloadCsv(`time-by-${by}`, [[by === 'person' ? 'Person' : 'Project', 'Hours', 'Billable hours', by === 'person' ? 'Projects' : 'People'], ...data.map((r) => [r.label, (r.all / 60).toFixed(2), (r.billable / 60).toFixed(2), [...r.byOther].map(([k, v]) => `${k}: ${(v / 60).toFixed(1)}h`).join('; ')])])} />
      </div>
      {time.error && !time.data ? (
        <Box><ErrorState message={time.error} onRetry={time.reload} /></Box>
      ) : !time.data ? (
        <Box><LoadingState label="Loading time…" /></Box>
      ) : data.length === 0 ? (
        <Box><EmptyState icon="clock" title="No time in this period" text="Only time on projects you manage (and your own) is included." /></Box>
      ) : (
        <div className="card wt-card">
          <table className="wt-table">
            <thead>
              <tr>
                <th>{by === 'person' ? 'Person' : 'Project'}</th>
                <th className="num">Hours</th>
                <th className="num">Billable</th>
                <th style={{ width: '30%' }}>Share</th>
                <th>{by === 'person' ? 'Top projects' : 'Top people'}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.key}>
                  <td>{by === 'person' ? <span className="with-avatar"><Avatar user={r.user ?? null} size={22} /> {r.label}</span> : <span className="with-avatar"><span className="dot" style={{ background: r.color }} /> {r.label}</span>}</td>
                  <td className="num strong">{formatHours(r.all)}</td>
                  <td className="num">{formatHours(r.billable)}</td>
                  <td>
                    <div className="progress">
                      <span style={{ width: `${total ? Math.round((r.all / total) * 100) : 0}%`, background: by === 'person' ? 'var(--accent)' : r.color ?? 'var(--accent)' }} />
                    </div>
                  </td>
                  <td className="muted small">
                    {[...r.byOther]
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 3)
                      .map(([k, v]) => `${k} (${formatHours(v)})`)
                      .join(', ')}
                  </td>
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
function weekOf(iso: string) {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

function TasksReport() {
  const tasks = useApi(() => workItems.allTasks(true), [], true, { cache: 'all-tasks:done' })
  const today = todayISO()
  const weeks = useMemo(() => Array.from({ length: 8 }, (_, i) => weekOf(addDays(today, -7 * (7 - i)))), [today])
  const stats = useMemo(() => {
    const created = new Map<string, number>()
    const done = new Map<string, number>()
    for (const t of tasks.data ?? []) {
      created.set(weekOf(t.created_at), (created.get(weekOf(t.created_at)) ?? 0) + 1)
      if (t.status === 'done') done.set(weekOf(t.updated_at), (done.get(weekOf(t.updated_at)) ?? 0) + 1)
    }
    return { created, done }
  }, [tasks.data])
  if (tasks.error && !tasks.data) return <Box><ErrorState message={tasks.error} onRetry={tasks.reload} /></Box>
  if (!tasks.data) return <Box><LoadingState label="Loading tasks…" /></Box>
  const late = tasks.data.filter((t) => t.status !== 'done' && t.due_date && t.due_date < today).sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? ''))
  const max = Math.max(1, ...weeks.map((w) => Math.max(stats.created.get(w) ?? 0, stats.done.get(w) ?? 0)))
  return (
    <>
      <div className="tw-toolbar">
        <span className="muted small">Created vs completed, last 8 weeks (completed = last updated while done)</span>
        <CsvButton onClick={() => downloadCsv('tasks-by-week', [['Week starting', 'Created', 'Completed'], ...weeks.map((w) => [w, stats.created.get(w) ?? 0, stats.done.get(w) ?? 0])])} />
      </div>
      <div className="card report-bars">
        {weeks.map((w) => (
          <div key={w} className="report-bar-col">
            <div className="report-bar-pair">
              <span className="report-bar created" style={{ height: `${((stats.created.get(w) ?? 0) / max) * 100}%` }} title={`${stats.created.get(w) ?? 0} created`} />
              <span className="report-bar done" style={{ height: `${((stats.done.get(w) ?? 0) / max) * 100}%` }} title={`${stats.done.get(w) ?? 0} completed`} />
            </div>
            <span className="muted small">{new Date(`${w}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
          </div>
        ))}
        <div className="report-legend">
          <span><i className="report-bar created" /> Created</span>
          <span><i className="report-bar done" /> Completed</span>
        </div>
      </div>
      <h2 className="report-h2">Late tasks ({late.length})</h2>
      {late.length === 0 ? (
        <Box><EmptyState icon="checkCircle" title="Nothing is late" text="Every open task is on time." /></Box>
      ) : (
        <LateTable tasks={late} />
      )}
    </>
  )
}

function LateTable({ tasks }: { tasks: Task[] }) {
  return (
    <div className="card wt-card">
      <table className="wt-table">
        <thead>
          <tr>
            <th>Task</th>
            <th>Project</th>
            <th>Assignee</th>
            <th>Due</th>
          </tr>
        </thead>
        <tbody>
          {tasks.slice(0, 100).map((t) => (
            <tr key={t.id}>
              <td className="strong">{t.title}</td>
              <td>{t.project && <span className="with-avatar"><span className="dot" style={{ background: t.project.color }} /> {t.project.name}</span>}</td>
              <td>{t.assignee ? <span className="with-avatar"><Avatar user={t.assignee} size={20} /> {t.assignee.name}</span> : <span className="muted small">Nobody</span>}</td>
              <td className="text-danger">{t.due_date}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------
function PeopleReport() {
  const tasks = useApi(() => workItems.allTasks(true), [], true, { cache: 'all-tasks:done' })
  const today = todayISO()
  const monthAgo = addDays(today, -30)
  const rows = useMemo(() => {
    const m = new Map<string, { user: UserRef; open: number; late: number; done30: number }>()
    for (const t of tasks.data ?? []) {
      if (!t.assignee) continue
      const r = m.get(t.assignee.id) ?? { user: t.assignee, open: 0, late: 0, done30: 0 }
      if (t.status === 'done') {
        if (t.updated_at.slice(0, 10) >= monthAgo) r.done30++
      } else {
        r.open++
        if (t.due_date && t.due_date < today) r.late++
      }
      m.set(t.assignee.id, r)
    }
    return [...m.values()].sort((a, b) => b.open - a.open)
  }, [tasks.data, today, monthAgo])
  if (tasks.error && !tasks.data) return <Box><ErrorState message={tasks.error} onRetry={tasks.reload} /></Box>
  if (!tasks.data) return <Box><LoadingState label="Loading…" /></Box>
  return (
    <>
      <div className="tw-toolbar">
        <span className="muted small">Open and late tasks per person, and what they finished in the last 30 days</span>
        <CsvButton onClick={() => downloadCsv('people', [['Person', 'Open', 'Late', 'Completed (30 days)'], ...rows.map((r) => [r.user.name, r.open, r.late, r.done30])])} />
      </div>
      <div className="card wt-card">
        <table className="wt-table">
          <thead>
            <tr>
              <th>Person</th>
              <th className="num">Open</th>
              <th className="num">Late</th>
              <th className="num">Completed (30 days)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.user.id}>
                <td>
                  <Link to={`/people?person=${r.user.id}`} className="with-avatar">
                    <Avatar user={r.user} size={22} /> {r.user.name}
                  </Link>
                </td>
                <td className="num">{r.open}</td>
                <td className={`num ${r.late ? 'text-danger strong' : ''}`}>{r.late}</td>
                <td className="num">{r.done30}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
