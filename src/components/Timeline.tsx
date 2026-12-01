// Gantt-style timeline: one bar per task from its start to its due date, milestones as diamonds,
// a line for today. Drag a bar to move it, drag its right edge to change the due date.
import { useMemo, useRef, useState } from 'react'
import { api, errorMessage } from '../lib/api'
import { usePermissions } from '../lib/permissions'
import type { Milestone, Task } from '../lib/types'
import { useApp } from '../store/useApp'
import Avatar from './Avatar'
import Icon from './Icon'
import { EmptyState } from './States'

const DAY = 86400000
const parse = (iso: string) => new Date(`${iso}T00:00:00`)
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const diffDays = (a: Date, b: Date) => Math.round((a.getTime() - b.getTime()) / DAY)

type Drag = { id: string; mode: 'move' | 'end'; startX: number; dx: number; moved: boolean }

export default function Timeline({ tasks, milestones }: { tasks: Task[]; milestones: Milestone[] | null | undefined }) {
  const { openTask, showToast, invalidate } = useApp()
  const { canEditTask } = usePermissions()
  const [zoom, setZoom] = useState<'week' | 'month'>('week')
  const [showDone, setShowDone] = useState(false)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [pending, setPending] = useState<Map<string, { start: string; due: string }>>(new Map())
  const dayW = zoom === 'week' ? 34 : 12
  const scroller = useRef<HTMLDivElement>(null)

  const rows = useMemo(
    () =>
      tasks
        .filter((t) => (showDone || t.status !== 'done') && (t.start_date || t.due_date))
        .map((t) => {
          const p = pending.get(t.id)
          const start = p?.start ?? t.start_date ?? t.due_date!
          const due = p?.due ?? t.due_date ?? t.start_date!
          return { t, start: start <= due ? start : due, due: due >= start ? due : start }
        })
        .sort((a, b) => a.start.localeCompare(b.start) || a.due.localeCompare(b.due)),
    [tasks, showDone, pending],
  )
  const unscheduled = tasks.filter((t) => t.status !== 'done' && !t.start_date && !t.due_date)
  const ms = (milestones ?? []).filter((m) => m.due_date)

  const [today] = useState(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d
  })
  const dates = [...rows.flatMap((r) => [r.start, r.due]), ...ms.map((m) => m.due_date!)].map(parse)
  const min = dates.length ? new Date(Math.min(...dates.map(Number), today.getTime())) : today
  const max = dates.length ? new Date(Math.max(...dates.map(Number), today.getTime())) : today
  const from = addDays(min, -((min.getDay() + 6) % 7) - 7)
  const days = Math.max(42, diffDays(max, from) + 21)
  const x = (d: Date) => diffDays(d, from) * dayW

  const months: { label: string; left: number; width: number }[] = []
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i)
    if (i === 0 || d.getDate() === 1) months.push({ label: d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), left: i * dayW, width: 0 })
    months[months.length - 1].width += dayW
  }

  const onDown = (e: React.PointerEvent, t: Task, mode: Drag['mode']) => {
    if (!canEditTask(t)) return
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    setDrag({ id: t.id, mode, startX: e.clientX, dx: 0, moved: false })
  }
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return
    const dx = e.clientX - drag.startX
    setDrag({ ...drag, dx, moved: drag.moved || Math.abs(dx) > 4 })
  }
  const onUp = async (r: { t: Task; start: string; due: string }) => {
    if (!drag || drag.id !== r.t.id) return
    const d = drag
    setDrag(null)
    if (!d.moved) return openTask(r.t.id)
    const shift = Math.round(d.dx / dayW)
    if (!shift) return
    const start = d.mode === 'move' ? iso(addDays(parse(r.start), shift)) : r.start
    let due = iso(addDays(parse(r.due), shift))
    if (due < start) due = start
    setPending((p) => new Map(p).set(r.t.id, { start, due }))
    try {
      await api.updateTask(r.t.id, { start_date: start, due_date: due })
      showToast(`“${r.t.title}” now ${parse(start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${parse(due).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`)
      invalidate()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setPending((p) => {
        const n = new Map(p)
        n.delete(r.t.id)
        return n
      })
    }
  }

  const scrollToday = () => scroller.current?.scrollTo({ left: Math.max(0, x(today) - 200), behavior: 'smooth' })

  if (rows.length === 0 && ms.length === 0) {
    return (
      <div className="card">
        <EmptyState icon="calendar" title="Nothing on the timeline yet" text="Give tasks a start date and a due date (task panel) and they appear here as bars you can drag." />
      </div>
    )
  }

  return (
    <div className="gantt-wrap">
      <div className="time-bar">
        <div className="segmented" role="tablist" aria-label="Zoom">
          <button type="button" role="tab" aria-selected={zoom === 'week'} className={zoom === 'week' ? 'active' : ''} onClick={() => setZoom('week')}>
            Days
          </button>
          <button type="button" role="tab" aria-selected={zoom === 'month'} className={zoom === 'month' ? 'active' : ''} onClick={() => setZoom('month')}>
            Months
          </button>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={scrollToday}>
          Today
        </button>
        <label className="check-inline">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show done
        </label>
        <span className="muted small hide-sm">Drag a bar to move it · drag its right edge to change the due date</span>
      </div>
      <div className="card gantt">
        <div className="gantt-names">
          <div className="gantt-head-spacer" />
          {ms.length > 0 && <div className="gantt-name gantt-ms-label">Milestones</div>}
          {rows.map((r) => (
            <button key={r.t.id} type="button" className="gantt-name" onClick={() => openTask(r.t.id)} title={r.t.title}>
              {r.t.assignee ? <Avatar user={r.t.assignee} size={18} /> : <span className="gantt-noone" />}
              <span className={`truncate ${r.t.status === 'done' ? 'is-done' : ''}`}>{r.t.title}</span>
            </button>
          ))}
        </div>
        <div className="gantt-scroll" ref={scroller}>
          <div className="gantt-canvas" style={{ width: days * dayW }}>
            <div className="gantt-months">
              {months.map((m) => (
                <span key={m.left} style={{ left: m.left, width: m.width }}>
                  {m.label}
                </span>
              ))}
            </div>
            <div className="gantt-days">
              {Array.from({ length: days }, (_, i) => {
                const d = addDays(from, i)
                const weekend = d.getDay() === 0 || d.getDay() === 6
                return (
                  <span key={i} className={weekend ? 'weekend' : ''} style={{ left: i * dayW, width: dayW }}>
                    {zoom === 'week' || d.getDate() === 1 || d.getDay() === 1 ? d.getDate() : ''}
                  </span>
                )
              })}
            </div>
            <div className="gantt-grid" style={{ backgroundSize: `${dayW * 7}px 100%` }}>
              <div className="gantt-today" style={{ left: x(today) + dayW / 2 }} title="Today" />
              {ms.length > 0 && (
                <div className="gantt-row">
                  {ms.map((m) => (
                    <span key={m.id} className={`gantt-diamond ${m.completed_at ? 'done' : ''}`} style={{ left: x(parse(m.due_date!)) + dayW / 2 - 7 }} title={`${m.title} · ${m.due_date}`}>
                      <Icon name="flag" size={10} />
                      <span className="gantt-diamond-label">{m.title}</span>
                    </span>
                  ))}
                </div>
              )}
              {rows.map((r) => {
                const live = drag?.id === r.t.id ? Math.round(drag.dx / dayW) : 0
                const left = x(parse(r.start)) + (drag?.id === r.t.id && drag.mode === 'move' ? live * dayW : 0)
                const width = Math.max(dayW, (diffDays(parse(r.due), parse(r.start)) + 1 + (drag?.id === r.t.id && drag.mode === 'end' ? live : 0)) * dayW)
                const late = r.t.status !== 'done' && parse(r.due) < today
                const editable = canEditTask(r.t)
                return (
                  <div key={r.t.id} className="gantt-row">
                    <div
                      className={`gantt-bar status-${r.t.status} ${late ? 'late' : ''} ${editable ? 'editable' : ''} ${drag?.id === r.t.id ? 'dragging' : ''}`}
                      style={{ left, width, background: r.t.project?.color }}
                      onPointerDown={(e) => onDown(e, r.t, 'move')}
                      onPointerMove={onMove}
                      onPointerUp={() => void onUp(r)}
                      onClick={(e) => !editable && (e.stopPropagation(), openTask(r.t.id))}
                      title={`${r.t.title}\n${r.start} → ${r.due}`}
                      role="button"
                      aria-label={`${r.t.title}, ${r.start} to ${r.due}`}
                    >
                      <span className="truncate">{width > 60 ? r.t.title : ''}</span>
                      {editable && <span className="gantt-handle" onPointerDown={(e) => onDown(e, r.t, 'end')} aria-hidden="true" />}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
      {unscheduled.length > 0 && (
        <details className="card gantt-unscheduled">
          <summary>
            {unscheduled.length} task{unscheduled.length === 1 ? '' : 's'} without dates
          </summary>
          <ul>
            {unscheduled.map((t) => (
              <li key={t.id}>
                <button type="button" className="link-btn" onClick={() => openTask(t.id)}>
                  {t.title}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
