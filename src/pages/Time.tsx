import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import MyWorkHeader from '../components/MyWorkHeader'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { LogTimeModal } from '../components/TimeTracking'
import { errorMessage } from '../lib/api'
import { extras, formatHours, localDate, NEEDS_017, type TimeEntry } from '../lib/extras'
import { NEEDS_020, org, type Timesheet } from '../lib/org'
import { usePermissions } from '../lib/permissions'
import { NoAccess } from './Clients'
import { useApi, type ApiState } from '../lib/useApi'
import { useTimeChanges } from '../lib/useTimeChanges'
import { useApp, useAuth, useCurrentUser } from '../store/useApp'
import '../styles/extras.css'

type Tab = 'mine' | 'team' | 'entries' | 'approvals'

function monday(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7))
  return x
}
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const dayLabel = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })

/** /time — My timesheet (week grid), Team (managers) and every entry. */
export default function Time({ personal = false }: { personal?: boolean }) {
  const { projectWorkspaces } = usePermissions()
  const manager = projectWorkspaces.length > 0 && !personal
  const [params] = useSearchParams()
  const urlTab = params.get('tab')
  const [tab, setTab] = useState<Tab>('mine')
  // /time?tab=team | entries (sidebar flyout links)
  useEffect(() => {
    if (urlTab === 'team' || urlTab === 'entries' || urlTab === 'mine' || urlTab === 'approvals') setTab(urlTab)
  }, [urlTab])
  const [start, setStart] = useState(() => monday(new Date()))
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(start, i)), [start])
  const from = localDate(days[0])
  const to = localDate(days[6])
  const [logging, setLogging] = useState<{ date?: string; taskId?: string } | null>(null)

  const entries = useApi(() => extras.timeEntries({ from, to, who: tab === 'team' ? 'all' : 'me' }), [from, to, tab])
  useTimeChanges(entries.reload)
  const sheets = useApi(() => org.myTimesheets(), [])
  // A week that's waiting for approval or approved can't be changed (withdraw it first).
  const weekSheet = (sheets.data ?? []).find((t) => t.week_start === from && (t.status === 'submitted' || t.status === 'approved'))
  const [thisMonday] = useState(() => localDate(monday(new Date())))
  const thisWeek = thisMonday === from

  return (
    <div className="page page-wide">
      {personal ? (
        <MyWorkHeader
          active="timesheet"
          right={
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setLogging({})}>
              <Icon name="plus" size={15} /> Log time
            </button>
          }
        />
      ) : (
        <PageHeader
          crumbs={[{ label: 'Time' }]}
          icon="clock"
          title="Time"
          active={tab}
          tabs={(['mine', ...(manager ? ['team'] : []), 'entries', ...(projectWorkspaces.length > 0 ? ['approvals'] : [])] as Tab[]).map((t) => ({ id: t, label: t === 'mine' ? 'My timesheet' : t === 'team' ? 'Company timesheet' : t === 'entries' ? 'All time' : 'Approvals', onClick: () => setTab(t) }))}
          right={
            <>
            <button type="button" className="btn btn-primary" onClick={() => setLogging({})}>
              <Icon name="plus" size={16} /> Log time
            </button>
          
            </>
          }
          sub={<p className="muted">Log what you worked on. Managers see their team's time and use it for budgets.</p>}
        />
      )}

      {tab === 'approvals' ? (
        projectWorkspaces.length > 0 ? <Approvals manager /> : <NoAccess what="timesheet approvals" />
      ) : (
      <>
      <div className="time-bar">
        {personal && (
        <div className="segmented" role="tablist" aria-label="Time views">
          {(['mine', ...(manager ? ['team'] : []), 'entries'] as Tab[]).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {t === 'mine' ? 'My timesheet' : t === 'team' ? 'Team' : 'Entries'}
            </button>
          ))}
        </div>
        )}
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
        <WeekGrid entries={entries.data} days={days} rowOf={(e) => ({ key: e.task_id ?? `p:${e.project_id ?? '-'}`, label: e.task?.title ?? (e.project ? `${e.project.name} (general)` : 'General work'), sub: e.task ? e.project?.name : undefined, color: e.project?.color, taskId: e.task_id ?? undefined })} onCell={weekSheet ? undefined : (date, taskId) => setLogging({ date, taskId })} empty="No time logged this week. Click “Log time”, or start the timer (⏱) at the top." />
      ) : tab === 'team' ? (
        <WeekGrid entries={entries.data} days={days} rowOf={(e) => ({ key: e.user_id, label: e.user?.name ?? 'Someone', person: e.user })} empty="Nobody on your projects logged time this week." />
      ) : (
        <EntryList entries={entries.data} locked={!!weekSheet} />
      )}
      {tab === 'mine' && entries.data && <SubmitWeek weekStart={from} minutes={entries.data.reduce((n, e) => n + e.minutes, 0)} mine={sheets} />}
      </>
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

/** locked: your own week is submitted or approved, so your entries can't be deleted. */
function EntryList({ entries, locked = false }: { entries: TimeEntry[]; locked?: boolean }) {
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
                  {e.user_id === me.id && !locked && (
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

/** "Submit week for approval" under My timesheet, with the week's current status. */
function SubmitWeek({ weekStart, minutes, mine }: { weekStart: string; minutes: number; mine: ApiState<Timesheet[] | null> }) {
  const { workspaces } = useAuth()
  const { showToast } = useApp()
  const [ws, setWs] = useState(workspaces[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  if (mine.data === null || !ws) return null
  const sheet = (mine.data ?? []).find((t) => t.week_start === weekStart && t.workspace_id === ws)
  const run = async (fn: () => Promise<void>, msg: string) => {
    setBusy(true)
    try {
      await fn()
      showToast(msg)
      mine.reload()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={`card submit-week status-${sheet?.status ?? 'none'}`}>
      <div className="submit-week-text">
        <strong>
          {!sheet ? 'Ready to send this week?' : sheet.status === 'submitted' ? 'Waiting for approval' : sheet.status === 'approved' ? 'Approved — this week is locked' : 'Changes requested'}
        </strong>
        <span className="muted small">
          {!sheet
            ? `${formatHours(minutes)} logged. Your manager can approve it, then the week is locked.`
            : sheet.status === 'rejected'
              ? sheet.decision_note || 'Fix your time and submit again.'
              : `${formatHours(sheet.minutes)} submitted${sheet.decided_by ? ` · by ${sheet.decided_by.name}` : ''}${sheet.decision_note ? ` · “${sheet.decision_note}”` : ''}`}
        </span>
      </div>
      {workspaces.length > 1 && (
        <select className="input input-sm" value={ws} onChange={(e) => setWs(e.target.value)} aria-label="Organization">
          {workspaces.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      )}
      {sheet?.status === 'submitted' ? (
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void run(() => org.withdrawTimesheet(sheet.id), 'Submission withdrawn')}>
          Withdraw
        </button>
      ) : sheet?.status !== 'approved' ? (
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || minutes === 0} onClick={() => void run(() => org.submitTimesheet(ws, weekStart), 'Week submitted for approval')}>
          <Icon name="send" size={14} /> {sheet ? 'Submit again' : 'Submit week'}
        </button>
      ) : null}
    </div>
  )
}

/** Time → Approvals: managers approve / reject weeks; everyone sees their own. */
function Approvals({ manager }: { manager: boolean }) {
  const { showToast } = useApp()
  const me = useCurrentUser()
  const [status, setStatus] = useState<'submitted' | 'approved' | 'rejected' | 'all'>(manager ? 'submitted' : 'all')
  const [scope, setScope] = useState<'team' | 'mine'>(manager ? 'team' : 'mine')
  const list = useApi(() => (scope === 'team' ? org.teamTimesheets(status) : org.myTimesheets()), [scope, status])
  const [busy, setBusy] = useState<string | null>(null)
  const decide = async (t: Timesheet, to: 'approved' | 'rejected' | 'submitted') => {
    const note = to === 'rejected' ? window.prompt('What needs to change? (sent to them)', '') : ''
    if (note === null) return
    setBusy(t.id)
    try {
      await org.decideTimesheet(t.id, to, note)
      showToast(to === 'approved' ? `Approved ${t.user?.name ?? ''}'s week` : to === 'rejected' ? 'Sent back for changes' : 'Week re-opened')
      list.reload()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setBusy(null)
    }
  }
  const rows = (list.data ?? []).filter((t) => scope === 'team' || status === 'all' || t.status === status)
  const week = (d: string) => {
    const a = new Date(`${d}T00:00:00`)
    const b = addDays(a, 6)
    return `${a.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${b.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
  }
  return (
    <>
      <div className="tw-toolbar">
        {manager && (
          <div className="seg-pill" role="group" aria-label="Whose timesheets">
            <button type="button" className={scope === 'team' ? 'on' : ''} onClick={() => setScope('team')}>
              Team
            </button>
            <button type="button" className={scope === 'mine' ? 'on' : ''} onClick={() => setScope('mine')}>
              Mine
            </button>
          </div>
        )}
        <label className="pill-select">
          <Icon name="filter" size={15} />
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Status">
            <option value="submitted">Waiting for approval</option>
            <option value="approved">Approved</option>
            <option value="rejected">Changes requested</option>
            <option value="all">All</option>
          </select>
        </label>
      </div>
      {list.data === null ? (
        <div className="card">
          <EmptyState icon="check" title="Approvals aren't set up yet" text={NEEDS_020} />
        </div>
      ) : list.error && !list.data ? (
        <div className="card">
          <ErrorState message={list.error} onRetry={list.reload} />
        </div>
      ) : !list.data ? (
        <div className="card">
          <LoadingState label="Loading timesheets…" />
        </div>
      ) : rows.length === 0 ? (
        <div className="card">
          <EmptyState icon="check" title={status === 'submitted' ? 'Nothing waiting for approval' : 'No timesheets here'} text={scope === 'mine' ? 'Submit a week from My timesheet.' : 'When people submit their week, it shows up here.'} />
        </div>
      ) : (
        <div className="card wt-card">
          <table className="wt-table approvals-table">
            <thead>
              <tr>
                <th>Person</th>
                <th>Week</th>
                <th>Hours</th>
                <th>Status</th>
                <th>Submitted</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td>
                    <span className="with-avatar">
                      <Avatar user={t.user} size={24} /> {t.user?.name ?? 'Someone'}
                    </span>
                  </td>
                  <td>{week(t.week_start)}</td>
                  <td className="strong">{formatHours(t.minutes)}</td>
                  <td>
                    <span className={`chip chip-sm approval-${t.status}`}>{t.status === 'submitted' ? 'Waiting' : t.status === 'approved' ? 'Approved' : 'Changes requested'}</span>
                    {t.decision_note && <div className="muted small">“{t.decision_note}”</div>}
                    {t.note && <div className="muted small">Note: {t.note}</div>}
                  </td>
                  <td className="muted small">{new Date(t.submitted_at).toLocaleDateString()}</td>
                  <td className="approvals-actions">
                    {scope === 'team' && t.user_id === me.id && <span className="muted small" title="Another manager or an admin decides on your week">Your week</span>}
                    {scope === 'team' && t.user_id !== me.id && t.status === 'submitted' && (
                      <>
                        <button type="button" className="btn btn-primary btn-sm" disabled={busy === t.id} onClick={() => void decide(t, 'approved')}>
                          Approve
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" disabled={busy === t.id} onClick={() => void decide(t, 'rejected')}>
                          Reject
                        </button>
                      </>
                    )}
                    {scope === 'team' && t.user_id !== me.id && t.status !== 'submitted' && (
                      <button type="button" className="btn btn-ghost btn-sm" disabled={busy === t.id} onClick={() => void decide(t, 'submitted')}>
                        Re-open
                      </button>
                    )}
                    {scope === 'mine' && t.status === 'submitted' && (
                      <button type="button" className="btn btn-ghost btn-sm" disabled={busy === t.id} onClick={() => void org.withdrawTimesheet(t.id).then(list.reload, (err) => showToast(errorMessage(err), 'error'))}>
                        Withdraw
                      </button>
                    )}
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
