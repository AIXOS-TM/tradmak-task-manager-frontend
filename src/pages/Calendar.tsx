import { useMemo, useState } from 'react'
import Icon from '../components/Icon'
import { ErrorState, LoadingState } from '../components/States'
import { api, errorMessage } from '../lib/api'
import { extras, formatHours, localDate } from '../lib/extras'
import { usePermissions } from '../lib/permissions'
import type { Task } from '../lib/types'
import { useApi } from '../lib/useApi'
import { useTimeChanges } from '../lib/useTimeChanges'
import { useApp } from '../store/useApp'
import '../styles/extras.css'

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const monday = (d: Date) => addDays(d, -((d.getDay() + 6) % 7))
const parse = (iso: string) => new Date(`${iso}T00:00:00`)

/** /calendar — my tasks by due date (month or week), time logged per day; drag a task to move it. */
export default function Calendar() {
  const { openTask, showToast, invalidate } = useApp()
  const { canEditTask } = usePermissions()
  const [mode, setMode] = useState<'month' | 'week'>('month')
  const [anchor, setAnchor] = useState(() => new Date())
  const [dragId, setDragId] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const tasks = useApi(() => api.myTasks('all'), [], true, { cache: 'my-tasks:all', persist: true })

  const days = useMemo(() => {
    if (mode === 'week') return Array.from({ length: 7 }, (_, i) => addDays(monday(anchor), i))
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
    const start = monday(first)
    const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0)
    const count = Math.ceil((last.getTime() - start.getTime()) / 86400000 / 7 + 0.01) * 7
    return Array.from({ length: Math.max(35, count) }, (_, i) => addDays(start, i))
  }, [mode, anchor])
  const from = localDate(days[0])
  const to = localDate(days[days.length - 1])
  const time = useApi(() => extras.timeEntries({ from, to }), [from, to])
  useTimeChanges(time.reload)

  const byDay = useMemo(() => {
    const m = new Map<string, Task[]>()
    for (const t of tasks.data ?? []) {
      if (!t.due_date) continue
      if (!m.has(t.due_date)) m.set(t.due_date, [])
      m.get(t.due_date)!.push(t)
    }
    return m
  }, [tasks.data])
  const minutesByDay = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of time.data ?? []) m.set(e.work_date, (m.get(e.work_date) ?? 0) + e.minutes)
    return m
  }, [time.data])
  const noDate = (tasks.data ?? []).filter((t) => !t.due_date && t.status !== 'done')
  const [today] = useState(() => localDate(new Date()))

  const move = async (t: Task, day: string) => {
    if (t.due_date === day) return
    const shift = t.due_date ? Math.round((parse(day).getTime() - parse(t.due_date).getTime()) / 86400000) : 0
    const start = t.start_date && t.due_date ? localDate(addDays(parse(t.start_date), shift)) : t.start_date
    // Show it on the new day straight away; saving takes a moment.
    tasks.setData((list) => list?.map((x) => (x.id === t.id ? { ...x, due_date: day, start_date: start } : x)))
    try {
      await api.updateTask(t.id, { due_date: day, ...(start !== t.start_date ? { start_date: start } : {}) })
      showToast(`“${t.title}” moved to ${parse(day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}`)
      invalidate()
    } catch (err) {
      showToast(errorMessage(err), 'error')
      tasks.reload()
    }
  }

  const title = mode === 'month' ? anchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : `${days[0].toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${days[6].toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
  const step = (n: number) => setAnchor(mode === 'month' ? new Date(anchor.getFullYear(), anchor.getMonth() + n, 1) : addDays(anchor, 7 * n))

  return (
    <div className="page page-wide">
      <div className="page-header">
        <div>
          <h1>My calendar</h1>
          <p className="muted">Your tasks on their due dates and the time you logged each day. Drag a task to another day to move it.</p>
        </div>
      </div>
      <div className="time-bar">
        <div className="week-nav">
          <button type="button" className="icon-btn" aria-label="Previous" onClick={() => step(-1)}>
            <Icon name="chevronLeft" />
          </button>
          <strong className="cal-title">{title}</strong>
          <button type="button" className="icon-btn" aria-label="Next" onClick={() => step(1)}>
            <Icon name="chevronRight" />
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAnchor(new Date())}>
            Today
          </button>
        </div>
        <div className="segmented" role="tablist" aria-label="Calendar view">
          {(['month', 'week'] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>
              {m === 'month' ? 'Month' : 'Week'}
            </button>
          ))}
        </div>
      </div>
      {tasks.error && !tasks.data ? (
        <div className="card">
          <ErrorState message={tasks.error} onRetry={tasks.reload} />
        </div>
      ) : !tasks.data ? (
        <div className="card">
          <LoadingState label="Loading your tasks…" />
        </div>
      ) : (
        <>
          <div className={`card calendar cal-${mode}`}>
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <div key={d} className="cal-dow">
                {d}
              </div>
            ))}
            {days.map((d) => {
              const key = localDate(d)
              const list = byDay.get(key) ?? []
              const mins = minutesByDay.get(key) ?? 0
              const outside = mode === 'month' && d.getMonth() !== anchor.getMonth()
              return (
                <div
                  key={key}
                  className={`cal-day ${outside ? 'outside' : ''} ${key === today ? 'is-today' : ''} ${over === key ? 'drop' : ''}`}
                  onDragOver={(e) => {
                    if (!dragId) return
                    e.preventDefault()
                    setOver(key)
                  }}
                  onDragLeave={() => setOver((o) => (o === key ? null : o))}
                  onDrop={(e) => {
                    e.preventDefault()
                    setOver(null)
                    const t = (tasks.data ?? []).find((x) => x.id === dragId)
                    setDragId(null)
                    if (t) void move(t, key)
                  }}
                >
                  <div className="cal-date">
                    <span>{d.getDate()}</span>
                    {mins > 0 && <span className="cal-mins" title="Time you logged">{formatHours(mins)}</span>}
                  </div>
                  <div className="cal-tasks">
                    {(mode === 'month' ? list.slice(0, 4) : list).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className={`cal-task ${t.status === 'done' ? 'is-done' : ''} ${t.status !== 'done' && key < today ? 'late' : ''}`}
                        style={{ borderLeftColor: t.project?.color ?? 'var(--text-3)' }}
                        draggable={canEditTask(t)}
                        onDragStart={() => setDragId(t.id)}
                        onDragEnd={() => setDragId(null)}
                        onClick={() => openTask(t.id)}
                        title={`${t.title}${t.project ? ` · ${t.project.name}` : ''}`}
                      >
                        <span className="truncate">{t.title}</span>
                      </button>
                    ))}
                    {mode === 'month' && list.length > 4 && <span className="muted small cal-more">+{list.length - 4} more</span>}
                  </div>
                </div>
              )
            })}
          </div>
          {noDate.length > 0 && (
            <details className="card gantt-unscheduled">
              <summary>
                {noDate.length} open task{noDate.length === 1 ? '' : 's'} without a due date
              </summary>
              <ul>
                {noDate.map((t) => (
                  <li key={t.id}>
                    <button type="button" className="link-btn" onClick={() => openTask(t.id)}>
                      {t.title}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  )
}
