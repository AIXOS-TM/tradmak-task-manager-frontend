// A project's extra tabs: Overview (dashboard + activity), Time, Files, Finance (budget),
// Automations and Fields (custom fields). Managers edit; everyone on the project can look.
import { useState, type FormEvent } from 'react'
import { api, errorMessage } from '../lib/api'
import { finance } from '../lib/finance'
import { extras, formatHours, localDate, NEEDS_017, type ActionKind, type Budget, type CustomField, type FieldKind, type TriggerKind } from '../lib/extras'
import type { Milestone, Project, Task } from '../lib/types'
import { useApi } from '../lib/useApi'
import { useDefaultCurrency } from '../lib/useDefaultCurrency'
import { useTimeChanges } from '../lib/useTimeChanges'
import { ActivityText } from '../pages/AdminActivity'
import { useApp } from '../store/useApp'
import { daysUntil, formatDue, timeAgo } from '../utils/format'
import { PRIORITY_LABELS, PRIORITY_ORDER, STATUS_LABELS, STATUS_ORDER } from '../utils/labels'
import Avatar from './Avatar'
import { StatusBadge } from './Badges'
import Icon, { type IconName } from './Icon'
import { EmptyState, ErrorState, LoadingState } from './States'
import { LogTimeModal } from './TimeTracking'

const card = (title: string, body: React.ReactNode, extra?: React.ReactNode) => (
  <section className="card ov-card">
    <header className="ov-head">
      <h3>{title}</h3>
      {extra}
    </header>
    {body}
  </section>
)

const NotSetUp = ({ what }: { what: string }) => (
  <div className="card">
    <EmptyState icon="alert" title={`${what} isn't set up yet`} text={NEEDS_017} />
  </div>
)

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export function ProjectOverview({ project, tasks, milestones, manager, onOpenTab }: { project: Project; tasks: Task[]; milestones: Milestone[] | null | undefined; manager: boolean; onOpenTab: (tab: string) => void }) {
  const { openTask } = useApp()
  const [weekStart] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
    return localDate(d)
  })
  const time = useApi(() => extras.timeEntries({ from: weekStart, to: '2999-12-31', projectId: project.id }), [project.id, weekStart])
  useTimeChanges(time.reload)
  const activity = useApi(() => api.activity(null, { projectId: project.id, limit: 15 }), [project.id])

  const open = tasks.filter((t) => t.status !== 'done')
  const done = tasks.length - open.length
  const late = open.filter((t) => t.due_date && daysUntil(t.due_date) < 0)
  const week = open.filter((t) => t.due_date && daysUntil(t.due_date) >= 0 && daysUntil(t.due_date) <= 7)
  const unassigned = open.filter((t) => !t.assignee_id)
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0
  const byPerson = new Map<string, { user: Task['assignee']; n: number; late: number }>()
  for (const t of open) {
    if (!t.assignee) continue
    const r = byPerson.get(t.assignee.id) ?? { user: t.assignee, n: 0, late: 0 }
    r.n++
    if (t.due_date && daysUntil(t.due_date) < 0) r.late++
    byPerson.set(t.assignee.id, r)
  }
  const people = [...byPerson.values()].sort((a, b) => b.n - a.n)
  const maxN = Math.max(1, ...people.map((p) => p.n))
  const nextMs = (milestones ?? []).filter((m) => !m.completed_at).slice(0, 3)
  const weekMinutes = (time.data ?? []).reduce((n, e) => n + e.minutes, 0)

  const stat = (label: string, value: React.ReactNode, tone = '', onClick?: () => void) => (
    <button type="button" className={`ov-stat ${tone}`} onClick={onClick} disabled={!onClick}>
      <span className="ov-stat-value">{value}</span>
      <span className="ov-stat-label">{label}</span>
    </button>
  )

  return (
    <div className="overview">
      <div className="ov-stats">
        {stat('Done', `${pct}%`, '', () => onOpenTab('table'))}
        {stat('Open tasks', open.length, '', () => onOpenTab('table'))}
        {stat('Late', late.length, late.length ? 'danger' : '', () => onOpenTab('table'))}
        {stat('Due in 7 days', week.length, '', () => onOpenTab('table'))}
        {stat('No owner', unassigned.length, unassigned.length ? 'warn' : '', () => onOpenTab('table'))}
        {time.data !== null && stat(manager ? 'Team time this week' : 'Your time this week', formatHours(weekMinutes), '', () => onOpenTab('time'))}
      </div>

      <div className="ov-grid">
        {card(
          'Late & due soon',
          late.length + week.length === 0 ? (
            <p className="muted ov-empty">Nothing late or due this week</p>
          ) : (
            <ul className="ov-list">
              {[...late, ...week].slice(0, 8).map((t) => (
                <li key={t.id}>
                  <button type="button" className="ov-row" onClick={() => openTask(t.id)}>
                    <StatusBadge status={t.status} />
                    <span className="truncate">{t.title}</span>
                    <span className={`small ${t.due_date && daysUntil(t.due_date) < 0 ? 'text-danger' : 'muted'}`}>{t.due_date ? formatDue(t.due_date) : ''}</span>
                    {t.assignee && <Avatar user={t.assignee} size={20} />}
                  </button>
                </li>
              ))}
            </ul>
          ),
        )}
        {card(
          'Who is doing what',
          people.length === 0 ? (
            <p className="muted ov-empty">No open tasks with an owner.</p>
          ) : (
            <ul className="ov-list">
              {people.map((p) => (
                <li key={p.user!.id} className="ov-person">
                  <Avatar user={p.user} size={24} />
                  <span className="truncate">{p.user!.name}</span>
                  <span className="ov-bar">
                    <span style={{ width: `${(p.n / maxN) * 100}%` }} />
                  </span>
                  <span className="small">
                    {p.n} open{p.late ? <span className="text-danger"> · {p.late} late</span> : ''}
                  </span>
                </li>
              ))}
            </ul>
          ),
        )}
        {milestones !== null &&
          card(
            'Next milestones',
            nextMs.length === 0 ? (
              <p className="muted ov-empty">No open milestones.</p>
            ) : (
              <ul className="ov-list">
                {nextMs.map((m) => (
                  <li key={m.id} className="ov-ms">
                    <Icon name="flag" size={14} />
                    <span className="truncate">{m.title}</span>
                    <span className="ov-bar">
                      <span style={{ width: `${m.task_count ? (m.done_count / m.task_count) * 100 : 0}%` }} />
                    </span>
                    <span className={`small ${m.due_date && daysUntil(m.due_date) < 0 ? 'text-danger' : 'muted'}`}>{m.due_date ? formatDue(m.due_date) : 'No date'}</span>
                  </li>
                ))}
              </ul>
            ),
            <button type="button" className="link-btn small" onClick={() => onOpenTab('milestones')}>
              All milestones
            </button>,
          )}
        {card(
          'Recent activity',
          activity.error ? (
            <p className="muted ov-empty">Activity needs database update 017.</p>
          ) : !activity.data ? (
            <LoadingState label="Loading…" />
          ) : activity.data.entries.length === 0 ? (
            <p className="muted ov-empty">Nothing has happened yet.</p>
          ) : (
            <ul className="ov-activity">
              {activity.data.entries.map((e) => (
                <li key={e.id}>
                  <Avatar user={e.actor} size={22} />
                  <span className="ov-activity-text">
                    <ActivityText entry={e} />
                    <span className="muted small"> · {timeAgo(e.created_at)}</span>
                  </span>
                </li>
              ))}
            </ul>
          ),
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

export function ProjectTime({ project, manager }: { project: Project; manager: boolean }) {
  const [range, setRange] = useState<'30' | '90' | 'all'>('30')
  const [now] = useState(() => Date.now())
  const from = range === 'all' ? '2000-01-01' : localDate(new Date(now - Number(range) * 86400000))
  const entries = useApi(() => extras.timeEntries({ from, to: '2999-12-31', projectId: project.id }), [project.id, from])
  useTimeChanges(entries.reload)
  const [logging, setLogging] = useState(false)
  if (entries.data === null) return <NotSetUp what="Time tracking" />
  if (entries.error && !entries.data) return <div className="card"><ErrorState message={entries.error} onRetry={entries.reload} /></div>
  if (!entries.data) return <div className="card"><LoadingState label="Loading time…" /></div>
  const list = entries.data
  const total = list.reduce((n, e) => n + e.minutes, 0)
  const group = (key: (e: (typeof list)[number]) => string, label: (e: (typeof list)[number]) => string) => {
    const m = new Map<string, { label: string; minutes: number; first: (typeof list)[number] }>()
    for (const e of list) {
      const k = key(e)
      const r = m.get(k) ?? { label: label(e), minutes: 0, first: e }
      r.minutes += e.minutes
      m.set(k, r)
    }
    return [...m.values()].sort((a, b) => b.minutes - a.minutes)
  }
  const byPerson = group((e) => e.user_id, (e) => e.user?.name ?? 'Someone')
  const byTask = group((e) => e.task_id ?? '-', (e) => e.task?.title ?? 'General project work')

  return (
    <div className="ptime">
      <div className="time-bar">
        <select className="input input-sm" value={range} onChange={(e) => setRange(e.target.value as typeof range)} aria-label="Period">
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
          <option value="all">All time</option>
        </select>
        <span className="muted small">
          {formatHours(total)} in {list.length} entries{manager ? '' : ' (yours)'}
        </span>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setLogging(true)}>
          <Icon name="plus" size={14} /> Log time
        </button>
      </div>
      {list.length === 0 ? (
        <div className="card">
          <EmptyState icon="clock" title="No time logged yet" text="Log time on a task (task panel → Log time) or start the timer at the top." />
        </div>
      ) : (
        <div className="ov-grid">
          {card(
            manager ? 'By person' : 'Your time',
            <ul className="ov-list">
              {byPerson.map((r) => (
                <li key={r.label} className="ov-person">
                  <Avatar user={r.first.user} size={22} />
                  <span className="truncate">{r.label}</span>
                  <span className="ov-bar">
                    <span style={{ width: `${(r.minutes / total) * 100}%` }} />
                  </span>
                  <span className="small strong">{formatHours(r.minutes)}</span>
                </li>
              ))}
            </ul>,
          )}
          {card(
            'By task',
            <ul className="ov-list">
              {byTask.slice(0, 12).map((r) => (
                <li key={r.label} className="ov-person">
                  <Icon name="tasks" size={14} />
                  <span className="truncate">{r.label}</span>
                  <span className="ov-bar">
                    <span style={{ width: `${(r.minutes / total) * 100}%` }} />
                  </span>
                  <span className="small strong">{formatHours(r.minutes)}</span>
                </li>
              ))}
            </ul>,
          )}
        </div>
      )}
      {logging && <LogTimeModal onClose={() => setLogging(false)} onSaved={entries.reload} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

const fileIcon = (mime: string): IconName => (mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'play' : mime.startsWith('audio/') ? 'mic' : /sheet|excel|csv/.test(mime) ? 'table' : 'file')
const size = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`)

export function ProjectFiles({ project }: { project: Project }) {
  const { openTask } = useApp()
  const files = useApi(() => extras.projectFiles(project.id), [project.id])
  const [q, setQ] = useState('')
  if (files.error && !files.data) return <div className="card"><ErrorState message={files.error} onRetry={files.reload} /></div>
  if (!files.data) return <div className="card"><LoadingState label="Loading files…" /></div>
  const s = q.trim().toLowerCase()
  const list = files.data.filter((f) => !s || f.file_name.toLowerCase().includes(s) || (f.task?.title.toLowerCase().includes(s) ?? false))
  return (
    <div>
      <div className="time-bar">
        <label className="table-search">
          <Icon name="search" size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search files…" aria-label="Search files" />
        </label>
        <span className="muted small">
          {files.data.length} file{files.data.length === 1 ? '' : 's'} · {size(files.data.reduce((n, f) => n + f.size_bytes, 0))}
        </span>
      </div>
      {list.length === 0 ? (
        <div className="card">
          <EmptyState icon="paperclip" title={files.data.length ? 'No files match' : 'No files yet'} text="Files attached to comments on this project's tasks show up here." />
        </div>
      ) : (
        <ul className="file-grid">
          {list.map((f) => (
            <li key={f.id} className="card file-card">
              <span className="file-icon" aria-hidden="true">
                {f.mime_type.startsWith('image/') && f.url ? <img src={f.url} alt="" loading="lazy" /> : <Icon name={fileIcon(f.mime_type)} size={20} />}
              </span>
              <div className="file-main">
                {f.url ? (
                  <a href={f.url} target="_blank" rel="noreferrer" className="file-name truncate" title={f.file_name}>
                    {f.file_name}
                  </a>
                ) : (
                  <span className="file-name truncate">{f.file_name}</span>
                )}
                <span className="muted small truncate">
                  {size(f.size_bytes)} · {f.uploader?.name ?? 'Someone'} · {timeAgo(f.created_at)}
                </span>
                {f.task && (
                  <button type="button" className="link-btn small truncate" onClick={() => openTask(f.task!.id)}>
                    On “{f.task.title}”
                  </button>
                )}
              </div>
              {f.url && (
                <a href={f.url} download={f.file_name} className="icon-btn" aria-label={`Download ${f.file_name}`}>
                  <Icon name="download" size={16} />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Finance (budget)
// ---------------------------------------------------------------------------

export function ProjectFinance({ project, manager }: { project: Project; manager: boolean }) {
  const { showToast, invalidate } = useApp()
  const budget = useApi(() => extras.budget(project.id), [project.id], manager)
  const time = useApi(() => extras.timeEntries({ from: '2000-01-01', to: '2999-12-31', projectId: project.id }), [project.id], manager)
  useTimeChanges(time.reload)
  // Money budgets count time like invoices do (each person's rate, else the budget's) + billable expenses (021).
  const rates = useApi(() => finance.rates(project.workspace_id).catch(() => null), [project.workspace_id], manager)
  const spent = useApi(() => finance.expenses().catch(() => null), [project.id], manager)
  const [editing, setEditing] = useState(false)
  if (!manager) return <div className="card"><EmptyState icon="lock" title="Only managers see the budget" text="Ask an admin or manager of this project." /></div>
  if (budget.data === undefined && !budget.loading && !budget.error) return <NotSetUp what="Budgets" />
  if (budget.error && budget.data === undefined) return <div className="card"><ErrorState message={budget.error} onRetry={budget.reload} /></div>
  if (budget.data === undefined || !time.data) return <div className="card"><LoadingState label="Loading budget…" /></div>

  const b = budget.data
  const entries = time.data
  const minutes = entries.reduce((n, e) => n + e.minutes, 0)
  const billable = entries.filter((e) => e.billable).reduce((n, e) => n + e.minutes, 0)
  const rateOf = new Map((rates.data ?? []).map((r) => [r.user_id, r.billable_rate]))
  const timeMoney = entries.filter((e) => e.billable).reduce((n, e) => n + (e.minutes / 60) * (rateOf.get(e.user_id) ?? b?.hourly_rate ?? 0), 0)
  const expenseMoney = (spent.data ?? []).filter((x) => x.project_id === project.id && x.billable).reduce((n, x) => n + x.amount, 0)
  const used = b ? (b.kind === 'hours' ? minutes / 60 : timeMoney + expenseMoney) : 0
  const pct = b ? Math.round((used / b.amount) * 100) : 0
  const money = (n: number) => (b ? new Intl.NumberFormat(undefined, { style: 'currency', currency: b.currency, maximumFractionDigits: 0 }).format(n) : '')
  const fmt = (n: number) => (b?.kind === 'hours' ? `${Math.round(n * 10) / 10}h` : money(n))

  return (
    <div className="finance">
      {!b && !editing ? (
        <div className="card">
          <EmptyState
            icon="briefcase"
            title="No budget yet"
            text={`So far ${formatHours(minutes)} has been logged on this project. Set a budget in hours or money to see how much is left.`}
            action={
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing(true)}>
                <Icon name="plus" size={14} /> Set a budget
              </button>
            }
          />
        </div>
      ) : editing ? (
        <BudgetForm
          projectId={project.id}
          workspaceId={project.workspace_id}
          existing={b}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            budget.reload()
            invalidate()
          }}
        />
      ) : (
        b && (
          <section className="card budget-card">
            <header className="ov-head">
              <h3>{b.kind === 'hours' ? 'Time budget' : 'Money budget'}</h3>
              <div className="milestone-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
                  <Icon name="edit" size={14} /> Edit
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove budget"
                  onClick={() => window.confirm('Remove this budget? Logged time stays.') && void extras.deleteBudget(project.id).then(() => (showToast('Budget removed'), budget.reload()), (e) => showToast(errorMessage(e), 'error'))}
                >
                  <Icon name="trash" size={14} />
                </button>
              </div>
            </header>
            <div className="budget-numbers">
              <div>
                <span className="ov-stat-value">{fmt(used)}</span>
                <span className="ov-stat-label">used</span>
              </div>
              <div>
                <span className="ov-stat-value">{fmt(b.amount)}</span>
                <span className="ov-stat-label">budget</span>
              </div>
              <div>
                <span className={`ov-stat-value ${used > b.amount ? 'text-danger' : ''}`}>{fmt(Math.abs(b.amount - used))}</span>
                <span className="ov-stat-label">{used > b.amount ? 'over budget' : 'left'}</span>
              </div>
            </div>
            <div className={`progress budget-bar ${pct >= 100 ? 'over' : pct >= 80 ? 'warn' : ''}`}>
              <span style={{ width: `${Math.min(100, pct)}%` }} />
            </div>
            <p className="muted small">
              {pct}% used · {formatHours(minutes)} logged{b.kind === 'money' ? ` · ${formatHours(billable)} billable time = ${money(timeMoney)}${expenseMoney ? ` + ${money(expenseMoney)} expenses` : ''}` : ''}
              {pct >= 80 && pct < 100 && <span className="text-warning"> · getting close to the budget</span>}
            </p>
          </section>
        )
      )}
    </div>
  )
}

function BudgetForm({ projectId, workspaceId, existing, onCancel, onSaved }: { projectId: string; workspaceId: string; existing: Budget | null; onCancel: () => void; onSaved: () => void }) {
  const { showToast } = useApp()
  const [kind, setKind] = useState<Budget['kind']>(existing?.kind ?? 'hours')
  const [amount, setAmount] = useState(existing ? String(existing.amount) : '')
  const [rate, setRate] = useState(existing?.hourly_rate != null ? String(existing.hourly_rate) : '')
  const orgCurrency = useDefaultCurrency(workspaceId)
  const [picked, setCurrency] = useState<string | null>(null)
  const currency = picked ?? existing?.currency ?? orgCurrency
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const a = Number(amount)
    if (!(a > 0)) return setError('Enter an amount above 0.')
    if (kind === 'money' && rate !== '' && !(Number(rate) >= 0)) return setError('Enter what one hour of work is worth, or leave it empty.')
    setSaving(true)
    setError(null)
    try {
      await extras.saveBudget({ project_id: projectId, kind, amount: a, hourly_rate: kind === 'money' && rate !== '' ? Number(rate) : null, currency: currency.toUpperCase() })
      showToast('Budget saved')
      onSaved()
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }
  return (
    <form className="card budget-form" onSubmit={submit}>
      <h3>{existing ? 'Edit budget' : 'Set a budget'}</h3>
      {error && <p className="form-error">{error}</p>}
      <div className="segmented" role="radiogroup" aria-label="Budget type">
        {(['hours', 'money'] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
            {k === 'hours' ? 'Hours' : 'Money'}
          </button>
        ))}
      </div>
      <div className="modal-row modal-row-even">
        <label className="field">
          <span>{kind === 'hours' ? 'Hours' : 'Amount'}</span>
          <input id="bf-amount" className="input" type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </label>
        {kind === 'money' && (
          <>
            <label className="field">
              <span>Value of one hour (optional)</span>
              <input id="bf-rate" className="input" type="number" min="0" step="any" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Used when a person has no rate in Finance → Rates" />
            </label>
            <label className="field">
              <span>Currency</span>
              <select id="bf-currency" className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {[...new Set([currency, 'USD', 'PKR', 'AED', 'SAR', 'EUR', 'GBP'])].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      <div className="nm-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save budget'}
        </button>
      </div>
    </form>
  )
}

// ---------------------------------------------------------------------------
// Automations
// ---------------------------------------------------------------------------

export const TRIGGERS: Record<TriggerKind, string> = { task_created: 'A task is created', status_changed: 'A task moves to', priority_changed: 'A task’s priority becomes', assigned: 'A task is assigned to someone' }
export const ACTIONS: Record<ActionKind, string> = { assign: 'Assign it to', set_priority: 'Set priority to', set_status: 'Move it to', set_milestone: 'Put it in milestone', notify: 'Notify' }

export function ProjectAutomations({ project, manager, milestones }: { project: Project; manager: boolean; milestones: Milestone[] | null | undefined }) {
  const { showToast } = useApp()
  const rules = useApi(() => extras.rules(project.id), [project.id])
  const people = useApi(() => api.users(project.workspace_id), [project.workspace_id])
  const [editing, setEditing] = useState(false)
  if (rules.data === null) return <NotSetUp what="Automations" />
  if (rules.error && !rules.data) return <div className="card"><ErrorState message={rules.error} onRetry={rules.reload} /></div>
  if (!rules.data) return <div className="card"><LoadingState label="Loading automations…" /></div>
  const name = (id: string) => people.data?.find((p) => p.id === id)?.name ?? 'someone'
  const valueText = (kind: ActionKind | TriggerKind, v: string) =>
    kind === 'assign' || kind === 'notify' ? name(v) : kind === 'set_milestone' ? (milestones?.find((m) => m.id === v)?.title ?? 'a milestone') : kind === 'set_priority' || kind === 'priority_changed' ? PRIORITY_LABELS[v as keyof typeof PRIORITY_LABELS] : kind === 'set_status' || kind === 'status_changed' ? STATUS_LABELS[v as keyof typeof STATUS_LABELS] : ''

  return (
    <div className="automations">
      <div className="time-bar">
        <span className="muted small">Rules run by themselves when tasks in this project change. A change made by a rule doesn't start other rules.</span>
        {manager && !editing && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing(true)}>
            <Icon name="plus" size={14} /> New automation
          </button>
        )}
      </div>
      {editing && <RuleForm project={project} milestones={milestones ?? []} people={(people.data ?? []).filter((p) => p.status !== 'deactivated')} onCancel={() => setEditing(false)} onSaved={() => (setEditing(false), rules.reload())} />}
      {rules.data.length === 0 && !editing ? (
        <div className="card">
          <EmptyState icon="sparkles" title="No automations yet" text={manager ? 'Example: "When a task moves to Done → notify the project owner", or "When a task is created → assign it to Sara".' : 'Managers can add rules that run by themselves.'} />
        </div>
      ) : (
        <ul className="rule-list">
          {rules.data.map((r) => (
            <li key={r.id} className={`card rule ${r.enabled ? '' : 'is-off'}`}>
              <span className="rule-icon" aria-hidden="true">
                <Icon name="sparkles" size={16} />
              </span>
              <div className="rule-main">
                <strong>{r.name}</strong>
                <span className="small">
                  <span className="rule-when">When</span> {TRIGGERS[r.trigger_kind].toLowerCase()} {valueText(r.trigger_kind, r.trigger_value)} <span className="rule-then">→</span> {ACTIONS[r.action_kind].toLowerCase()} {valueText(r.action_kind, r.action_value)}
                </span>
                <span className="muted small">{r.run_count ? `Ran ${r.run_count} time${r.run_count === 1 ? '' : 's'}${r.last_run_at ? `, last ${timeAgo(r.last_run_at)}` : ''}` : 'Has not run yet'}</span>
              </div>
              {manager && (
                <div className="milestone-actions">
                  <label className="switch" title={r.enabled ? 'On' : 'Off'}>
                    <input type="checkbox" checked={r.enabled} aria-label={`${r.name} on`} onChange={(e) => void extras.saveRule({ ...r, enabled: e.target.checked }).then(rules.reload, (err) => showToast(errorMessage(err), 'error'))} />
                    <span />
                  </label>
                  <button type="button" className="icon-btn" aria-label={`Delete ${r.name}`} onClick={() => window.confirm(`Delete "${r.name}"?`) && void extras.deleteRule(r.id).then(() => (showToast('Automation deleted'), rules.reload()), (err) => showToast(errorMessage(err), 'error'))}>
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function RuleForm({ project, milestones, people, onCancel, onSaved }: { project: Project; milestones: Milestone[]; people: { id: string; name: string }[]; onCancel: () => void; onSaved: () => void }) {
  const [trigger, setTrigger] = useState<TriggerKind>('status_changed')
  const [tv, setTv] = useState('done')
  const [action, setAction] = useState<ActionKind>('notify')
  const [av, setAv] = useState(project.owner_id || people[0]?.id || '')
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const needsTv = trigger === 'status_changed' || trigger === 'priority_changed'
  const valueSelect = (kind: string, value: string, set: (v: string) => void, label: string) =>
    kind === 'status_changed' || kind === 'set_status' ? (
      <select className="input" value={value} onChange={(e) => set(e.target.value)} aria-label={label}>
        {STATUS_ORDER.map((s) => (
          <option key={s} value={s}>
            {STATUS_LABELS[s]}
          </option>
        ))}
      </select>
    ) : kind === 'priority_changed' || kind === 'set_priority' ? (
      <select className="input" value={value} onChange={(e) => set(e.target.value)} aria-label={label}>
        {PRIORITY_ORDER.map((p) => (
          <option key={p} value={p}>
            {PRIORITY_LABELS[p]}
          </option>
        ))}
      </select>
    ) : kind === 'set_milestone' ? (
      <select className="input" value={value} onChange={(e) => set(e.target.value)} aria-label={label}>
        <option value="">Pick a milestone</option>
        {milestones.filter((m) => !m.completed_at).map((m) => (
          <option key={m.id} value={m.id}>
            {m.title}
          </option>
        ))}
      </select>
    ) : (
      <select className="input" value={value} onChange={(e) => set(e.target.value)} aria-label={label}>
        <option value="">Pick someone</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    )
  const pickAction = (a: ActionKind) => {
    setAction(a)
    setAv(a === 'set_priority' ? 'high' : a === 'set_status' ? 'in_progress' : a === 'set_milestone' ? (milestones.find((m) => !m.completed_at)?.id ?? '') : project.owner_id || '')
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!av) return setError('Finish the "then" part.')
    setSaving(true)
    setError(null)
    const auto = `${TRIGGERS[trigger]}${needsTv ? ` ${tv.replace('_', ' ')}` : ''} → ${ACTIONS[action].toLowerCase()}`
    try {
      await extras.saveRule({ project_id: project.id, name: name.trim() || auto.slice(0, 120), enabled: true, trigger_kind: trigger, trigger_value: needsTv ? tv : '', action_kind: action, action_value: av })
      onSaved()
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }
  return (
    <form className="card rule-form" onSubmit={submit}>
      <h3>New automation</h3>
      {error && <p className="form-error">{error}</p>}
      <div className="rule-row">
        <span className="rule-when">When</span>
        <select className="input" value={trigger} onChange={(e) => { const t = e.target.value as TriggerKind; setTrigger(t); setTv(t === 'priority_changed' ? 'urgent' : 'done') }} aria-label="When">
          {(Object.keys(TRIGGERS) as TriggerKind[]).map((t) => (
            <option key={t} value={t}>
              {TRIGGERS[t]}
            </option>
          ))}
        </select>
        {needsTv && valueSelect(trigger, tv, setTv, 'Trigger value')}
      </div>
      <div className="rule-row">
        <span className="rule-then">Then</span>
        <select className="input" value={action} onChange={(e) => pickAction(e.target.value as ActionKind)} aria-label="Then">
          {(Object.keys(ACTIONS) as ActionKind[]).map((a) => (
            <option key={a} value={a}>
              {ACTIONS[a]}
            </option>
          ))}
        </select>
        {valueSelect(action, av, setAv, 'Action value')}
      </div>
      <label className="field">
        <span>Name (optional)</span>
        <input id="rf-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tell Sara when design is done" maxLength={120} />
      </label>
      <div className="nm-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save automation'}
        </button>
      </div>
    </form>
  )
}

// ---------------------------------------------------------------------------
// Custom fields
// ---------------------------------------------------------------------------

const KIND_LABELS: Record<FieldKind, string> = { text: 'Text', number: 'Number', date: 'Date', select: 'Choice list', checkbox: 'Checkbox' }

export function ProjectFields({ project, manager }: { project: Project; manager: boolean }) {
  const { showToast } = useApp()
  const fields = useApi(() => extras.fields(project.id), [project.id], true, { cache: 'fields' })
  const [name, setName] = useState('')
  const [kind, setKind] = useState<FieldKind>('text')
  const [options, setOptions] = useState('')
  const [busy, setBusy] = useState(false)
  if (fields.data === null) return <NotSetUp what="Custom fields" />
  if (fields.error && !fields.data) return <div className="card"><ErrorState message={fields.error} onRetry={fields.reload} /></div>
  if (!fields.data) return <div className="card"><LoadingState label="Loading fields…" /></div>
  const list = fields.data
  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true)
    try {
      await fn()
      showToast(ok)
      fields.reload()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    if (kind === 'select' && options.split(',').filter((o) => o.trim()).length < 2) return showToast('Give at least two choices, separated by commas.', 'error')
    void run(async () => {
      await extras.saveField({ project_id: project.id, name, kind, options: options.split(','), position: list.length })
      setName('')
      setOptions('')
    }, `Field "${name.trim()}" added`)
  }
  const move = (f: CustomField, dir: -1 | 1) => {
    const other = list[list.indexOf(f) + dir]
    if (!other) return
    void run(async () => {
      await extras.saveField({ ...f, position: other.position === f.position ? f.position + dir : other.position })
      await extras.saveField({ ...other, position: f.position })
    }, 'Order saved')
  }
  return (
    <div className="fields-view">
      <p className="muted small">Extra fields for every task in this project (for example “Client approval”, “Story points”, “Platform”). Fill them in from the task panel; they show as columns in the Table tab.</p>
      {list.length === 0 ? (
        <div className="card">
          <EmptyState icon="list" title="No custom fields yet" />
        </div>
      ) : (
        <ul className="rule-list">
          {list.map((f, i) => (
            <li key={f.id} className="card rule">
              <span className="rule-icon" aria-hidden="true">
                <Icon name="list" size={16} />
              </span>
              <div className="rule-main">
                <strong>{f.name}</strong>
                <span className="muted small">
                  {KIND_LABELS[f.kind]}
                  {f.kind === 'select' && `: ${f.options.join(', ')}`}
                </span>
              </div>
              {manager && (
                <div className="milestone-actions">
                  <button type="button" className="icon-btn" aria-label={`Move ${f.name} up`} disabled={busy || i === 0} onClick={() => move(f, -1)}>
                    <Icon name="chevronUp" size={14} />
                  </button>
                  <button type="button" className="icon-btn" aria-label={`Move ${f.name} down`} disabled={busy || i === list.length - 1} onClick={() => move(f, 1)}>
                    <Icon name="chevronDown" size={14} />
                  </button>
                  <button type="button" className="icon-btn" aria-label={`Delete ${f.name}`} disabled={busy} onClick={() => window.confirm(`Delete the field "${f.name}" and its values on every task?`) && void run(() => extras.deleteField(f.id), 'Field deleted')}>
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {manager && (
        <form className="card rule-form" onSubmit={add}>
          <h3>Add a field</h3>
          <div className="rule-row">
            <input id="cf-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Field name" maxLength={60} aria-label="Field name" />
            <select id="cf-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as FieldKind)} aria-label="Field type">
              {(Object.keys(KIND_LABELS) as FieldKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </select>
            <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
              Add
            </button>
          </div>
          {kind === 'select' && <input id="cf-options" className="input" value={options} onChange={(e) => setOptions(e.target.value)} placeholder="Choices, separated by commas (e.g. Web, iOS, Android)" aria-label="Choices" />}
        </form>
      )}
    </div>
  )
}

/** Task panel: fill in the project's custom fields. */
export function TaskFieldsSection({ task, canEdit }: { task: Task; canEdit: boolean }) {
  const { showToast } = useApp()
  const fields = useApi(() => extras.fields(task.project_id!), [task.project_id ?? ''], !!task.project_id, { cache: 'fields' })
  const values = useApi(() => extras.fieldValues([task.id]), [task.id], !!task.project_id)
  if (!task.project_id || !fields.data || fields.data.length === 0 || !values.data) return null
  const mine = values.data.get(task.id) ?? new Map<string, string>()
  const save = (f: CustomField, v: string | null) =>
    void extras.setFieldValue(task.id, f.id, v).then(values.reload, (err) => {
      showToast(errorMessage(err), 'error')
      values.reload()
    })
  return (
    <section className="task-fields">
      <h3>
        <Icon name="list" size={15} /> Fields
      </h3>
      <dl className="detail-grid">
        {fields.data.map((f) => {
          const v = mine.get(f.id) ?? ''
          const id = `tf-${f.id}`
          return (
            <FieldRow key={`${f.id}:${v}`} field={f} value={v} id={id} disabled={!canEdit} onSave={(nv) => nv !== v && save(f, nv)} />
          )
        })}
      </dl>
    </section>
  )
}

function FieldRow({ field: f, value, id, disabled, onSave }: { field: CustomField; value: string; id: string; disabled: boolean; onSave: (v: string | null) => void }) {
  const [draft, setDraft] = useState(value)
  return (
    <>
      <dt>
        <label htmlFor={id}>{f.name}</label>
      </dt>
      <dd>
        {f.kind === 'checkbox' ? (
          <input id={id} type="checkbox" checked={value === 'true'} disabled={disabled} onChange={(e) => onSave(e.target.checked ? 'true' : 'false')} />
        ) : f.kind === 'select' ? (
          <select id={id} className="pill-select" value={value} disabled={disabled} onChange={(e) => onSave(e.target.value || null)}>
            <option value="">—</option>
            {f.options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        ) : f.kind === 'date' ? (
          <input id={id} className="input input-sm" type="date" value={value} disabled={disabled} onChange={(e) => onSave(e.target.value || null)} />
        ) : (
          <input
            id={id}
            className="input input-sm"
            type={f.kind === 'number' ? 'number' : 'text'}
            step="any"
            value={draft}
            disabled={disabled}
            placeholder="—"
            maxLength={2000}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => onSave(draft.trim() || null)}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        )}
      </dd>
    </>
  )
}
