import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { errorMessage } from '../lib/api'
import { extras } from '../lib/extras'
import { notifications, NOTIFICATIONS_CHANGED, type AppNotification } from '../lib/notifications'
import { useApi } from '../lib/useApi'
import { useApp } from '../store/useApp'
import { timeAgo } from '../utils/format'
import '../styles/extras.css'

type Tab = 'unread' | 'all' | 'archived'
const changed = () => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))

/** /inbox — every notification: read, mark unread, archive. */
export default function Inbox() {
  const [tab, setTab] = useState<Tab>('unread')
  const navigate = useNavigate()
  const { openTask, showToast } = useApp()
  const list = useApi(() => notifications.list({ archived: tab === 'archived', limit: 200 }), [tab])
  const [busy, setBusy] = useState(false)
  const shown = (list.data ?? []).filter((n) => tab !== 'unread' || !n.read_at)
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
      <div className="page-header">
        <div>
          <h1>Inbox</h1>
          <p className="muted">New tasks, comments, mentions and messages for you. Archive what's done to keep it tidy.</p>
        </div>
        <div className="page-header-actions">
          {tab !== 'archived' && unreadCount > 0 && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void run(() => notifications.markAllRead(), 'All marked as read')}>
              <Icon name="check" size={15} /> Mark all read
            </button>
          )}
          {tab === 'all' && (list.data ?? []).some((n) => n.read_at) && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void run(() => extras.archiveNotifications((list.data ?? []).filter((n) => n.read_at).map((n) => n.id), true), 'Read items archived')}>
              <Icon name="download" size={15} /> Archive all read
            </button>
          )}
        </div>
      </div>
      <div className="segmented inbox-tabs" role="tablist" aria-label="Inbox">
        {(['unread', 'all', 'archived'] as Tab[]).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'unread' ? 'Unread' : t === 'all' ? 'All' : 'Archived'}
            {t === 'unread' && tab === 'unread' && unreadCount > 0 && <span className="seg-count">{unreadCount}</span>}
          </button>
        ))}
      </div>
      {list.error && !list.data ? (
        <div className="card">
          <ErrorState message={list.error} onRetry={list.reload} />
        </div>
      ) : !list.data ? (
        <div className="card">
          <LoadingState label="Loading your inbox…" />
        </div>
      ) : shown.length === 0 ? (
        <div className="card">
          <EmptyState icon="bell" title={tab === 'unread' ? "You're all caught up" : tab === 'archived' ? 'Nothing archived' : 'Nothing here yet'} text={tab === 'unread' ? 'New notifications will show up here.' : undefined} />
        </div>
      ) : (
        <ul className="card inbox-list">
          {shown.map((n) => (
            <li key={n.id} className={`inbox-item ${n.read_at ? '' : 'unread'}`}>
              <button type="button" className="inbox-open" onClick={() => open(n)}>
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
    </div>
  )
}
