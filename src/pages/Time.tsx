import { useMemo, useState } from 'react'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { LogTimeModal } from '../components/TimeTracking'
import { errorMessage } from '../lib/api'
import { extras, formatHours, localDate, NEEDS_017, type TimeEntry } from '../lib/extras'
import { usePermissions } from '../lib/permissions'
import { useApi } from '../lib/useApi'
import { useTimeChanges } from '../lib/useTimeChanges'
import { useApp, useCurrentUser } from '../store/useApp'
import '../styles/extras.css'

type Tab = 'mine' | 'team' | 'entries'

function monday(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7))
  return x
}
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const dayLabel = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })

/** /time — My timesheet (week grid), Team (managers) and every entry. */
export default function Time() {
  const { projectWorkspaces } = usePermissions()
  const manager = projectWorkspaces.length > 0
  const [tab, setTab] = useState<Tab>('mine')
  const [start, setStart] = useState(() => monday(new Date()))
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(start, i)), [start])
  const from = localDate(days[0])
  const to = localDate(days[6])
  const [logging, setLogging] = useState<{ date?: string; taskId?: string } | null>(null)

  const entries = useApi(() => extras.timeEntries({ from, to, who: tab === 'team' ? 'all' : 'me' }), [from, to, tab])
  useTimeChanges(entries.reload)
  const [thisMonday] = useState(() => localDate(monday(new Date())))
  const thisWeek = thisMonday === from

  return (
    <div className="page page-wide">
      <div className="page-header">
        <div>
          <h1>Time</h1>
          <p className="muted">Log what you worked on. Managers see their team's time and use it for budgets.</p>
        </div>
        <div className="page-header-actions">
          <button type="button" className="btn btn-primary" onClick={() => setLogging({})}>
            <Icon name="plus" size={16} /> Log time
          </button>
        </div>
      </div>

      <div className="time-bar">
        <div className="segmented" role="tablist" aria-label="Time views">
          {(['mine', ...(manager ? ['team'] : []), 'entries'] as Tab[]).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {t === 'mine' ? 'My timesheet' : t === 'team' ? 'Team' : 'Entries'}
            </button>
          ))}
        </div>
        <div className="week-nav">
          <button type="button" className="icon-btn" aria-label="Previous week" onClick={() => setStart(addDays(start, -7))}>
            <Icon name="chevronLeft" />
          </button>
          <strong>
            {days[0].toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – {days[6].toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
          </strong>
          <button type="button" className="icon-btn" aria-label="Next week" onClick={() => setStart(addDays(start, 7))}>
            <Icon name="chevronRight" />
          </button>
          {!thisWeek && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStart(monday(new Date()))}>
              This week
            </button>
          )}
        </div>
      </div>

      {entries.data === null ? (
        <div className="card">
          <EmptyState icon="clock" title="Time tracking isn't set up yet" text={NEEDS_017} />
        </div>
      ) : entries.error && !entries.data ? (
        <div className="card">
          <ErrorState message={entries.error} onRetry={entries.reload} />
        </div>
      ) : !entries.data ? (
        <div className="card">
          <LoadingState label="Loading time…" />
        </div>
      ) : tab === 'mine' ? (
        <WeekGrid entries={entries.data} days={days} rowOf={(e) => ({ key: e.task_id ?? `p:${e.project_id ?? '-'}`, label: e.task?.title ?? (e.project ? `${e.project.name} (general)` : 'General work'), sub: e.task ? e.project?.name : undefined, color: e.project?.color, taskId: e.task_id ?? undefined })} onCell={(date, taskId) => setLogging({ date, taskId })} empty="No time logged this week. Click “Log time”, or start the timer (⏱) at the top." />
      ) : tab === 'team' ? (
        <WeekGrid entries={entries.data} days={days} rowOf={(e) => ({ key: e.user_id, label: e.user?.name ?? 'Someone', person: e.user })} empty="Nobody on your projects logged time this week." />
      ) : (
        <EntryList entries={entries.data} />
      )}

      {logging && <LogTimeModal date={logging.date} presetTaskId={logging.taskId} onClose={() => setLogging(null)} onSaved={entries.reload} />}
    </div>
  )
}

interface Row {
  key: string
  label: string
  sub?: string
  color?: string
  taskId?: string
  person?: { id: string; name: string; avatar_color: string } | null
}

function WeekGrid({ entries, days, rowOf, onCell, empty }: { entries: TimeEntry[]; days: Date[]; rowOf: (e: TimeEntry) => Row; onCell?: (date: string, taskId?: string) => void; empty: string }) {
  const keys = days.map(localDate)
  const rows = new Map<string, Row & { byDay: Map<string, number>; total: number }>()
  for (const e of entries) {
    const r = rowOf(e)
    if (!rows.has(r.key)) rows.set(r.key, { ...r, byDay: new Map(), total: 0 })
    const row = rows.get(r.key)!
    row.byDay.set(e.work_date, (row.byDay.get(e.work_date) ?? 0) + e.minutes)
    row.total += e.minutes
  }
  const list = [...rows.values()].sort((a, b) => b.total - a.total)
  const dayTotal = (k: string) => entries.filter((e) => e.work_date === k).reduce((n, e) => n + e.minutes, 0)
  const total = entries.reduce((n, e) => n + e.minutes, 0)
  const [today] = useState(() => localDate(new Date()))

  if (list.length === 0) return <div className="card"><EmptyState icon="clock" title="Nothing here yet" text={empty} /></div>
  return (
    <div className="card wt-card">
      <table className="wt-table timesheet">
        <thead>
          <tr>
            <th className="ts-label">&nbsp;</th>
            {days.map((d, i) => (
              <th key={keys[i]} className={`ts-day ${keys[i] === today ? 'is-today' : ''}`}>
                {dayLabel(d)}
              </th>
            ))}
            <th className="ts-day">Total</th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.key}>
              <td className="ts-label">
                <span className="ts-name">
                  {r.person ? <Avatar user={r.person} size={22} /> : <span className="dot" style={{ background: r.color ?? 'var(--text-3)' }} />}
                  <span className="truncate">{r.label}</span>
                </span>
                {r.sub && <span className="muted small truncate">{r.sub}</span>}
              </td>
              {keys.map((k) => {
                const m = r.byDay.get(k) ?? 0
                return (
                  <td key={k} className={`ts-cell ${k === today ? 'is-today' : ''}`}>
                    {onCell ? (
                      <button type="button" className={`ts-btn ${m ? '' : 'empty'}`} onClick={() => onCell(k, r.taskId)} title="Log time on this day">
                        {m ? formatHours(m) : '+'}
                      </button>
                    ) : m ? (
                      formatHours(m)
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                )
              })}
              <td className="ts-cell strong">{formatHours(r.total)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td className="ts-label strong">Total</td>
            {keys.map((k) => (
              <td key={k} className="ts-cell strong">
                {dayTotal(k) ? formatHours(dayTotal(k)) : <span className="muted">–</span>}
              </td>
            ))}
            <td className="ts-cell strong">{formatHours(total)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

function EntryList({ entries }: { entries: TimeEntry[] }) {
  const me = useCurrentUser()
  const { showToast } = useApp()
  const [busy, setBusy] = useState<string | null>(null)
  const exportCsv = () => {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`
    const lines = ['Date,Person,Project,Task,Hours,Billable,Note', ...entries.map((e) => [e.work_date, esc(e.user?.name ?? ''), esc(e.project?.name ?? ''), esc(e.task?.title ?? ''), (e.minutes / 60).toFixed(2), e.billable ? 'yes' : 'no', esc(e.note)].join(','))]
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `time-${entries.at(-1)?.work_date ?? 'export'}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }
  if (entries.length === 0) return <div className="card"><EmptyState icon="clock" title="No entries this week" /></div>
  return (
    <>
      <div className="table-summary muted small">
        {entries.length} entries · {formatHours(entries.reduce((n, e) => n + e.minutes, 0))}
        <button type="button" className="btn btn-ghost btn-sm table-cols" onClick={exportCsv}>
          <Icon name="download" size={14} /> Export CSV
        </button>
      </div>
      <div className="card wt-card">
        <table className="wt-table">
          <thead>
            <tr>
              <th className="th-plain">Date</th>
              <th className="th-plain">Person</th>
              <th className="th-plain">Task / project</th>
              <th className="th-plain">Time</th>
              <th className="th-plain">Note</th>
              <th className="th-plain" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td>{new Date(`${e.work_date}T00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</td>
                <td>
                  <span className="with-avatar">
                    <Avatar user={e.user} size={20} /> {e.user?.name}
                  </span>
                </td>
                <td>
                  <span className="cell-project">
                    {e.project && <span className="dot" style={{ background: e.project.color }} />}
                    <span className="truncate">{e.task?.title ?? e.project?.name ?? 'General work'}</span>
                  </span>
                </td>
                <td className="strong">
                  {formatHours(e.minutes)}
                  {!e.billable && <span className="muted small"> · not billable</span>}
                </td>
                <td className="ts-note">{e.note || <span className="muted">—</span>}</td>
                <td>
                  {e.user_id === me.id && (
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Delete this entry"
                      disabled={busy === e.id}
                      onClick={() => {
                        if (!window.confirm('Delete this time entry?')) return
                        setBusy(e.id)
                        void extras.deleteTime(e.id).then(
                          () => showToast('Time entry deleted'),
                          (err) => {
                            showToast(errorMessage(err), 'error')
                            setBusy(null)
                          },
                        )
                      }}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
