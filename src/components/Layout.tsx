import { useCallback, useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { chat, CHAT_READ_EVENT, useChatUpdates } from '../lib/chat'
import { desktopEnabled, desktopSupported, disableDesktop, enableDesktop, notifications, NOTIFICATIONS_CHANGED, useNotificationUpdates, type AppNotification, type NotificationKind } from '../lib/notifications'
import { openSearch } from '../lib/search'
import { useTheme } from '../lib/theme'
import { useApi } from '../lib/useApi'
import { useApp, useAuth, useCurrentUser } from '../store/useApp'
import { daysUntil, timeAgo } from '../utils/format'
import Avatar from './Avatar'
import Icon, { type IconName } from './Icon'
import CommandPalette from './CommandPalette'
import Onboarding, { HelpMenu } from './Onboarding'
import QuickAdd from './QuickAdd'
import SidebarProjects from './SidebarProjects'
import { TimerButton } from './TimeTracking'
import { templates } from '../lib/templates'
import TaskPanel from './TaskPanel'
import '../styles/work-items.css'

const NAV: { to: string; label: string; icon: IconName; adminOnly?: boolean; managerOnly?: boolean }[] = [
  { to: '/home', label: 'Home', icon: 'barChart' },
  { to: '/dashboard', label: 'My work', icon: 'tasks' },
  { to: '/inbox', label: 'Inbox', icon: 'bell' },
  { to: '/calendar', label: 'Calendar', icon: 'calendar' },
  { to: '/projects', label: 'Projects', icon: 'folder' },
  { to: '/tasks', label: 'Tasks', icon: 'list' },
  { to: '/time', label: 'Time', icon: 'clock' },
  { to: '/templates', label: 'Templates', icon: 'layers' },
  { to: '/meetings', label: 'Meetings', icon: 'mic' },
  { to: '/chat', label: 'Chat', icon: 'message' },
  { to: '/people', label: 'People', icon: 'users' },
  { to: '/resources', label: 'Resources', icon: 'barChart' },
  { to: '/clients', label: 'Clients', icon: 'briefcase', managerOnly: true },
  { to: '/admin', label: 'Admin', icon: 'shield', adminOnly: true },
  { to: '/settings', label: 'Settings', icon: 'settings' },
]

export default function Layout() {
  const [navOpen, setNavOpen] = useState(false)
  const currentUser = useCurrentUser()
  const { signOut, workspaces, joined } = useAuth()
  const { showToast } = useApp()
  // Unread chat messages across my organizations (hidden until migration 010 is run).
  const chatUnread = useApi(
    () => Promise.all(workspaces.map((w) => chat.channels(w.id))).then((lists) => lists.flat().reduce((n, c) => n + (c.is_member ? c.unread_count : 0), 0)),
    [workspaces.map((w) => w.id).join(',')],
    workspaces.length > 0,
    { cache: 'chat-unread', persist: true },
  )
  const reloadUnread = chatUnread.reload
  useChatUpdates(() => reloadUnread(), null, 20000)
  useEffect(() => {
    window.addEventListener(CHAT_READ_EVENT, reloadUnread)
    return () => window.removeEventListener(CHAT_READ_EVENT, reloadUnread)
  }, [reloadUnread])
  const isAdminAnywhere = workspaces.some((w) => w.member_role === 'owner' || w.member_role === 'admin')
  const isManagerAnywhere = isAdminAnywhere || workspaces.some((w) => w.member_role === 'manager')

  // Existing users who just accepted an email invite: tell them where they are now.
  const announced = useRef(0)
  useEffect(() => {
    if (joined.length > announced.current) {
      const names = joined.slice(announced.current).map((j) => j.workspace_name)
      announced.current = joined.length
      showToast(`You joined ${names.join(', ')}`)
    }
  }, [joined, showToast])
  // Links like /dashboard?task=<id> (from notifications) open that task in the side panel.
  const location = useLocation()
  const navigate = useNavigate()
  const { openTask } = useApp()
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('task')
    if (!id) return
    openTask(id)
    const params = new URLSearchParams(location.search)
    params.delete('task')
    navigate({ pathname: location.pathname, search: params.toString() ? `?${params}` : '' }, { replace: true })
  }, [location.search, location.pathname, openTask, navigate])
  const summary = useApi(() => api.summary(), [], true, { cache: 'summary', persist: true })
  // Recurring tasks that are due get created when someone opens the app (migration 018).
  const { invalidate } = useApp()
  useEffect(() => {
    void templates.runRecurring().then((made) => made > 0 && invalidate())
  }, [currentUser.id, invalidate])
  const inbox = useApi(() => notifications.list(), [], true, { cache: 'notifications', persist: true })
  const reloadInbox = inbox.reload
  useEffect(() => {
    window.addEventListener(NOTIFICATIONS_CHANGED, reloadInbox)
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, reloadInbox)
  }, [reloadInbox])
  const inboxUnread = (inbox.data ?? []).filter((n) => !n.read_at).length
  const projects = useApi(() => api.projects(), [], true, { cache: 'projects', persist: true })

  return (
    <div className={`app-shell ${navOpen ? 'nav-open' : ''}`}>
      <aside className="sidebar" aria-label="Main navigation">
        <div className="sidebar-brand">
          <span className="brand-mark">
            <Icon name="check" size={16} strokeWidth={3} />
          </span>
          <span className="brand-name">Tradmak Tasks</span>
          <button type="button" className="icon-btn sidebar-close" onClick={() => setNavOpen(false)} aria-label="Close menu">
            <Icon name="x" />
          </button>
        </div>

        <div className="sidebar-quick">
          <QuickAdd onNavigate={() => setNavOpen(false)} />
        </div>

        <nav className="sidebar-nav" onClick={() => setNavOpen(false)}>
          {NAV.filter((item) => (!item.adminOnly || isAdminAnywhere) && (!item.managerOnly || isManagerAnywhere)).map((item) => (
            <NavLink key={item.to} to={item.to} className="nav-item" data-tour={`nav-${item.to.slice(1)}`}>
              <Icon name={item.icon} />
              <span>{item.label}</span>
              {item.to === '/dashboard' && !!summary.data?.open && <span className="nav-count">{summary.data.open}</span>}
              {item.to === '/inbox' && !!inboxUnread && <span className="nav-count">{inboxUnread > 99 ? '99+' : inboxUnread}</span>}
              {item.to === '/chat' && !!chatUnread.data && (
                <span className="nav-count nav-count-chat" title="Unread messages">
                  {chatUnread.data > 99 ? '99+' : chatUnread.data}
                </span>
              )}
              {item.to === '/meetings' && !!summary.data?.needsReview && (
                <span className="nav-count nav-count-ai" title="Action items need review">
                  {summary.data.needsReview}
                </span>
              )}
            </NavLink>
          ))}

          <SidebarProjects projects={projects.data} error={projects.error} userId={currentUser.id} />
        </nav>

        <div className="sidebar-footer">
          <Avatar user={currentUser} size={34} />
          <div className="sidebar-user">
            <div className="truncate strong">{currentUser.name}</div>
            <div className="truncate small">{currentUser.role}</div>
          </div>
          <button type="button" className="icon-btn" onClick={() => void signOut()} aria-label="Log out" title="Log out">
            <Icon name="logout" />
          </button>
        </div>
      </aside>

      <div className="sidebar-backdrop" onClick={() => setNavOpen(false)} />

      <div className="main">
        <header className="topbar">
          <button type="button" className="icon-btn menu-btn" onClick={() => setNavOpen(true)} aria-label="Open menu">
            <Icon name="menu" />
          </button>
          <GlobalSearch />
          <div className="topbar-actions">
            <TimerButton />
            <HelpMenu />
            <ThemeToggle />
            <Notifications />
            <NavLink to="/settings" className="topbar-user" aria-label="Profile settings">
              <Avatar user={currentUser} size={32} />
            </NavLink>
          </div>
        </header>

        <main className="content">
          <Outlet />
        </main>
      </div>

      <TaskPanel />
      <ToastHost />
      <Onboarding setNavOpen={setNavOpen} />
      <CommandPalette />
    </div>
  )
}

/** Quick light/dark switch in the top bar (Settings → Appearance also offers "System"). */
function ThemeToggle() {
  const { theme, setChoice } = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  return (
    <button type="button" className="icon-btn" onClick={() => setChoice(next)} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
    </button>
  )
}

/** Looks like a search box; opens the Ctrl+K search (tasks, projects, people, pages). */
function GlobalSearch() {
  const mac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  return (
    <button type="button" className="search search-trigger" data-tour="search" onClick={openSearch} aria-label="Search (Ctrl+K)">
      <Icon name="search" size={16} className="search-icon" />
      <span className="search-placeholder">Search tasks, projects, people…</span>
      <kbd className="search-kbd">{mac ? '⌘' : 'Ctrl'} K</kbd>
    </button>
  )
}

/** Opens an in-app notification link: tasks open in the side panel, the rest navigates. */
function useOpenLink() {
  const { openTask } = useApp()
  const navigate = useNavigate()
  return useCallback(
    (link: string) => {
      const task = /^\/dashboard\?task=([0-9a-f-]{36})$/i.exec(link)
      if (task) openTask(task[1])
      else if (link) navigate(link)
    },
    [openTask, navigate],
  )
}

const KIND_ICON: Record<NotificationKind, IconName> = {
  task_assigned: 'tasks',
  task_completed: 'checkCircle',
  task_comment: 'message',
  comment_mention: 'user',
  chat_mention: 'user',
  direct_message: 'message',
  channel_added: 'users',
  project_added: 'folder',
  meeting_ready: 'mic',
  automation: 'sparkles',
}

/**
 * The bell: notifications from the database (task assigned, comments, @mentions, direct messages,
 * added to a channel / project; live), plus reminders built from data (overdue / due today,
 * AI items that need an owner).
 */
function Notifications() {
  const openLink = useOpenLink()
  const { openTask, showToast } = useApp()
  const currentUser = useCurrentUser()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [remindersSeen, setRemindersSeen] = useState(0)
  const [desktop, setDesktop] = useState(desktopEnabled())
  const ref = useRef<HTMLDivElement>(null)
  const stored = useApi(() => notifications.list(), [], true, { cache: 'notifications', persist: true })
  const review = useApi(() => api.reviewItems(), [], true, { cache: 'review', persist: true })
  const mine = useApi(() => api.myTasks('all'), [], true, { cache: 'my-tasks:all', persist: true })
  const reloadStored = stored.reload
  useEffect(() => {
    window.addEventListener(NOTIFICATIONS_CHANGED, reloadStored)
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, reloadStored)
  }, [reloadStored])
  const here = useRef(location.pathname)
  useEffect(() => {
    here.current = location.pathname
  }, [location.pathname])

  useNotificationUpdates(
    currentUser.id,
    (n) => {
      reloadStored()
      // A small heads-up, unless you're already looking at that conversation.
      if (n && document.visibilityState === 'visible' && n.link !== here.current) showToast(n.body ? `${n.title}: ${n.body}` : n.title, 'success')
    },
    openLink,
  )

  const reminders: { id: string; text: string; time: string; taskId?: string; href?: string }[] = []
  for (const r of review.data ?? []) {
    reminders.push({ id: r.id, text: `AI found "${r.suggested_title}" in ${r.meeting.title} with no clear owner`, time: r.meeting.started_at, href: `/meetings/${r.meeting_id}` })
  }
  for (const t of mine.data ?? []) {
    if (t.status === 'done' || !t.due_date) continue
    const n = daysUntil(t.due_date)
    if (n < 0) reminders.push({ id: t.id, text: `"${t.title}" is overdue`, time: t.updated_at, taskId: t.id })
    else if (n === 0) reminders.push({ id: t.id, text: `"${t.title}" is due today`, time: t.updated_at, taskId: t.id })
  }
  const list = stored.data ?? []
  const unread = list.filter((n) => !n.read_at).length
  const remindersNew = remindersSeen === 0 ? reminders.length : 0

  // "(3) Tradmak Tasks" in the browser tab while something is unread.
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\+?\)\s*/, '')
    document.title = unread > 0 ? `(${unread > 99 ? '99+' : unread}) ${base}` : base
  }, [unread])

  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const markAll = async () => {
    setRemindersSeen(Date.now())
    stored.setData((d) => d?.map((n) => (n.read_at ? n : { ...n, read_at: new Date().toISOString() })))
    await notifications.markAllRead().catch(() => {})
  }

  const openItem = (n: AppNotification) => {
    setOpen(false)
    if (!n.read_at) {
      stored.setData((d) => d?.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)))
      void notifications.markRead([n.id]).catch(() => {})
    }
    openLink(n.link)
  }

  const toggleDesktop = async () => {
    if (desktop) {
      disableDesktop()
      setDesktop(false)
      return
    }
    const result = await enableDesktop()
    setDesktop(result === 'granted')
    if (result === 'denied') showToast('Notifications are blocked for this site. Allow them from the icon in the address bar.', 'error')
    else if (result === 'unsupported') showToast("This browser doesn't support desktop notifications.", 'error')
  }

  return (
    <div className="notif" ref={ref} data-tour="bell">
      <button
        type="button"
        className="icon-btn"
        onClick={() => {
          // It may have been switched on elsewhere (e.g. the Getting started checklist).
          setDesktop(desktopEnabled())
          setOpen((o) => !o)
        }}
        aria-label={unread ? `Notifications (${unread} unread)` : 'Notifications'} aria-expanded={open}>
        <Icon name="bell" />
        {unread > 0 ? <span className="notif-count">{unread > 99 ? '99+' : unread}</span> : remindersNew > 0 && <span className="notif-dot" />}
      </button>
      {open && (
        <div className="dropdown notif-menu">
          <div className="dropdown-head">
            <strong>Notifications</strong>
            {(unread > 0 || remindersNew > 0) && (
              <button type="button" className="link-btn small" onClick={() => void markAll()}>
                Mark all as read
              </button>
            )}
          </div>
          <div className="notif-scroll">
            {list.length === 0 && reminders.length === 0 ? (
              <div className="dropdown-empty">{stored.loading || review.loading || mine.loading ? 'Loading…' : "You're all caught up."}</div>
            ) : (
              <>
                {list.map((n) => (
                  <button key={n.id} type="button" className={`notif-item ${n.read_at ? '' : 'unread'}`} onClick={() => openItem(n)}>
                    {n.actor ? <Avatar user={n.actor} size={30} /> : <span className="notif-kind"><Icon name={KIND_ICON[n.kind] ?? 'bell'} size={15} /></span>}
                    <div className="notif-text">
                      <div className="notif-title">{n.title}</div>
                      {n.body && <div className="notif-body truncate">{n.body}</div>}
                      <div className="muted small">{timeAgo(n.created_at)}</div>
                    </div>
                    {!n.read_at && <span className="notif-unread-dot" aria-label="Unread" />}
                  </button>
                ))}
                {reminders.length > 0 && <div className="notif-section">Reminders</div>}
                {reminders.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className={`notif-item ${remindersNew ? 'unread' : ''}`}
                    onClick={() => {
                      setOpen(false)
                      if (n.taskId) openTask(n.taskId)
                      else if (n.href) openLink(n.href)
                    }}
                  >
                    <span className="notif-kind">
                      <Icon name={n.taskId ? 'clock' : 'sparkles'} size={15} />
                    </span>
                    <div className="notif-text">
                      <div>{n.text}</div>
                      <div className="muted small">{timeAgo(n.time)}</div>
                    </div>
                  </button>
                ))}
              </>
            )}
          </div>
          {desktopSupported() && (
            <div className="notif-foot">
              <button type="button" className="link-btn small" onClick={() => void toggleDesktop()}>
                <Icon name={desktop ? 'check' : 'monitor'} size={13} /> {desktop ? 'Desktop notifications on' : 'Turn on desktop notifications'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function ToastHost() {
  const { toast, dismissToast } = useApp()

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(dismissToast, toast.tone === 'error' ? 5000 : 3000)
    return () => clearTimeout(timer)
  }, [toast, dismissToast])

  if (!toast) return null
  return (
    <div className={`toast toast-${toast.tone}`} role="status" key={toast.id}>
      <Icon name={toast.tone === 'error' ? 'alert' : 'checkCircle'} size={18} />
      <span>{toast.message}</span>
    </div>
  )
}
