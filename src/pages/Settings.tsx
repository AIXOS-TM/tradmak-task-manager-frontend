import { useState, type FormEvent } from 'react'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import { Link, useSearchParams } from 'react-router-dom'
import { api, errorMessage } from '../lib/api'
import { useTheme, type ThemeChoice } from '../lib/theme'
import { useApp, useAuth, useCurrentUser } from '../store/useApp'
import '../styles/settings.css'

// Notification preferences are not stored in the database yet, so they're kept on this device only.
const NOTIFICATION_OPTIONS = [
  { key: 'assigned', label: 'A task is assigned to me', desc: 'Get notified when someone gives you a task.' },
  { key: 'due', label: 'Tasks due soon', desc: 'A reminder the day before a task is due.' },
  { key: 'comments', label: 'Comments and mentions', desc: 'When someone comments on your tasks.' },
  { key: 'ai', label: 'AI meeting action items', desc: 'When AI finds tasks for you in a meeting.' },
] as const

type NotifKey = (typeof NOTIFICATION_OPTIONS)[number]['key']
const PREFS_KEY = 'tradmak.notificationPrefs'

function loadPrefs(): Record<NotifKey, boolean> {
  const defaults = { assigned: true, due: true, comments: true, ai: false }
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') }
  } catch {
    return defaults
  }
}

export default function Settings() {
  const currentUser = useCurrentUser()
  const { refreshProfile, workspaces } = useAuth()
  const { showToast } = useApp()
  const [name, setName] = useState(currentUser.name)
  const [role, setRole] = useState(currentUser.role)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notif, setNotif] = useState<Record<NotifKey, boolean>>(loadPrefs)
  const [params, setParams] = useSearchParams()
  const isAdmin = workspaces.some((w) => w.member_role === 'owner' || w.member_role === 'admin')
  type STab = 'profile' | 'notifications' | 'appearance' | 'shortcuts' | 'organization'
  const TABS: { id: STab; label: string }[] = [
    { id: 'profile', label: 'Profile' },
    { id: 'notifications', label: 'Notifications' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'shortcuts', label: 'Keyboard shortcuts' },
    ...(isAdmin ? [{ id: 'organization' as STab, label: 'Organization' }] : []),
  ]
  const tab = (TABS.find((t) => t.id === params.get('tab'))?.id ?? 'profile') as STab

  const dirty = name.trim() !== currentUser.name || role.trim() !== currentUser.role

  const onSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    setError(null)
    try {
      await api.updateMe({ name: name.trim(), role: role.trim() })
      refreshProfile()
      showToast('Profile saved')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const toggle = (key: NotifKey, value: boolean) => {
    setNotif((n) => {
      const next = { ...n, [key]: value }
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next))
      } catch {
        // storage unavailable: keep the change for this session only
      }
      return next
    })
  }

  return (
    <div className="page page-narrow">
      <PageHeader
        crumbs={[{ label: 'Settings' }]}
        icon="settings"
        title="Settings"
        tabs={TABS.map((t) => ({ ...t, onClick: () => setParams(t.id === 'profile' ? {} : { tab: t.id }, { replace: true }) }))}
        active={tab}
        sub={<p className="muted">Manage your profile and notifications.</p>}
      />

      {tab === 'profile' && (
      <form className="card settings-card" onSubmit={onSave}>
        <div className="settings-card-head">
          <h2>Profile</h2>
          <p className="muted small">This is how you appear to your team.</p>
        </div>

        <div className="profile-row">
          <Avatar user={{ ...currentUser, name: name || currentUser.name }} size={64} />
          <div>
            <div className="strong">{currentUser.name}</div>
            <p className="muted small">
              {workspaces.map((w) => `${w.name} (${w.member_role})`).join(' · ') || 'No workspace'}
            </p>
          </div>
        </div>

        {error && <p className="form-error">{error}</p>}

        <div className="form-grid">
          <label className="field">
            <span>Full name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
          </label>
          <label className="field">
            <span>Email</span>
            <input className="input" type="email" value={currentUser.email} readOnly disabled title="Your login email can't be changed here" />
          </label>
          <label className="field">
            <span>Job title</span>
            <input className="input" value={role} onChange={(e) => setRole(e.target.value)} maxLength={100} />
          </label>
        </div>

        <div className="settings-actions">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={!dirty || saving}
            onClick={() => {
              setName(currentUser.name)
              setRole(currentUser.role)
            }}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!dirty || saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
      )}

      {tab === 'appearance' && <Appearance />}
      {tab === 'shortcuts' && <Shortcuts />}
      {tab === 'organization' && (
        <section className="card settings-card">
          <div className="settings-card-head">
            <h2>Organization</h2>
            <p className="muted small">Members, invites, roles, projects and organization settings live in Admin.</p>
          </div>
          <div className="settings-links">
            <Link to="/admin" className="btn btn-secondary btn-sm">Organization settings</Link>
            <Link to="/admin?tab=invites" className="btn btn-secondary btn-sm">Invite people</Link>
            <Link to="/people?tab=roles" className="btn btn-secondary btn-sm">Roles & teams</Link>
            <Link to="/finance?tab=rates" className="btn btn-secondary btn-sm">Rates</Link>
            <Link to="/templates" className="btn btn-secondary btn-sm">Templates</Link>
          </div>
        </section>
      )}

      {tab === 'notifications' && (
      <section className="card settings-card">
        <div className="settings-card-head">
          <h2>Notifications</h2>
          <p className="muted small">Saved on this device.</p>
        </div>
        <ul className="toggle-list">
          {NOTIFICATION_OPTIONS.map((o) => (
            <li key={o.key}>
              <div>
                <div className="strong">{o.label}</div>
                <div className="muted small">{o.desc}</div>
              </div>
              <label className="switch">
                <input type="checkbox" checked={notif[o.key]} onChange={(e) => toggle(o.key, e.target.checked)} aria-label={o.label} />
                <span className="switch-track" />
              </label>
            </li>
          ))}
        </ul>
      </section>
      )}
    </div>
  )
}

const SHORTCUTS: { keys: string[]; what: string }[] = [
  { keys: ['Ctrl', 'K'], what: 'Search everything' },
  { keys: ['Ctrl', 'B'], what: 'Collapse or expand the sidebar' },
  { keys: ['S'], what: 'Jump to a project' },
  { keys: ['Esc'], what: 'Close a panel, menu or drawer' },
  { keys: ['Quick add', 'T'], what: 'New task' },
  { keys: ['Quick add', 'D'], what: 'New personal to-do' },
  { keys: ['Quick add', 'L'], what: 'Log time' },
  { keys: ['Quick add', 'M'], what: 'New milestone (managers)' },
  { keys: ['Quick add', 'P'], what: 'New project (managers)' },
  { keys: ['Quick add', 'E'], what: 'New meeting (managers)' },
  { keys: ['Quick add', 'N'], what: 'New chat message' },
]

function Shortcuts() {
  return (
    <section className="card settings-card">
      <div className="settings-card-head">
        <h2>Keyboard shortcuts</h2>
        <p className="muted small">Letter shortcuts don't fire while you're typing in a box.</p>
      </div>
      <ul className="shortcut-list">
        {SHORTCUTS.map((s) => (
          <li key={s.what}>
            <span>{s.what}</span>
            <span className="shortcut-keys">
              {s.keys.map((k) => (
                <kbd key={k} className="key-chip">
                  {k}
                </kbd>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

const THEMES: { id: ThemeChoice; label: string; icon: 'sun' | 'moon' | 'monitor'; desc: string }[] = [
  { id: 'light', label: 'Light', icon: 'sun', desc: 'Bright background' },
  { id: 'dark', label: 'Dark', icon: 'moon', desc: 'Easier on the eyes at night' },
  { id: 'system', label: 'System', icon: 'monitor', desc: 'Follow your device setting' },
]

/** Light / dark / system, saved on this device. */
function Appearance() {
  const { choice, setChoice } = useTheme()
  return (
    <section className="card settings-card">
      <div className="settings-card-head">
        <h2>Appearance</h2>
        <p className="muted small">Saved on this device.</p>
      </div>
      <div className="theme-options" role="radiogroup" aria-label="Theme">
        {THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={choice === t.id}
            className={`theme-option ${choice === t.id ? 'active' : ''}`}
            onClick={() => setChoice(t.id)}
          >
            <span className={`theme-preview theme-preview-${t.id}`}>
              <Icon name={t.icon} size={18} />
            </span>
            <span className="strong">{t.label}</span>
            <span className="muted small">{t.desc}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
