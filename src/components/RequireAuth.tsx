import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { signups } from '../lib/signups'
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
