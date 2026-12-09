import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import { DueDate, StatusBadge } from '../components/Badges'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { api, errorMessage } from '../lib/api'
import { extras } from '../lib/extras'
import { notifications, NOTIFICATIONS_CHANGED, type AppNotification } from '../lib/notifications'
import { useApi } from '../lib/useApi'
import { useApp } from '../store/useApp'
import { timeAgo } from '../utils/format'
import '../styles/extras.css'

type Tab = 'unread' | 'all' | 'archived'
// Same groups as Settings → Notifications.
type Kind = 'all' | 'tasks' | 'comments' | 'chat' | 'projects' | 'meetings' | 'time' | 'other'
const KIND_LABEL: Record<Exclude<Kind, 'all'>, string> = { tasks: 'Tasks', comments: 'Comments & mentions', chat: 'Chat', projects: 'Projects & messages', meetings: 'Meetings', time: 'Time', other: 'Reminders & other' }
const kindOf = (k: AppNotification['kind']): Kind => {
  const s = k as string
  if (['task_assigned', 'task_completed', 'follow_update', 'automation', 'project_update'].includes(s)) return 'tasks'
  if (s === 'task_comment' || s === 'comment_mention') return 'comments'
  if (['chat_mention', 'direct_message', 'channel_added'].includes(s)) return 'chat'
  if (['project_added', 'message_posted', 'event_invite', 'form_submission'].includes(s)) return 'projects'
  if (s === 'meeting_ready') return 'meetings'
  if (s === 'time_reminder' || s === 'timesheet') return 'time'
  return 'other'
}
const changed = () => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))

/** /inbox — every notification: read, mark unread, archive. */
export default function Inbox() {
  const [tab, setTab] = useState<Tab>('unread')
  const navigate = useNavigate()
  const { openTask, showToast } = useApp()
  const list = useApi(() => notifications.list({ archived: tab === 'archived', limit: 200 }), [tab])
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<Kind>('all')
  const [projectId, setProjectId] = useState('all')
  const [from, setFrom] = useState('all')
  const projects = useApi(() => api.projects(), [], true, { cache: 'projects', persist: true })
  const [selected, setSelected] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent) => menuRef.current && !menuRef.current.contains(e.target as Node) && setMenu(false)
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [menu])
  const needle = q.trim().toLowerCase()
  const shown = (list.data ?? []).filter(
    (n) =>
      // In Unread, the item you just opened stays in the list until you move on.
      (tab !== 'unread' || !n.read_at || n.id === selected) &&
      (kind === 'all' || kindOf(n.kind) === kind) &&
      (projectId === 'all' || n.project_id === projectId) &&
      (from === 'all' || n.actor?.id === from) &&
      (!needle || `${n.title} ${n.body} ${n.actor?.name ?? ''}`.toLowerCase().includes(needle)),
  )
  const current = shown.find((n) => n.id === selected) ?? null
  // Filter choices come from what's actually in the list.
  const projectOptions = (() => {
    // Projects that appear in the inbox first, then the rest of your active projects.
    const ids = new Set((list.data ?? []).map((n) => n.project_id).filter(Boolean) as string[])
    const all = (projects.data ?? []).filter((p) => !p.archived || ids.has(p.id))
    return all.sort((a, b) => Number(ids.has(b.id)) - Number(ids.has(a.id)) || a.name.localeCompare(b.name))
  })()
  const people = (() => {
    const seen = new Map<string, { id: string; name: string }>()
    for (const n of list.data ?? []) if (n.actor) seen.set(n.actor.id, { id: n.actor.id, name: n.actor.name })
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
  })()
  const unreadCount = (list.data ?? []).filter((n) => !n.read_at).length

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true)
    try {
      await fn()
      if (ok) showToast(ok)
      changed()
      list.reload()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  const open = (n: AppNotification) => {
    if (!n.read_at) void notifications.markRead([n.id]).then(changed)
    const task = /^\/dashboard\?task=([0-9a-f-]{36})$/i.exec(n.link)
    if (task) openTask(task[1])
    else if (n.link) navigate(n.link)
  }

  return (
    <div className="page">
      <PageHeader
        crumbs={[{ label: 'Inbox' }]}
        icon="bell"
        title="Inbox"
        active={tab}
        tabs={(['unread', 'all', 'archived'] as Tab[]).map((t) => ({ id: t, label: t === 'unread' ? 'Unread' : t === 'all' ? 'All' : 'Archived', count: t === 'unread' ? unreadCount : undefined, onClick: () => setTab(t) }))}
      />
      <div className="inbox-toolbar">
        <label className="pill-search">
          <Icon name="search" size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search inbox" aria-label="Search inbox" />
        </label>
        <label className="pill-select">
          <Icon name="filter" size={15} />
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind)} aria-label="Filter by type">
            <option value="all">All types</option>
            {(Object.keys(KIND_LABEL) as Exclude<Kind, 'all'>[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        {(
          <label className="pill-select">
            <Icon name="folder" size={15} />
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Filter by project">
              <option value="all">All projects</option>
              {projectOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {(
          <label className="pill-select">
            <Icon name="user" size={15} />
            <select value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Filter by person">
              <option value="all">From anyone</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="pop-anchor" ref={menuRef}>
          <button type="button" className="icon-btn" aria-label="Inbox options" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            <Icon name="more" size={18} />
          </button>
          {menu && (
            <div className="dropdown pop-right" role="menu">
              <button type="button" role="menuitem" className="dropdown-item" disabled={busy || unreadCount === 0 || tab === 'archived'} onClick={() => { setMenu(false); void run(async () => { await notifications.markAllRead(); const now = new Date().toISOString(); list.setData((d) => d?.map((x) => (x.read_at ? x : { ...x, read_at: now }))) }, 'All marked as read') }}>
                <Icon name="check" size={15} /> Mark all as read
              </button>
              <button type="button" role="menuitem" className="dropdown-item" disabled={busy || tab === 'archived' || !(list.data ?? []).some((n) => n.read_at)} onClick={() => { setMenu(false); void run(() => extras.archiveNotifications((list.data ?? []).filter((n) => n.read_at).map((n) => n.id), true), 'Read items archived') }}>
                <Icon name="download" size={15} /> Archive read items
              </button>
              <button type="button" role="menuitem" className="dropdown-item" disabled={busy || tab === 'archived' || shown.length === 0} onClick={() => { setMenu(false); void run(() => extras.archiveNotifications(shown.map((n) => n.id), true), 'Archived') }}>
                <Icon name="download" size={15} /> Archive all shown
              </button>
            </div>
          )}
        </div>
      </div>

      {list.error && !list.data ? (
        <div className="card">
          <ErrorState message={list.error} onRetry={list.reload} />
        </div>
      ) : !list.data ? (
        <div className="card">
          <LoadingState label="Loading your inbox…" />
        </div>
      ) : (
        <div className="inbox-split">
          {shown.length === 0 ? (
            <div className="card inbox-list">
              <EmptyState icon="bell" title={needle || kind !== 'all' ? 'Nothing matches' : tab === 'unread' ? 'All quiet for now' : tab === 'archived' ? 'Nothing archived' : 'Nothing here yet'} text={tab === 'unread' && !needle ? 'New notifications will show up here.' : undefined} />
            </div>
          ) : (
            <ul className="card inbox-list">
              {shown.map((n) => (
                <li key={n.id} className={`inbox-item ${n.read_at ? '' : 'unread'} ${current?.id === n.id ? 'selected' : ''}`}>
                  <button
                    type="button"
                    className="inbox-open"
                    onClick={() => {
                      // Phones have no preview pane: open the item straight away.
                      if (window.innerWidth <= 960) return open(n)
                      setSelected(n.id)
                      if (!n.read_at) {
                        list.setData((d) => d?.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)))
                        void notifications.markRead([n.id]).then(changed)
                      }
                    }}
                    onDoubleClick={() => open(n)}
                  >
                    {n.actor ? <Avatar user={n.actor} size={32} /> : <span className="notif-kind"><Icon name="bell" size={15} /></span>}
                    <span className="inbox-text">
                      <span className="inbox-title">{n.title}</span>
                      {n.body && <span className="muted small truncate">{n.body}</span>}
                    </span>
                    <span className="muted small inbox-time">{timeAgo(n.created_at)}</span>
                  </button>
                  <div className="inbox-actions">
                    {tab !== 'archived' && (
                      <button type="button" className="icon-btn" disabled={busy} title={n.read_at ? 'Mark as unread' : 'Mark as read'} aria-label={n.read_at ? `Mark "${n.title}" as unread` : `Mark "${n.title}" as read`} onClick={() => void run(() => (n.read_at ? extras.markUnread([n.id]) : notifications.markRead([n.id])))}>
                        <Icon name={n.read_at ? 'mail' : 'check'} size={15} />
                      </button>
                    )}
                    <button type="button" className="icon-btn" disabled={busy} title={tab === 'archived' ? 'Move back to inbox' : 'Archive'} aria-label={tab === 'archived' ? `Move "${n.title}" back` : `Archive "${n.title}"`} onClick={() => void run(() => extras.archiveNotifications([n.id], tab !== 'archived'), tab === 'archived' ? 'Moved back to the inbox' : 'Archived')}>
                      <Icon name={tab === 'archived' ? 'arrowRight' : 'download'} size={15} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="card inbox-preview">{current ? <Preview n={current} onOpen={() => open(current)} /> : <div className="inbox-preview-empty"><span className="notif-empty-art"><Icon name="mail" size={34} /></span><strong>Nothing to preview</strong><span className="muted small">Select an item to see it here.</span></div>}</div>
        </div>
      )}
    </div>
  )
}

/** Right-hand preview: the notification, plus the task it is about. */
function Preview({ n, onOpen }: { n: AppNotification; onOpen: () => void }) {
  const task = useApi(() => (n.task_id ? api.task(n.task_id) : Promise.resolve(null)), [n.task_id])
  const t = task.data
  return (
    <div className="inbox-preview-body">
      <div className="inbox-preview-head">
        {n.actor ? <Avatar user={n.actor} size={36} /> : <span className="notif-kind"><Icon name="bell" size={16} /></span>}
        <div className="min0">
          <strong>{n.title}</strong>
          <div className="muted small">
            {n.actor ? `${n.actor.name} · ` : ''}
            {timeAgo(n.created_at)}
          </div>
        </div>
      </div>
      {n.body && <p className="inbox-preview-text">{n.body}</p>}
      {n.task_id && (
        <div className="inbox-preview-task">
          {task.error ? (
            <span className="muted small">This task is no longer available.</span>
          ) : !t ? (
            <span className="muted small">Loading task…</span>
          ) : (
            <>
              <div className="inbox-preview-task-title">
                <Icon name="checkCircle" size={16} /> {t.title}
              </div>
              <div className="inbox-preview-meta">
                <StatusBadge status={t.status} />
                {t.due_date && <DueDate date={t.due_date} done={t.status === 'done'} />}
                {t.project && (
                  <span className="muted small">
                    <span className="dot" style={{ background: t.project.color }} /> {t.project.name}
                  </span>
                )}
                {t.assignee && (
                  <span className="muted small with-avatar">
                    <Avatar user={t.assignee} size={18} /> {t.assignee.name}
                  </span>
                )}
              </div>
              {t.description && <p className="muted small inbox-preview-desc">{t.description}</p>}
            </>
          )}
        </div>
      )}
      {n.link && (
        <button type="button" className="btn btn-primary btn-sm" onClick={onOpen}>
          Open <Icon name="arrowRight" size={14} />
        </button>
      )}
    </div>
  )
}
