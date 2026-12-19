import { LogoMark } from './Logo'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { desktopEnabled, desktopSupported, disableDesktop, enableDesktop, notifications, NOTIFICATIONS_CHANGED, useNotificationUpdates, type AppNotification, type NotificationKind } from '../lib/notifications'
import { manualInstallSteps, useInstallApp } from '../lib/install'
import { openSearch } from '../lib/search'
import { useTheme } from '../lib/theme'
import { useApi } from '../lib/useApi'
import { loadAccountSettings } from '../lib/userSettings'
import { AskAiButton, AutomationsButton } from './TopbarPanels'
import { getDatePrefs, setDatePrefs } from '../utils/format'
import { useApp, useAuth, useCurrentUser } from '../store/useApp'
import { daysUntil, timeAgo } from '../utils/format'
import Avatar from './Avatar'
import Icon, { type IconName } from './Icon'
import CommandPalette from './CommandPalette'
import Onboarding, { HelpMenu } from './Onboarding'
import QuickAdd from './QuickAdd'
import SidebarProjects from './SidebarProjects'
import JumpDrawer, { type JumpMode } from './JumpDrawer'
import { TimerButton } from './TimeTracking'
import { templates } from '../lib/templates'
import TaskPanel from './TaskPanel'
import { isMyWorkPath } from './MyWorkHeader'
import '../styles/work-items.css'

type NavEntry = { to: string; label: string; icon: IconName; adminOnly?: boolean; managerOnly?: boolean; sub?: { to: string; label: string; managerOnly?: boolean }[]; action?: JumpMode }
// Grouped like Teamwork: your own work first, then Manage / Collaborate / Plan & insights.
const NAV_GROUPS: { id: string; title?: string; items: NavEntry[] }[] = [
  {
    id: 'me',
    items: [
      { to: '/home', label: 'Home', icon: 'home' },
      {
        to: '/dashboard',
        label: 'My work',
        icon: 'checkCircle',
        sub: [
          { to: '/dashboard', label: 'My tasks' },
          { to: '/calendar', label: 'My calendar' },
          { to: '/my-work/timesheet', label: 'My timesheet' },
          { to: '/dashboard?tab=projects', label: 'My projects' },
          { to: '/my-work/activity', label: 'Activity' },
        ],
      },
      { to: '#recent', label: 'Recent', icon: 'clock', action: 'recent' },
      { to: '/inbox', label: 'Inbox', icon: 'bell' },
    ],
  },
  {
    id: 'manage',
    title: 'Manage',
    items: [
      { to: '/projects', label: 'Projects', icon: 'folder' },
      {
        to: '/time',
        label: 'Time',
        icon: 'clock',
        sub: [
          { to: '/time?tab=mine', label: 'My timesheet' },
          { to: '/time?tab=team', label: 'Company timesheet' },
          { to: '/time?tab=entries', label: 'All time' },
          { to: '/time?tab=approvals', label: 'Approvals', managerOnly: true },
        ],
      },
      {
        to: '/tasks',
        label: 'Tasks',
        icon: 'checkCircle',
        sub: [
          { to: '/tasks', label: 'Tasks' },
          { to: '/tasks?view=board', label: 'Board' },
          { to: '/tasks?view=table', label: 'Table' },
          { to: '/tasks?view=completed', label: 'Completed tasks' },
        ],
      },
      { to: '/templates', label: 'Templates', icon: 'layers', managerOnly: true },
      { to: '/clients', label: 'Clients', icon: 'briefcase', managerOnly: true },
      {
        to: '/people',
        label: 'People',
        icon: 'users',
        sub: [
          { to: '/people', label: 'People' },
          { to: '/people?tab=roles', label: 'Roles' },
          { to: '/people?tab=skills', label: 'Skills' },
          { to: '/people?tab=teams', label: 'Teams' },
          { to: '/people?tab=statuses', label: 'Statuses' },
        ],
      },
    ],
  },
  {
    id: 'collab',
    title: 'Collaborate',
    items: [
      { to: '/meetings', label: 'Meetings', icon: 'mic' },
      { to: '/chat', label: 'Chat', icon: 'message' },
    ],
  },
  {
    id: 'plan',
    title: 'Plan & Insights',
    items: [
      {
        to: '/resources',
        label: 'Resourcing',
        icon: 'barChart',
        sub: [
          { to: '/resources', label: 'Workload' },
          { to: '/resources?tab=timeline', label: 'Timeline' },
        ],
      },
      {
        to: '/reports',
        label: 'Reporting',
        icon: 'timeline',
        managerOnly: true,
        sub: [
          { to: '/reports', label: 'Project health' },
          { to: '/reports?tab=time', label: 'Time' },
          { to: '/reports?tab=tasks', label: 'Tasks' },
          { to: '/reports?tab=people', label: 'People' },
        ],
      },
      {
        to: '/finance',
        label: 'Finance',
        icon: 'briefcase',
        managerOnly: true,
        sub: [
          { to: '/finance?tab=budgets', label: 'Budgets' },
          { to: '/finance?tab=rates', label: 'Rates' },
          { to: '/finance?tab=invoices', label: 'Invoices' },
          { to: '/finance?tab=expenses', label: 'Expenses' },
        ],
      },
    ],
  },
  {
    id: 'site',
    title: 'Site',
    items: [
      { to: '/admin', label: 'Admin', icon: 'shield', adminOnly: true },
      { to: '/settings', label: 'Settings', icon: 'settings' },
    ],
  },
]

const COLLAPSE_KEY = 'tt-side-collapsed'
function readStore<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v === null ? fallback : (JSON.parse(v) as T)
  } catch {
    return fallback
  }
}
function writeStore(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // only a convenience
  }
}

export default function Layout() {
  const [navOpen, setNavOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => readStore(COLLAPSE_KEY, false))
  const toggleMenu = () => {
    if (window.innerWidth <= 960) setNavOpen(true)
    else
      setCollapsed((c) => {
        writeStore(COLLAPSE_KEY, !c)
        return !c
      })
  }
  // Ctrl+B toggles the sidebar, like Teamwork.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
        const t = e.target as HTMLElement | null
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
        e.preventDefault()
        toggleMenu()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  // Jump-to / Recent drawers next to the sidebar. "S" opens Jump to project.
  const [jump, setJump] = useState<JumpMode | null>(null)
  const closeJump = useCallback(() => setJump(null), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 's' && e.key !== 'S') return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      e.preventDefault()
      setJump((j) => (j === 'projects' ? null : 'projects'))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // Hover flyout for nav items with sub pages (rendered fixed, outside the scrolling sidebar).
  const [flyout, setFlyout] = useState<{ item: NavEntry; top: number; left: number } | null>(null)
  const flyTimer = useRef<number | undefined>(undefined)
  const openFlyout = (item: NavEntry, el: HTMLElement) => {
    window.clearTimeout(flyTimer.current)
    if (!item.sub || window.innerWidth <= 960) return
    const r = el.getBoundingClientRect()
    const h = item.sub.length * 40 + 16
    // Like Teamwork: just past the sidebar's edge (overlapping it by 15px; collapsed, right beside it).
    const side = el.closest('.sidebar')?.getBoundingClientRect()
    const left = side ? side.right - (document.querySelector('.side-collapsed') ? 0 : 15) : r.right - 15
    setFlyout({ item, top: Math.max(48, Math.min(r.top - 8, window.innerHeight - h - 8)), left })
  }
  const closeFlyout = () => {
    window.clearTimeout(flyTimer.current)
    flyTimer.current = window.setTimeout(() => setFlyout(null), 150)
  }
  const currentUser = useCurrentUser()
  const { signOut, workspaces, joined } = useAuth()
  const { showToast } = useApp()
  const isAdminAnywhere = workspaces.some((w) => w.member_role === 'owner' || w.member_role === 'admin')
  const isManagerAnywhere = isAdminAnywhere || workspaces.some((w) => w.member_role === 'manager')

  // Date / time preferences saved to the account (Settings → Profile); applied once per sign-in.
  const { invalidate: refreshAll } = useApp()
  useEffect(() => {
    let live = true
    loadAccountSettings().then(
      (acc) => {
        if (!live || !acc) return
        if (JSON.stringify(acc.prefs) !== JSON.stringify(getDatePrefs())) {
          setDatePrefs(acc.prefs)
          refreshAll()
        }
      },
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [currentUser.id, refreshAll])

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
  // Recurring tasks that are due get created when someone opens the app (migration 018).
  const { invalidate } = useApp()
  useEffect(() => {
    void templates.runRecurring().then((made) => made > 0 && invalidate())
  }, [currentUser.id, invalidate])
  const inbox = useApi(() => notifications.list(), [], true, { cache: 'notifications', persist: true })
  const reloadInbox = inbox.reload
  useEffect(() => {
    // Reads can lag a few seconds behind a save on this server, so look again after 5s too.
    let late: number | undefined
    const onChange = () => {
      reloadInbox()
      window.clearTimeout(late)
      late = window.setTimeout(reloadInbox, 5000)
    }
    window.addEventListener(NOTIFICATIONS_CHANGED, onChange)
    return () => {
      window.removeEventListener(NOTIFICATIONS_CHANGED, onChange)
      window.clearTimeout(late)
    }
  }, [reloadInbox])
  const inboxUnread = (inbox.data ?? []).filter((n) => !n.read_at).length
  const projects = useApi(() => api.projects(), [], true, { cache: 'projects', persist: true })


  return (
    <div className={`app-shell ${navOpen ? 'nav-open' : ''} ${collapsed ? 'side-collapsed' : ''}`}>
      <header className="topbar">
        <button type="button" className="icon-btn menu-btn" onClick={toggleMenu} aria-label={collapsed ? 'Expand the sidebar' : 'Toggle the sidebar'} title={`${collapsed ? 'Expand' : 'Collapse'} sidebar (Ctrl + B)`}>
          <Icon name="menu" />
        </button>
        <NavLink to="/home" className="topbar-brand" aria-label="WorkCUE home">
          <LogoMark size={24} />
          <span className="brand-name">WorkCUE</span>
        </NavLink>
        <div className="topbar-center">
          <GlobalSearch />
        </div>
        <div className="topbar-actions">
          <TimerButton />
          <Notifications />
          <NavLink to="/chat" className="icon-btn" title="Chat" aria-label="Chat">
            <Icon name="message" />
          </NavLink>
          <HelpMenu />
          <AutomationsButton />
          <AskAiButton />
          <UserMenu onSignOut={() => void signOut()} isAdmin={isAdminAnywhere} />
        </div>
      </header>

      <aside className="sidebar" aria-label="Main navigation">
        <div className="sidebar-mobile-head">
          <span className="brand-name">Menu</span>
          <button type="button" className="icon-btn sidebar-close" onClick={() => setNavOpen(false)} aria-label="Close menu">
            <Icon name="x" />
          </button>
        </div>

        <div className="sidebar-quick">
          <QuickAdd onNavigate={() => setNavOpen(false)} />
        </div>

        <nav className="sidebar-nav" onClick={() => setNavOpen(false)}>
          {NAV_GROUPS.map((g) => {
            const items = g.items
              .filter((item) => (!item.adminOnly || isAdminAnywhere) && (!item.managerOnly || isManagerAnywhere))
              .map((item) => (item.sub && !isManagerAnywhere ? { ...item, sub: item.sub.filter((s) => !s.managerOnly) } : item))
            if (items.length === 0) return null
            return (
              <div key={g.id} className="nav-group">
                {g.title && <div className="nav-group-title">{g.title}</div>}
                {items.map((item) =>
                  item.action ? (
                    <button
                      key={item.to}
                      type="button"
                      data-jump-toggle
                      className={`nav-item nav-button ${jump === item.action ? 'active' : ''}`}
                      title={collapsed ? item.label : undefined}
                      onClick={(e) => {
                        e.stopPropagation()
                        setJump((j) => (j === item.action ? null : item.action!))
                      }}
                      onMouseEnter={() => setFlyout(null)}
                    >
                      <Icon name={item.icon} />
                      <span className="nav-label">{item.label}</span>
                    </button>
                  ) : item.to === '/projects' ? (
                    <div key={item.to} className="nav-row">
                      <NavLink
                      key={item.to}
                      to={item.to}
                      className={({ isActive }) => `nav-item ${isActive || (item.to === '/dashboard' && isMyWorkPath(location.pathname)) ? 'active' : ''}`} data-tour={`nav-${item.to.slice(1)}`} title={collapsed && !item.sub ? item.label : undefined}
                      onMouseEnter={(e) => (item.sub ? openFlyout(item, e.currentTarget) : setFlyout(null))}
                      onMouseLeave={item.sub ? closeFlyout : undefined}
                      onFocus={() => setFlyout(null)}>
                      <Icon name={item.icon} />
                      <span className="nav-label">{item.label}</span>
                      {item.sub && <Icon name="chevronRight" size={16} className="nav-chevron" />}
                    </NavLink>
                      <button
                        type="button"
                        data-jump-toggle
                        className={`nav-jump ${jump === 'projects' ? 'on' : ''}`}
                        title="Jump to a project (S)"
                        aria-label="Jump to a project"
                        onClick={(e) => {
                          e.stopPropagation()
                          setJump((j) => (j === 'projects' ? null : 'projects'))
                        }}
                      >
                        <Icon name="chevronRight" size={14} />
                        <span className="nav-jump-bar" />
                      </button>
                    </div>
                  ) : (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      className={({ isActive }) => `nav-item ${isActive || (item.to === '/dashboard' && isMyWorkPath(location.pathname)) ? 'active' : ''}`} data-tour={`nav-${item.to.slice(1)}`} title={collapsed && !item.sub ? item.label : undefined}
                      onMouseEnter={(e) => (item.sub ? openFlyout(item, e.currentTarget) : setFlyout(null))}
                      onMouseLeave={item.sub ? closeFlyout : undefined}
                      onFocus={() => setFlyout(null)}>
                      <Icon name={item.icon} />
                      <span className="nav-label">{item.label}</span>
                      {item.to === '/inbox' && inboxUnread > 0 && <span className="nav-count nav-count-strong">{inboxUnread > 99 ? '99+' : inboxUnread}</span>}
                      {item.sub && <Icon name="chevronRight" size={16} className="nav-chevron" />}
                    </NavLink>
                  ),
                )}
              </div>
            )
          })}

          <SidebarProjects projects={projects.data} error={projects.error} userId={currentUser.id} />
        </nav>
      </aside>

      {flyout?.item.sub && (
        <div
          className="nav-flyout"
          role="menu"
          aria-label={flyout.item.label}
          style={{ top: flyout.top, left: flyout.left }}
          onMouseEnter={() => window.clearTimeout(flyTimer.current)}
          onMouseLeave={closeFlyout}
        >
          {collapsed && <div className="nav-flyout-title">{flyout.item.label}</div>}
          {flyout.item.sub.map((s) => {
            const here = location.pathname + location.search === s.to || (location.pathname === s.to && !location.search)
            return (
              <NavLink key={s.to} to={s.to} role="menuitem" className={`nav-flyout-item ${here ? 'current' : ''}`} onClick={() => setFlyout(null)}>
                {s.label}
              </NavLink>
            )
          })}
        </div>
      )}

      {jump && <JumpDrawer mode={jump} projects={projects.data} onClose={closeJump} />}

      <div className="sidebar-backdrop" onClick={() => setNavOpen(false)} />

      <div className="main">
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

/** Avatar in the top bar: profile, settings, admin, theme and log out (like Teamwork's user menu). */
function UserMenu({ onSignOut, isAdmin }: { onSignOut: () => void; isAdmin: boolean }) {
  const currentUser = useCurrentUser()
  const { theme, setChoice } = useTheme()
  const { showToast } = useApp()
  const app = useInstallApp()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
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
  const go = (to: string) => {
    setOpen(false)
    navigate(to)
  }
  return (
    <div className="notif user-menu" ref={ref}>
      <button type="button" className="topbar-user" onClick={() => setOpen((o) => !o)} aria-label="Your account" aria-expanded={open}>
        <Avatar user={currentUser} size={32} />
      </button>
      {open && (
        <div className="dropdown user-menu-pop" role="menu">
          <div className="user-menu-head">
            <Avatar user={currentUser} size={36} />
            <div className="min0">
              <div className="strong truncate">{currentUser.name}</div>
              <div className="muted small truncate">{currentUser.role || currentUser.email}</div>
            </div>
          </div>
          <button type="button" role="menuitem" className="dropdown-item" onClick={() => go('/settings')}>
            <Icon name="edit" size={15} /> Edit my details
          </button>
          <button type="button" role="menuitem" className="dropdown-item" onClick={() => go('/people?tab=statuses')}>
            <Icon name="message" size={15} /> Update my status
          </button>
          <button type="button" role="menuitem" className="dropdown-item" onClick={() => go('/settings?tab=notifications')}>
            <Icon name="settings" size={15} /> Settings
          </button>
          <button type="button" role="menuitem" className="dropdown-item" onClick={() => go('/dashboard')}>
            <Icon name="tasks" size={15} /> My tasks
          </button>
          <button type="button" role="menuitem" className="dropdown-item" onClick={() => go('/settings?tab=shortcuts')}>
            <Icon name="grip" size={15} /> Keyboard shortcuts
          </button>
          {!app.installed && (
            <button
              type="button"
              role="menuitem"
              className="dropdown-item"
              onClick={() => {
                setOpen(false)
                // The browser's own install dialog when it offers one; otherwise the steps for this browser.
                if (app.canPrompt) void app.install()
                else showToast(manualInstallSteps())
              }}
            >
              <Icon name="download" size={15} /> Install desktop app
            </button>
          )}
          {isAdmin && (
            <button type="button" role="menuitem" className="dropdown-item" onClick={() => go('/admin')}>
              <Icon name="shield" size={15} /> Admin
            </button>
          )}
          <button type="button" role="menuitem" className="dropdown-item" onClick={() => setChoice(theme === 'dark' ? 'light' : 'dark')}>
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15} /> {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
          <div className="dropdown-sep" />
          <button type="button" role="menuitem" className="dropdown-item" onClick={onSignOut}>
            <Icon name="logout" size={15} /> Log out
          </button>
        </div>
      )}
    </div>
  )
}

/** Looks like a search box; opens the Ctrl+K search (tasks, projects, people, pages). */
function GlobalSearch() {
  const mac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  return (
    <button type="button" className="search search-trigger" data-tour="search" onClick={openSearch} aria-label="Search (Ctrl+K)">
      <Icon name="search" size={16} className="search-icon" />
      <span className="search-placeholder">Search</span>
      <kbd className="search-kbd">{mac ? '⌘' : 'Ctrl'} + K</kbd>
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
  signup_request: 'user',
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
  const [tab, setTab] = useState<'unread' | 'read'>('unread')
  const [kind, setKind] = useState<'all' | 'tasks' | 'comments' | 'chat' | 'other'>('all')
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
  const all = stored.data ?? []
  const unread = all.filter((n) => !n.read_at).length
  const kindOf = (k: AppNotification['kind']) =>
    k === 'task_assigned' || k === 'task_completed' ? 'tasks' : k === 'task_comment' || k === 'comment_mention' ? 'comments' : k === 'chat_mention' || k === 'direct_message' || k === 'channel_added' ? 'chat' : 'other'
  const list = all.filter((n) => (tab === 'unread' ? !n.read_at : !!n.read_at) && (kind === 'all' || kindOf(n.kind) === kind))
  const showReminders = tab === 'unread' && (kind === 'all' || kind === 'tasks')
  const remindersNew = remindersSeen === 0 ? reminders.length : 0

  // "(3) WorkCUE" in the browser tab while something is unread.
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
        {unread > 0 && <span className="notif-count">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="notif-drawer" role="dialog" aria-label="Notifications">
          <div className="notif-drawer-head">
            <h2>Notifications</h2>
            <div className="notif-drawer-actions">
              {(unread > 0 || remindersNew > 0) && (
                <button type="button" className="link-btn small" onClick={() => void markAll()}>
                  Mark all as read
                </button>
              )}
              <Link to="/inbox" className="icon-btn" title="Open Inbox" aria-label="Open Inbox" onClick={() => setOpen(false)}>
                <Icon name="arrowRight" size={16} />
              </Link>
              <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="Close">
                <Icon name="x" size={16} />
              </button>
            </div>
          </div>
          <div className="notif-drawer-tabs" role="tablist">
            {(['unread', 'read'] as const).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} className={`ph-tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
                {t === 'unread' ? 'Unread' : 'Read'}
                {t === 'unread' && unread > 0 && <span className="ph-count">{unread}</span>}
              </button>
            ))}
            <select className="input input-sm notif-kind-filter" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Filter notifications">
              <option value="all">All types</option>
              <option value="tasks">Tasks</option>
              <option value="comments">Comments & mentions</option>
              <option value="chat">Chat</option>
              <option value="other">Projects, meetings & automations</option>
            </select>
          </div>
          <div className="notif-scroll">
            {list.length === 0 && (!showReminders || reminders.length === 0) ? (
              <div className="notif-empty">
                <span className="notif-empty-art">
                  <Icon name="checkCircle" size={36} />
                </span>
                <strong>{stored.loading || review.loading || mine.loading ? 'Loading…' : tab === 'unread' ? 'All quiet for now' : 'Nothing read yet'}</strong>
                <span className="muted small">{tab === 'unread' ? "You're up to date." : 'Notifications you have opened show up here.'}</span>
              </div>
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
                {showReminders && reminders.length > 0 && <div className="notif-section">Reminders</div>}
                {showReminders && reminders.map((n) => (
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
