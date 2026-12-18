import { useState, type FormEvent, type ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { errorMessage } from '../lib/api'
import { notifyAdminOfSignup, signups } from '../lib/signups'
import { useApi } from '../lib/useApi'
import CreateOrganization from '../pages/CreateOrganization'
import { useAuth } from '../store/useApp'
import { formatLongDate } from '../utils/format'
import Icon from './Icon'
import { FullPageLoader } from './States'

/**
 * Shows the app only to signed-in users; everyone else goes to /login.
 * Invited people finish their account on /welcome first; people without an organization create one.
 */
export default function RequireAuth({ children }: { children: ReactNode }) {
  const { status, profileError, refreshProfile, signOut, needsWelcome, workspaces, user } = useAuth()

  if (status === 'loading') return <FullPageLoader label="Loading your workspace…" />
  if (status === 'signed_out') return <Navigate to="/login" replace />
  if (status === 'needs_access') return <RequestAccess />
  if (status === 'error') {
    return (
      <div className="full-page-state">
        <span className="state-icon state-icon-error">
          <Icon name="alert" size={24} />
        </span>
        <h1 className="full-page-title">We couldn't load your account</h1>
        <p className="muted">{profileError}</p>
        <div className="full-page-actions">
          <button type="button" className="btn btn-primary" onClick={refreshProfile}>
            Try again
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => void signOut()}>
            Log out
          </button>
        </div>
      </div>
    )
  }
  if (needsWelcome) return <Navigate to="/welcome" replace />
  // Sign-ups wait for the website admin (migration 026).
  if (user && user.approval !== 'approved') return <AwaitingApproval />
  if (workspaces.length === 0) {
    // Only the website admin creates organizations; everyone else waits to be added to one.
    if (user?.isSiteAdmin) return <CreateOrganization />
    return (
      <AccountState
        icon="users"
        title="You're not in an organization yet"
        text="Your account is ready. The admin still has to add you to an organization; once they do, refresh this page."
      />
    )
  }
  return <>{children}</>
}

function AccountState({ icon, title, text, children }: { icon: 'clock' | 'users' | 'x'; title: string; text: string; children?: ReactNode }) {
  const { refreshProfile, signOut, user } = useAuth()
  return (
    <div className="full-page-state">
      <span className="state-icon">
        <Icon name={icon} size={24} />
      </span>
      <h1 className="full-page-title">{title}</h1>
      <p className="muted">{text}</p>
      {children}
      <div className="full-page-actions">
        <button type="button" className="btn btn-secondary" onClick={refreshProfile}>
          Check again
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => void signOut()}>
          Log out
        </button>
      </div>
      {user && <p className="muted small">Signed in as {user.email}</p>}
    </div>
  )
}

/**
 * Signed in with an account made in another project on the shared Supabase (so "Sign up" said
 * "already registered" and no request was ever made). The same details as the sign-up form go to
 * the admin, then the person waits for approval like any other sign-up.
 */
function RequestAccess() {
  const { session, refreshProfile, signOut } = useAuth()
  const meta = session?.user.user_metadata ?? {}
  const [name, setName] = useState(String(meta.name ?? meta.full_name ?? ''))
  const [jobTitle, setJobTitle] = useState(String(meta.job_title ?? ''))
  const [phone, setPhone] = useState(String(meta.phone ?? ''))
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSending(true)
    setError(null)
    try {
      await signups.requestAccess({ name, jobTitle, phone, message })
      if (session) await notifyAdminOfSignup(session.access_token)
      refreshProfile() // the profile now exists: the app shows "Waiting for the admin's approval"
    } catch (err) {
      setError(errorMessage(err))
      setSending(false)
    }
  }

  return (
    <div className="full-page-state">
      <span className="state-icon">
        <Icon name="users" size={24} />
      </span>
      <h1 className="full-page-title">Request access to WorkCUE</h1>
      <p className="muted">
        You're signed in with an account you already use on our platform, but it isn't in WorkCUE yet. Send a request and the admin will review it.
      </p>
      <form onSubmit={onSubmit} className="request-access-form">
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <label className="field">
          <span>Full name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={120} required />
        </label>
        <label className="field">
          <span>Job title</span>
          <input className="input" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="e.g. Designer" autoComplete="organization-title" maxLength={120} required />
        </label>
        <label className="field">
          <span>Phone (optional)</span>
          <input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" maxLength={40} />
        </label>
        <label className="field">
          <span>Message for the admin (optional)</span>
          <textarea className="input textarea" rows={2} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Which team you're joining, who asked you to sign up" maxLength={1000} />
        </label>
        <div className="full-page-actions">
          <button type="submit" className="btn btn-primary" disabled={sending}>
            {sending ? 'Sending…' : 'Send request'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => void signOut()}>
            Log out
          </button>
        </div>
      </form>
      {session?.user.email && <p className="muted small">Signed in as {session.user.email}</p>}
    </div>
  )
}

/** Signed up, and the admin hasn't approved (or has rejected) the request yet. */
function AwaitingApproval() {
  const { user } = useAuth()
  const req = useApi(() => signups.mine(), [])
  if (user?.approval === 'rejected') {
    return (
      <AccountState icon="x" title="Your request was not approved" text="The admin reviewed your sign-up and didn't approve it. If you think this is a mistake, contact them.">
        {req.data?.decision_note && <p className="form-info">Note from the admin: {req.data.decision_note}</p>}
      </AccountState>
    )
  }
  return (
    <AccountState
      icon="clock"
      title="Waiting for the admin's approval"
      text="Your request to join was sent to the admin. You'll get an email when they approve it, then you can log in and start working."
    >
      {req.data && <p className="muted small">Requested {formatLongDate(req.data.created_at)}</p>}
    </AccountState>
  )
}
