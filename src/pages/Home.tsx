import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Avatar from '../components/Avatar'
import { DueDate, StatusBadge } from '../components/Badges'
import Icon, { type IconName } from '../components/Icon'
import PageHeader from '../components/PageHeader'
import { LoadingState } from '../components/States'
import { api } from '../lib/api'
import { extras, formatHours, localDate } from '../lib/extras'
import { notifications } from '../lib/notifications'
import { usePermissions } from '../lib/permissions'
import { useApi } from '../lib/useApi'
import { useStars } from '../lib/useStars'
import { useTimeChanges } from '../lib/useTimeChanges'
import { loadHome, saveHome } from '../lib/userSettings'
import { workItems } from '../lib/workItems'
import { ActivityText } from './AdminActivity'
import { useApp, useCurrentUser } from '../store/useApp'
import { daysUntil, formatDue, formatLongDate, timeAgo, todayISO } from '../utils/format'
import '../styles/extras.css'

type WidgetId = 'tasks' | 'inbox' | 'milestones' | 'starred' | 'time' | 'activity' | 'review'
const WIDGETS: Record<WidgetId, { title: string; icon: IconName; manager?: boolean }> = {
  tasks: { title: 'My tasks', icon: 'tasks' },
  inbox: { title: 'Inbox', icon: 'bell' },
  milestones: { title: 'Upcoming milestones', icon: 'flag' },
  starred: { title: 'Starred projects', icon: 'star' },
  time: { title: 'My time this week', icon: 'clock' },
  activity: { title: 'My recent activity', icon: 'timeline' },
  review: { title: 'Meetings to review', icon: 'mic', manager: true },
}
const DEFAULT: WidgetId[] = ['tasks', 'inbox', 'milestones', 'starred', 'time', 'activity', 'review']

function readLayout(uid: string): { order: WidgetId[]; hidden: WidgetId[] } {
  try {
    const v = JSON.parse(localStorage.getItem(`tt-home:${uid}`) ?? 'null') as { order?: WidgetId[]; hidden?: WidgetId[] } | null
    const order = (v?.order ?? []).filter((w) => w in WIDGETS)
    return { order: [...order, ...DEFAULT.filter((w) => !order.includes(w))], hidden: (v?.hidden ?? []).filter((w) => w in WIDGETS) }
  } catch {
    return { order: DEFAULT, hidden: [] }
  }
}

// Several dashboards (tabs), each with its own widgets. Kept per user in this browser.
type Board = { id: string; name: string; order: WidgetId[]; hidden: WidgetId[] }
type Boards = { boards: Board[]; active: string }
const boardsKey = (uid: string) => `tt-home-boards:${uid}`
/** Clean up saved boards (unknown widgets dropped, new widgets added); null if unusable. */
function normalizeBoards(v: Boards | null | undefined): Boards | null {
  if (!v?.boards?.length) return null
  const boards = v.boards.map((b) => {
    const order = (b.order ?? []).filter((w) => w in WIDGETS)
    return { id: String(b.id), name: b.name || 'Dashboard', order: [...order, ...DEFAULT.filter((w) => !order.includes(w))], hidden: (b.hidden ?? []).filter((w) => w in WIDGETS) }
  })
  return { boards, active: boards.some((b) => b.id === v.active) ? v.active : boards[0].id }
}
function readBoards(uid: string): Boards {
  try {
    const v = normalizeBoards(JSON.parse(localStorage.getItem(boardsKey(uid)) ?? 'null') as Boards | null)
    if (v) return v
  } catch {
    // fall through to the old single layout
  }
  return { boards: [{ id: 'overview', name: 'Overview', ...readLayout(uid) }], active: 'overview' }
}

/** /home — a dashboard of widgets you can show, hide and reorder. */
export default function Home() {
  const user = useCurrentUser()
  const { projectWorkspaces } = usePermissions()
  const manager = projectWorkspaces.length > 0
  const { showToast } = useApp()
  const [state, setState] = useState(() => readBoards(user.id))
  const [editing, setEditing] = useState(false)
  const [boardMenu, setBoardMenu] = useState(false)
  const [widgetMenu, setWidgetMenu] = useState<WidgetId | null>(null)
  const menus = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!boardMenu && !widgetMenu) return
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.pop-anchor')) {
        setBoardMenu(false)
        setWidgetMenu(null)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [boardMenu, widgetMenu])
  // Dashboards are saved to the account (023) and copied in this browser so Home paints at once.
  const remote = useRef<number | undefined>(undefined)
  const writeLocal = (next: Boards) => {
    try {
      localStorage.setItem(boardsKey(user.id), JSON.stringify(next))
    } catch {
      // not remembered
    }
  }
  useEffect(() => {
    let live = true
    loadHome<Boards>().then(
      (saved) => {
        if (!live) return
        const v = normalizeBoards(saved)
        if (v) {
          setState(v)
          writeLocal(v)
        } else if (localStorage.getItem(boardsKey(user.id))) {
          // First time on the account: keep what this browser had.
          void saveHome(readBoards(user.id)).catch(() => undefined)
        }
      },
      () => undefined,
    )
    return () => {
      live = false
      window.clearTimeout(remote.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id])
  const save = (next: Boards) => {
    setState(next)
    writeLocal(next)
    window.clearTimeout(remote.current)
    remote.current = window.setTimeout(() => void saveHome(next).catch(() => showToast('Couldn’t save your dashboard to your account', 'error')), 600)
  }
  const board = state.boards.find((b) => b.id === state.active) ?? state.boards[0]
  const layout = { order: board.order, hidden: board.hidden }
  const setLayout = (l: { order: WidgetId[]; hidden: WidgetId[] }) => save({ ...state, boards: state.boards.map((b) => (b.id === board.id ? { ...b, ...l } : b)) })
  const addBoard = () => {
    const id = `d${Date.now().toString(36)}`
    save({ boards: [...state.boards, { id, name: `Dashboard ${state.boards.length + 1}`, order: DEFAULT, hidden: DEFAULT }], active: id })
    setEditing(true)
  }
  const [renaming, setRenaming] = useState<string | null>(null)
  const renameBoard = () => {
    setBoardMenu(false)
    setRenaming(board.name)
  }
  const saveName = (e: FormEvent) => {
    e.preventDefault()
    const name = (renaming ?? '').trim().slice(0, 60)
    if (name) save({ ...state, boards: state.boards.map((b) => (b.id === board.id ? { ...b, name } : b)) })
    setRenaming(null)
  }
  const duplicateBoard = () => {
    setBoardMenu(false)
    const id = `d${Date.now().toString(36)}`
    save({ boards: [...state.boards, { ...board, id, name: `${board.name} copy` }], active: id })
  }
  const deleteBoard = () => {
    setBoardMenu(false)
    if (state.boards.length < 2 || !window.confirm(`Delete the dashboard "${board.name}"?`)) return
    const boards = state.boards.filter((b) => b.id !== board.id)
    save({ boards, active: boards[0].id })
  }
  const available = layout.order.filter((w) => !WIDGETS[w].manager || manager)
  const shown = available.filter((w) => !layout.hidden.includes(w))
  const move = (w: WidgetId, dir: -1 | 1) => {
    const o = [...layout.order]
    const i = o.indexOf(w)
    // Swap with the nearest visible widget, so the move is always visible on the page.
    let j = i + dir
    while (j >= 0 && j < o.length && layout.hidden.includes(o[j]) && !editing) j += dir
    if (j < 0 || j >= o.length) return
    ;[o[i], o[j]] = [o[j], o[i]]
    setLayout({ ...layout, order: o })
  }
  const toggle = (w: WidgetId) => setLayout({ ...layout, hidden: layout.hidden.includes(w) ? layout.hidden.filter((x) => x !== w) : [...layout.hidden, w] })

  return (
    <div className="page page-wide">
      <PageHeader
        crumbs={null}
        eyebrow={formatLongDate(todayISO())}
        title={`Good ${greeting()}, ${user.name.split(' ')[0]}`}
        tabs={[
          ...state.boards.map((b) => ({ id: b.id, label: b.name, onClick: () => save({ ...state, active: b.id }) })),
          { id: '__add', label: <Icon name="plus" size={16} />, onClick: addBoard },
        ]}
        active={board.id}
        right={
          <>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing((e) => !e)} aria-pressed={editing}>
            <Icon name={editing ? 'check' : 'plus'} size={15} /> {editing ? 'Done' : 'Add widget'}
          </button>
          <div className="pop-anchor" ref={menus}>
            <button type="button" className="icon-btn" aria-label="Dashboard options" aria-expanded={boardMenu} onClick={() => setBoardMenu((m) => !m)}>
              <Icon name="more" size={18} />
            </button>
            {boardMenu && (
              <div className="dropdown pop-right" role="menu">
                <button type="button" role="menuitem" className="dropdown-item" onClick={renameBoard}>
                  <Icon name="edit" size={15} /> Rename dashboard
                </button>
                <button type="button" role="menuitem" className="dropdown-item" onClick={duplicateBoard}>
                  <Icon name="layers" size={15} /> Duplicate dashboard
                </button>
                <button type="button" role="menuitem" className="dropdown-item" onClick={() => { setBoardMenu(false); setLayout({ order: DEFAULT, hidden: [] }) }}>
                  <Icon name="sparkles" size={15} /> Reset widgets
                </button>
                <button type="button" role="menuitem" className="dropdown-item text-danger" disabled={state.boards.length < 2} onClick={deleteBoard}>
                  <Icon name="trash" size={15} /> Delete dashboard
                </button>
              </div>
            )}
          </div>
        
          </>
        }
      />

      {renaming !== null && (
        <form className="card home-rename" onSubmit={saveName}>
          <label className="field">
            <span>Dashboard name</span>
            <input className="input" autoFocus value={renaming} maxLength={60} onChange={(e) => setRenaming(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)} />
          </label>
          <button type="submit" className="btn btn-primary btn-sm" disabled={!renaming.trim()}>
            Save
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRenaming(null)}>
            Cancel
          </button>
        </form>
      )}

      {editing && (
        <div className="card home-editor">
          <p className="muted small">Widgets on “{board.name}”: tick to show, arrows to reorder.</p>
          <ul>
            {available.map((w, i) => (
              <li key={w}>
                <label className="check-inline">
                  <input type="checkbox" checked={!layout.hidden.includes(w)} onChange={() => toggle(w)} />
                  <Icon name={WIDGETS[w].icon} size={15} /> {WIDGETS[w].title}
                </label>
                <span className="milestone-actions">
                  <button type="button" className="icon-btn" aria-label={`Move ${WIDGETS[w].title} up`} disabled={i === 0} onClick={() => move(w, -1)}>
                    <Icon name="chevronUp" size={14} />
                  </button>
                  <button type="button" className="icon-btn" aria-label={`Move ${WIDGETS[w].title} down`} disabled={i === available.length - 1} onClick={() => move(w, 1)}>
                    <Icon name="chevronDown" size={14} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <button type="button" className="link-btn small" onClick={() => setLayout({ order: DEFAULT, hidden: [] })}>
            Reset to default
          </button>
        </div>
      )}

      <div className="home-grid">
        {shown.map((w) => (
          <section key={w} className={`card widget widget-${w}`} aria-labelledby={`w-${w}`}>
            <header className="ov-head">
              <h3 id={`w-${w}`}>
                <Icon name={WIDGETS[w].icon} size={15} /> {WIDGETS[w].title}
              </h3>
              <div className="pop-anchor widget-menu">
                <button type="button" className="icon-btn" aria-label={`${WIDGETS[w].title} options`} aria-expanded={widgetMenu === w} onClick={() => setWidgetMenu((m) => (m === w ? null : w))}>
                  <Icon name="more" size={16} />
                </button>
                {widgetMenu === w && (
                  <div className="dropdown pop-right" role="menu">
                    <button type="button" role="menuitem" className="dropdown-item" disabled={shown.indexOf(w) === 0} onClick={() => { setWidgetMenu(null); move(w, -1) }}>
                      <Icon name="chevronLeft" size={15} /> Move earlier
                    </button>
                    <button type="button" role="menuitem" className="dropdown-item" disabled={shown.indexOf(w) === shown.length - 1} onClick={() => { setWidgetMenu(null); move(w, 1) }}>
                      <Icon name="chevronRight" size={15} /> Move later
                    </button>
                    <button type="button" role="menuitem" className="dropdown-item" onClick={() => { setWidgetMenu(null); toggle(w) }}>
                      <Icon name="x" size={15} /> Remove widget
                    </button>
                  </div>
                )}
              </div>
            </header>
            {w === 'tasks' && <TasksWidget />}
            {w === 'inbox' && <InboxWidget />}
            {w === 'milestones' && <MilestonesWidget />}
            {w === 'starred' && <StarredWidget />}
            {w === 'time' && <TimeWidget />}
            {w === 'activity' && <ActivityWidget />}
            {w === 'review' && <ReviewWidget />}
          </section>
        ))}
        {shown.length === 0 && !editing && (
          <div className="card home-empty">
            <span className="notif-empty-art">
              <Icon name="board" size={34} />
            </span>
            <strong>This dashboard is empty</strong>
            <span className="muted small">Add widgets to see your work at a glance.</span>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing(true)}>
              <Icon name="plus" size={15} /> Add widget
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function TasksWidget() {
  const { openTask } = useApp()
  const tasks = useApi(() => api.myTasks('all'), [], true, { cache: 'my-tasks:all', persist: true })
  const [tab, setTab] = useState<'late' | 'today' | 'upcoming' | 'none'>('today')
  const open = (tasks.data ?? []).filter((t) => t.status !== 'done')
  const buckets = {
    late: open.filter((t) => t.due_date && daysUntil(t.due_date) < 0),
    today: open.filter((t) => t.due_date && daysUntil(t.due_date) === 0),
    upcoming: open.filter((t) => t.due_date && daysUntil(t.due_date) > 0),
    none: open.filter((t) => !t.due_date),
  }
  if (!tasks.data) return <LoadingState label="Loading…" />
  const list = buckets[tab]
  return (
    <>
      <div className="widget-tabs" role="tablist">
        {(['late', 'today', 'upcoming', 'none'] as const).map((b) => (
          <button key={b} type="button" role="tab" aria-selected={tab === b} className={tab === b ? 'active' : ''} onClick={() => setTab(b)}>
            {b === 'none' ? 'No date' : b[0].toUpperCase() + b.slice(1)} <span className={`seg-count ${b === 'late' && buckets.late.length ? 'danger' : ''}`}>{buckets[b].length}</span>
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="muted ov-empty">{tab === 'late' ? 'Nothing late' : 'Nothing here.'}</p>
      ) : (
        <ul className="ov-list">
          {list.slice(0, 7).map((t) => (
            <li key={t.id}>
              <button type="button" className="ov-row" onClick={() => openTask(t.id)}>
                <StatusBadge status={t.status} />
                <span className="truncate">{t.title}</span>
                {t.due_date && <DueDate date={t.due_date} />}
              </button>
            </li>
          ))}
        </ul>
      )}
      <Link to="/dashboard" className="link-btn small widget-foot">
        All my work →
      </Link>
    </>
  )
}

function InboxWidget() {
  const navigate = useNavigate()
  const { openTask } = useApp()
  const list = useApi(() => notifications.list({ limit: 30 }), [], true, { cache: 'notifications', persist: true })
  if (!list.data) return <LoadingState label="Loading…" />
  const unread = list.data.filter((n) => !n.read_at)
  return (
    <>
      {unread.length === 0 ? (
        <p className="muted ov-empty">You're all caught up.</p>
      ) : (
        <ul className="ov-list">
          {unread.slice(0, 6).map((n) => (
            <li key={n.id}>
              <button
                type="button"
                className="ov-row"
                onClick={() => {
                  void notifications.markRead([n.id])
                  const t = /^\/dashboard\?task=([0-9a-f-]{36})$/i.exec(n.link)
                  if (t) openTask(t[1])
                  else if (n.link) navigate(n.link)
                }}
              >
                <Avatar user={n.actor} size={22} />
                <span className="truncate">{n.title}</span>
                <span className="muted small">{timeAgo(n.created_at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Link to="/inbox" className="link-btn small widget-foot">
        Open inbox{unread.length ? ` (${unread.length} unread)` : ''} →
      </Link>
    </>
  )
}

function MilestonesWidget() {
  const ms = useApi(() => workItems.upcomingMilestones(6), [])
  if (ms.data === null) return <p className="muted ov-empty">Milestones need database update 016.</p>
  if (!ms.data) return <LoadingState label="Loading…" />
  if (ms.data.length === 0) return <p className="muted ov-empty">No open milestones in your projects.</p>
  return (
    <ul className="ov-list">
      {ms.data.map((m) => (
        <li key={m.id}>
          <Link to={`/projects/${m.project_id}?view=milestones`} className="ov-row">
            <span className="dot" style={{ background: m.project?.color }} />
            <span className="truncate">
              {m.title} <span className="muted small">· {m.project?.name}</span>
            </span>
            <span className={`small ${m.due_date && daysUntil(m.due_date) < 0 ? 'text-danger' : 'muted'}`}>{m.due_date ? formatDue(m.due_date) : 'No date'}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function StarredWidget() {
  const stars = useStars()
  const projects = useApi(() => api.projects(), [], true, { cache: 'projects', persist: true })
  if (!projects.data) return <LoadingState label="Loading…" />
  const list = (stars.data ?? []).map((id) => projects.data!.find((p) => p.id === id)).filter((p) => !!p)
  if (list.length === 0) return <p className="muted ov-empty">Star a project to keep it here and at the top of the sidebar.</p>
  return (
    <ul className="ov-list">
      {list.map((p) => {
        const pct = p.task_count ? Math.round((p.done_count / p.task_count) * 100) : 0
        return (
          <li key={p.id}>
            <Link to={`/projects/${p.id}`} className="ov-row">
              <span className="dot" style={{ background: p.color }} />
              <span className="truncate">{p.name}</span>
              <span className="ov-bar">
                <span style={{ width: `${pct}%`, background: p.color }} />
              </span>
              <span className="small">{pct}%</span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

function TimeWidget() {
  const [start] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
    return d
  })
  const days = Array.from({ length: 7 }, (_, i) => localDate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)))
  const time = useApi(() => extras.timeEntries({ from: days[0], to: days[6] }), [days[0]])
  useTimeChanges(time.reload)
  if (time.data === null) return <p className="muted ov-empty">Time tracking needs database update 017.</p>
  if (!time.data) return <LoadingState label="Loading…" />
  const per = days.map((d) => time.data!.filter((e) => e.work_date === d).reduce((n, e) => n + e.minutes, 0))
  const total = per.reduce((a, b) => a + b, 0)
  const max = Math.max(60, ...per)
  return (
    <>
      <p className="widget-big">{formatHours(total)}</p>
      <div className="mini-bars" aria-label="Hours per day">
        {per.map((m, i) => (
          <span key={days[i]} title={`${new Date(`${days[i]}T00:00`).toLocaleDateString(undefined, { weekday: 'long' })}: ${formatHours(m)}`}>
            <i style={{ height: `${(m / max) * 100}%` }} />
            <small>{'MTWTFSS'[i]}</small>
          </span>
        ))}
      </div>
      <Link to="/time" className="link-btn small widget-foot">
        Open timesheet →
      </Link>
    </>
  )
}

function ActivityWidget() {
  const user = useCurrentUser()
  const act = useApi(() => api.activity(null, { actorId: user.id, limit: 8 }), [user.id])
  if (act.error && !act.data) return <p className="muted ov-empty">Your activity needs database update 017.</p>
  if (!act.data) return <LoadingState label="Loading…" />
  if (act.data.entries.length === 0) return <p className="muted ov-empty">Nothing yet.</p>
  return (
    <ul className="ov-activity">
      {act.data.entries.map((e) => (
        <li key={e.id}>
          <span className="ov-activity-text">
            <ActivityText entry={e} />
            <span className="muted small"> · {timeAgo(e.created_at)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

function ReviewWidget() {
  const review = useApi(() => api.reviewItems(), [], true, { cache: 'review', persist: true })
  if (!review.data) return <LoadingState label="Loading…" />
  if (review.data.length === 0) return <p className="muted ov-empty">No meeting items waiting for an owner.</p>
  return (
    <ul className="ov-list">
      {review.data.slice(0, 6).map((r) => (
        <li key={r.id}>
          <Link to={`/meetings/${r.meeting_id}`} className="ov-row">
            <Icon name="sparkles" size={14} />
            <span className="truncate">{r.suggested_title}</span>
            <span className="muted small truncate">{r.meeting.title}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'
}
