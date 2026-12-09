// Time tracking UI: the timer in the top bar, the "Log time" form, and the Time section of a task.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../lib/api'
import { extras, formatHours, localDate, parseDuration, type RunningTimer } from '../lib/extras'
import { useTimeChanges } from '../lib/useTimeChanges'
import type { Task } from '../lib/types'
import { useApi } from '../lib/useApi'
import { useApp, useCurrentUser } from '../store/useApp'
import Avatar from './Avatar'
import Icon from './Icon'
import '../styles/extras.css'

function elapsed(since: string, now: number): string {
  const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}

/** Top bar: start / stop a timer. Shows the running time. */
export function TimerButton() {
  const user = useCurrentUser()
  const { showToast } = useApp()
  const t = useApi(() => extras.timer(), [user.id], true, { cache: 'timer' })
  useTimeChanges(t.reload)
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [taskId, setTaskId] = useState('')
  const [note, setNote] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const running = t.data ?? null
  const myTasks = useApi(() => api.myTasks('all'), [], open && !running, { cache: 'my-tasks:all', persist: true })

  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [running])
  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (t.data === undefined && !t.loading) return null // migration 017 not run: no timer yet

  const run = async (fn: () => Promise<unknown>, ok?: (r: unknown) => string) => {
    setBusy(true)
    try {
      const r = await fn()
      if (ok) showToast(ok(r))
      setOpen(false)
      t.reload()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  const openTasks = (myTasks.data ?? []).filter((x) => x.status !== 'done')

  return (
    <div className="notif timer" ref={ref}>
      <button
        type="button"
        className={`icon-btn timer-btn ${running ? 'is-running' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-label={running ? `Timer running ${elapsed(running.started_at, now)}` : 'Start a timer'}
        title={running ? 'Timer running' : 'Track time'}
        aria-expanded={open}
      >
        <Icon name="clock" />
        {running && <span className="timer-time">{elapsed(running.started_at, now)}</span>}
      </button>
      {open && (
        <div className="dropdown timer-menu">
          {running ? (
            <RunningView timer={running} now={now} busy={busy} onStop={(save) => void run(() => extras.stopTimer(save), save ? (m) => `Logged ${formatHours(m as number)}` : () => 'Timer discarded')} />
          ) : (
            <form
              className="timer-form"
              onSubmit={(e) => {
                e.preventDefault()
                const task = openTasks.find((x) => x.id === taskId)
                void run(() => extras.startTimer({ task_id: task?.id ?? null, project_id: task?.project_id ?? null, note }), () => 'Timer started')
              }}
            >
              <strong>Start a timer</strong>
              <select className="input" value={taskId} onChange={(e) => setTaskId(e.target.value)} aria-label="Task">
                <option value="">No task (general work)</option>
                {openTasks.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title}
                    {x.project ? ` · ${x.project.name}` : ''}
                  </option>
                ))}
              </select>
              <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What are you working on? (optional)" maxLength={1000} aria-label="Note" />
              <button type="submit" className="btn btn-primary" disabled={busy}>
                <Icon name="play" size={15} /> Start
              </button>
              <small className="muted">Stopping it logs the time on your timesheet.</small>
            </form>
          )}
        </div>
      )}
    </div>
  )
}

function RunningView({ timer, now, busy, onStop }: { timer: RunningTimer; now: number; busy: boolean; onStop: (save: boolean) => void }) {
  return (
    <div className="timer-form">
      <span className="muted small">Running</span>
      <span className="timer-big">{elapsed(timer.started_at, now)}</span>
      <span className="truncate">{timer.task?.title ?? 'General work'}</span>
      {timer.note && <span className="muted small">{timer.note}</span>}
      <button type="button" className="btn btn-primary" onClick={() => onStop(true)} disabled={busy}>
        <Icon name="pause" size={15} /> Stop &amp; log time
      </button>
      <button type="button" className="link-btn small" onClick={() => window.confirm('Throw this timer away without logging it?') && onStop(false)} disabled={busy}>
        Discard
      </button>
    </div>
  )
}

/** The "Log time" form. Pass a task to log on it, or let the person pick one. */
export function LogTimeModal({ task, date, presetTaskId, onClose, onSaved }: { task?: Task | null; date?: string; presetTaskId?: string; onClose: () => void; onSaved?: () => void }) {
  const { showToast } = useApp()
  const myTasks = useApi(() => api.myTasks('all'), [], !task, { cache: 'my-tasks:all', persist: true })
  const projects = useApi(() => api.projects(), [], !task, { cache: 'projects', persist: true })
  const [taskId, setTaskId] = useState(task?.id ?? presetTaskId ?? '')
  const [projectId, setProjectId] = useState('')
  const [today] = useState(() => localDate(new Date()))
  const [day, setDay] = useState(date ?? today)
  const [duration, setDuration] = useState('')
  const [note, setNote] = useState('')
  const [billable, setBillable] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const minutes = parseDuration(duration)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, saving])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!minutes) {
      setError('Write the time like 1h 30m, 1.5 or 45m.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await extras.logTime({ work_date: day, minutes, note, billable, task_id: taskId || null, project_id: taskId ? null : projectId || null })
      showToast(`Logged ${formatHours(minutes)}`)
      onSaved?.()
      onClose()
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  return (
    <>
      <div className="modal-backdrop" onClick={() => !saving && onClose()} />
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="lt-title" onSubmit={submit}>
        <header className="modal-header">
          <div>
            <h2 id="lt-title">Log time</h2>
            {task && <p className="muted small truncate">On “{task.title}”</p>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" disabled={saving}>
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-body">
          {error && <p className="form-error">{error}</p>}
          {!task && (
            <div className="modal-row modal-row-even">
              <label className="field">
                <span>Task</span>
                <select id="lt-task" className="input" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                  <option value="">No task</option>
                  {(myTasks.data ?? [])
                    .filter((x) => x.status !== 'done')
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.title}
                        {x.project ? ` · ${x.project.name}` : ''}
                      </option>
                    ))}
                </select>
              </label>
              {!taskId && (
                <label className="field">
                  <span>Project (optional)</span>
                  <select id="lt-project" className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                    <option value="">No project</option>
                    {(projects.data ?? [])
                      .filter((p) => !p.archived)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            </div>
          )}
          <div className="modal-row modal-row-even">
            <label className="field">
              <span>How long</span>
              <input id="lt-duration" className="input" autoFocus value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="e.g. 1h 30m" required />
              <small className={duration && !minutes ? 'text-danger' : 'muted'}>{duration ? (minutes ? `= ${formatHours(minutes)}` : 'Try 1h 30m, 1.5 or 45m') : 'Hours and minutes'}</small>
            </label>
            <label className="field">
              <span>Date</span>
              <input id="lt-date" className="input" type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} required />
            </label>
          </div>
          <label className="field">
            <span>Note (optional)</span>
            <input id="lt-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you do?" maxLength={1000} />
          </label>
          <label className="check-inline">
            <input type="checkbox" checked={billable} onChange={(e) => setBillable(e.target.checked)} /> Billable (counts towards a money budget)
          </label>
        </div>
        <footer className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving || !duration}>
            {saving ? 'Saving…' : 'Log time'}
          </button>
        </footer>
      </form>
    </>
  )
}

/** Task panel: total time, who logged it, and buttons to log / start a timer. */
export function TaskTimeSection({ task }: { task: Task }) {
  const me = useCurrentUser()
  const { showToast } = useApp()
  const entries = useApi(() => extras.taskTime(task.id), [task.id])
  useTimeChanges(entries.reload)
  const [logging, setLogging] = useState(false)
  if (entries.data === null) return null // migration 017 not run
  const list = entries.data ?? []
  const total = list.reduce((n, e) => n + e.minutes, 0)
  const estimate = task.estimate_minutes

  return (
    <section className="task-time">
      <div className="task-time-head">
        <h3>
          <Icon name="clock" size={15} /> Time
        </h3>
        <span className="muted small">
          {formatHours(total)} logged{estimate ? ` of ${formatHours(estimate)} estimated` : ''}
        </span>
        <div className="task-time-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void extras.startTimer({ task_id: task.id, project_id: task.project_id }).then(() => showToast('Timer started'), (e) => showToast(errorMessage(e), 'error'))}
          >
            <Icon name="play" size={13} /> Start timer
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLogging(true)}>
            <Icon name="plus" size={13} /> Log time
          </button>
        </div>
      </div>
      {estimate ? (
        <div className={`progress task-time-bar ${total > estimate ? 'over' : ''}`}>
          <span style={{ width: `${Math.min(100, Math.round((total / estimate) * 100))}%` }} />
        </div>
      ) : null}
      {list.length > 0 && (
        <ul className="task-time-list">
          {list.slice(0, 6).map((e) => (
            <li key={e.id}>
              <Avatar user={e.user} size={20} />
              <span className="strong">{formatHours(e.minutes)}</span>
              <span className="muted small">{new Date(`${e.work_date}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
              <span className="truncate small">{e.note}</span>
              {e.user_id === me.id && (
                <button type="button" className="icon-btn" aria-label="Delete this time entry" onClick={() => void extras.deleteTime(e.id).then(entries.reload, (err) => showToast(errorMessage(err), 'error'))}>
                  <Icon name="x" size={13} />
                </button>
              )}
            </li>
          ))}
          {list.length > 6 && <li className="muted small">+ {list.length - 6} more on the Time page</li>}
        </ul>
      )}
      {logging && <LogTimeModal task={task} onClose={() => setLogging(false)} onSaved={entries.reload} />}
    </section>
  )
}
