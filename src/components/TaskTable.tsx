// A spreadsheet-style task table: search, filters, sort by any column, group, choose columns.
// Used by the "All tasks" page and a project's Table tab. Clicking a row opens the task panel.
import { useMemo, useState } from 'react'
import type { CustomField } from '../lib/extras'
import type { Milestone, Priority, Task, TaskStatus } from '../lib/types'
import { useApp, useCurrentUser } from '../store/useApp'
import { daysUntil, todayISO } from '../utils/format'
import { PRIORITY_LABELS, PRIORITY_ORDER, STATUS_LABELS, STATUS_ORDER } from '../utils/labels'
import Avatar from './Avatar'
import { DueDate, PriorityBadge, StatusBadge } from './Badges'
import Icon from './Icon'
import TaskCheck from './TaskCheck'

type Col = 'project' | 'assignee' | 'status' | 'priority' | 'due' | 'milestone' | 'start' | 'updated' | 'comments'
type SortKey = 'title' | Col
type Group = 'none' | 'project' | 'assignee' | 'status' | 'priority' | 'milestone'
type DueFilter = 'all' | 'late' | 'today' | 'week' | 'none'

const COL_LABELS: Record<Col, string> = {
  project: 'Project',
  assignee: 'Assignee',
  status: 'Status',
  priority: 'Priority',
  due: 'Due',
  milestone: 'Milestone',
  start: 'Start',
  updated: 'Updated',
  comments: 'Comments',
}
const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 }
const STATUS_RANK: Record<TaskStatus, number> = { todo: 0, in_progress: 1, done: 2 }

function readCols(key: string, fallback: Col[]): Col[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null') as unknown
    return Array.isArray(v) ? (v.filter((c) => c in COL_LABELS) as Col[]) : fallback
  } catch {
    return fallback
  }
}

export default function TaskTable({
  tasks,
  storageKey,
  showProject = true,
  milestones,
  customFields,
  fieldValues,
  emptyText = 'No tasks match these filters.',
  initialStatus = 'open',
  hideSearch = false,
}: {
  tasks: Task[]
  /** Remembers the chosen columns per place (e.g. "all-tasks", "project"). */
  storageKey: string
  showProject?: boolean
  milestones?: Milestone[] | null
  /** The project's custom fields, shown as extra columns. */
  customFields?: CustomField[]
  fieldValues?: Map<string, Map<string, string>>
  emptyText?: string
  /** Starting status filter (Completed tasks starts with "Any status"). */
  initialStatus?: 'open' | 'all' | TaskStatus
  /** The page already has its own search box. */
  hideSearch?: boolean
}) {
  const { openTask } = useApp()
  const me = useCurrentUser()
  const hasMilestones = !!milestones && milestones.length > 0
  const available: Col[] = (['project', 'assignee', 'status', 'priority', 'due', 'milestone', 'start', 'updated', 'comments'] as Col[]).filter(
    (c) => (c !== 'project' || showProject) && (c !== 'milestone' || hasMilestones),
  )
  const colsKey = `tt-table-cols:${storageKey}`
  const [chosen, setChosen] = useState<Col[]>(() => readCols(colsKey, ['project', 'assignee', 'status', 'priority', 'due', 'milestone']))
  const cols = available.filter((c) => chosen.includes(c))
  const [showCols, setShowCols] = useState(false)

  const [q, setQ] = useState('')
  const [status, setStatus] = useState<'open' | 'all' | TaskStatus>(initialStatus)
  const [who, setWho] = useState<'all' | 'me' | 'none' | string>('all')
  const [priority, setPriority] = useState<'all' | Priority>('all')
  const [due, setDue] = useState<DueFilter>('all')
  const [group, setGroup] = useState<Group>('none')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'due', dir: 1 })

  const msById = useMemo(() => new Map((milestones ?? []).map((m) => [m.id, m])), [milestones])
  const people = useMemo(() => {
    const m = new Map<string, { id: string; name: string }>()
    for (const t of tasks) if (t.assignee) m.set(t.assignee.id, t.assignee)
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [tasks])

  const today = todayISO()
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase()
    return tasks.filter((t) => {
      if (status === 'open' ? t.status === 'done' : status !== 'all' && t.status !== status) return false
      if (who === 'me' ? t.assignee_id !== me.id : who === 'none' ? !!t.assignee_id : who !== 'all' && t.assignee_id !== who) return false
      if (priority !== 'all' && t.priority !== priority) return false
      if (due !== 'all') {
        if (due === 'none') {
          if (t.due_date) return false
        } else {
          if (!t.due_date || t.status === 'done') return false
          const d = daysUntil(t.due_date)
          if (due === 'late' && d >= 0) return false
          if (due === 'today' && d !== 0) return false
          if (due === 'week' && (d < 0 || d > 7)) return false
        }
      }
      return !s || t.title.toLowerCase().includes(s) || (t.project?.name.toLowerCase().includes(s) ?? false) || (t.assignee?.name.toLowerCase().includes(s) ?? false)
    })
  }, [tasks, q, status, who, priority, due, me.id])

  const sorted = useMemo(() => {
    const val = (t: Task): string | number => {
      switch (sort.key) {
        case 'title':
          return t.title.toLowerCase()
        case 'project':
          return t.project?.name.toLowerCase() ?? '~'
        case 'assignee':
          return t.assignee?.name.toLowerCase() ?? '~'
        case 'status':
          return STATUS_RANK[t.status]
        case 'priority':
          return PRIORITY_RANK[t.priority]
        case 'due':
          return t.due_date ?? '9999-99-99'
        case 'start':
          return t.start_date ?? '9999-99-99'
        case 'milestone':
          return (t.milestone_id && msById.get(t.milestone_id)?.title.toLowerCase()) || '~'
        case 'updated':
          return -new Date(t.updated_at).getTime()
        case 'comments':
          return -t.comment_count
      }
    }
    return [...filtered].sort((a, b) => {
      const x = val(a)
      const y = val(b)
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || a.title.localeCompare(b.title)
    })
  }, [filtered, sort, msById])

  const groups = useMemo(() => {
    if (group === 'none') return [{ key: 'all', label: '', color: undefined as string | undefined, rows: sorted }]
    const map = new Map<string, { key: string; label: string; color?: string; rank: string | number; rows: Task[] }>()
    for (const t of sorted) {
      let key: string, label: string, color: string | undefined, rank: string | number
      if (group === 'project') [key, label, color, rank] = [t.project?.id ?? '-', t.project?.name ?? 'No project', t.project?.color, t.project?.name ?? '~']
      else if (group === 'assignee') [key, label, color, rank] = [t.assignee_id ?? '-', t.assignee?.name ?? 'Nobody', undefined, t.assignee?.name ?? '~']
      else if (group === 'status') [key, label, color, rank] = [t.status, STATUS_LABELS[t.status], undefined, STATUS_RANK[t.status]]
      else if (group === 'priority') [key, label, color, rank] = [t.priority, PRIORITY_LABELS[t.priority], undefined, PRIORITY_RANK[t.priority]]
      else {
        const m = t.milestone_id ? msById.get(t.milestone_id) : undefined
        ;[key, label, color, rank] = [m?.id ?? '-', m?.title ?? 'No milestone', undefined, m?.due_date ?? (m ? '9999' : '~~~~')]
      }
      if (!map.has(key)) map.set(key, { key, label, color, rank, rows: [] })
      map.get(key)!.rows.push(t)
    }
    return [...map.values()].sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
  }, [sorted, group, msById])

  const toggleCol = (c: Col) => {
    const next = chosen.includes(c) ? chosen.filter((x) => x !== c) : [...chosen, c]
    setChosen(next)
    try {
      localStorage.setItem(colsKey, JSON.stringify(next))
    } catch {
      // not remembered, still works
    }
  }
  const sortBy = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))
  const filtersOn = q || status !== 'open' || who !== 'all' || priority !== 'all' || due !== 'all'
  const lateCount = filtered.filter((t) => t.status !== 'done' && t.due_date && t.due_date < today).length

  const header = (key: SortKey, label: string, className = '') => (
    <th key={key} className={className} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="th-sort" onClick={() => sortBy(key)}>
        {label}
        {sort.key === key && <Icon name={sort.dir === 1 ? 'chevronDown' : 'chevronUp'} size={12} />}
      </button>
    </th>
  )

  return (
    <div className="wt-wrap">
      <div className="table-toolbar">
        {!hideSearch && (
          <label className="table-search">
            <Icon name="search" size={15} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks…" aria-label="Search tasks" />
          </label>
        )}
        <select className="input input-sm" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Status">
          <option value="open">Not done</option>
          <option value="all">Any status</option>
          {STATUS_ORDER.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select className="input input-sm" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Assignee">
          <option value="all">Anyone</option>
          <option value="me">Me</option>
          <option value="none">Nobody</option>
          {people
            .filter((p) => p.id !== me.id)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
        <select className="input input-sm" value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)} aria-label="Priority">
          <option value="all">Any priority</option>
          {PRIORITY_ORDER.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABELS[p]}
            </option>
          ))}
        </select>
        <select className="input input-sm" value={due} onChange={(e) => setDue(e.target.value as DueFilter)} aria-label="Due">
          <option value="all">Any due date</option>
          <option value="late">Late</option>
          <option value="today">Due today</option>
          <option value="week">Next 7 days</option>
          <option value="none">No due date</option>
        </select>
        <select className="input input-sm" value={group} onChange={(e) => setGroup(e.target.value as Group)} aria-label="Group by">
          <option value="none">No grouping</option>
          {showProject && <option value="project">Group by project</option>}
          <option value="assignee">Group by assignee</option>
          <option value="status">Group by status</option>
          <option value="priority">Group by priority</option>
          {hasMilestones && <option value="milestone">Group by milestone</option>}
        </select>
        <div className="table-cols">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowCols((v) => !v)} aria-expanded={showCols}>
            <Icon name="table" size={15} /> Columns
          </button>
          {showCols && (
            <div className="dropdown table-cols-menu">
              {available.map((c) => (
                <label key={c} className="dropdown-item check-item">
                  <input type="checkbox" checked={chosen.includes(c)} onChange={() => toggleCol(c)} /> {COL_LABELS[c]}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="table-summary muted small">
        {filtered.length} task{filtered.length === 1 ? '' : 's'}
        {lateCount > 0 && <span className="text-danger"> · {lateCount} late</span>}
        {filtersOn && (
          <button
            type="button"
            className="link-btn small"
            onClick={() => {
              setQ('')
              setStatus('open')
              setWho('all')
              setPriority('all')
              setDue('all')
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      <div className="card wt-card">
        <table className="wt-table">
          <thead>
            <tr>
              <th className="col-check" aria-label="Done" />
              {header('title', 'Task', 'col-title')}
              {cols.map((c) => header(c, COL_LABELS[c], `col-${c}`))}
              {(customFields ?? []).map((f) => (
                <th key={f.id} className="th-plain col-cf">
                  <span className="th-sort">{f.name}</span>
                </th>
              ))}
            </tr>
          </thead>
          {sorted.length === 0 ? (
            <tbody>
              <tr>
                <td colSpan={cols.length + 2 + (customFields?.length ?? 0)} className="table-empty muted">
                  {emptyText}
                </td>
              </tr>
            </tbody>
          ) : (
            groups.map((g) => (
              <tbody key={g.key}>
                {group !== 'none' && (
                  <tr className="group-row">
                    <td colSpan={cols.length + 2 + (customFields?.length ?? 0)}>
                      {g.color && <span className="dot" style={{ background: g.color }} />} {g.label} <span className="muted">· {g.rows.length}</span>
                    </td>
                  </tr>
                )}
                {g.rows.map((t) => {
                  const m = t.milestone_id ? msById.get(t.milestone_id) : undefined
                  return (
                    <tr key={t.id} className={`wt-row ${t.status === 'done' ? 'is-done' : ''}`} onClick={() => openTask(t.id)}>
                      <td className="col-check" onClick={(e) => e.stopPropagation()}>
                        <TaskCheck task={t} />
                      </td>
                      <td className="col-title">
                        <button type="button" className="link-cell" onClick={(e) => (e.stopPropagation(), openTask(t.id))}>
                          {t.title}
                        </button>
                      </td>
                      {cols.map((c) => (
                        <td key={c} className={`col-${c}`}>
                          {c === 'project' &&
                            (t.project ? (
                              <span className="cell-project">
                                <span className="dot" style={{ background: t.project.color }} />
                                <span className="truncate">{t.project.name}</span>
                              </span>
                            ) : (
                              <span className="muted">—</span>
                            ))}
                          {c === 'assignee' &&
                            (t.assignee ? (
                              <span className="with-avatar">
                                <Avatar user={t.assignee} size={20} />
                                <span className="truncate">{t.assignee.id === me.id ? 'Me' : t.assignee.name}</span>
                              </span>
                            ) : (
                              <span className="muted">Nobody</span>
                            ))}
                          {c === 'status' && <StatusBadge status={t.status} />}
                          {c === 'priority' && <PriorityBadge priority={t.priority} />}
                          {c === 'due' && (t.due_date ? <DueDate date={t.due_date} done={t.status === 'done'} /> : <span className="muted">—</span>)}
                          {c === 'start' && (t.start_date ? <span className="small">{new Date(`${t.start_date}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span> : <span className="muted">—</span>)}
                          {c === 'milestone' && (m ? <span className="cell-milestone truncate"><Icon name="flag" size={12} /> {m.title}</span> : <span className="muted">—</span>)}
                          {c === 'updated' && <span className="small muted">{new Date(t.updated_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}
                          {c === 'comments' && (t.comment_count ? <span className="small"><Icon name="message" size={12} /> {t.comment_count}</span> : <span className="muted">—</span>)}
                        </td>
                      ))}
                      {(customFields ?? []).map((f) => {
                        const v = fieldValues?.get(t.id)?.get(f.id)
                        return (
                          <td key={f.id} className="col-cf">
                            {v === undefined || v === '' ? <span className="muted">—</span> : f.kind === 'checkbox' ? (v === 'true' ? '✓' : '—') : f.kind === 'date' ? new Date(`${v}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : <span className="truncate">{v}</span>}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            ))
          )}
        </table>
      </div>
    </div>
  )
}
