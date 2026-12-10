// Admin → Sign-up requests: the website admin reviews people who asked to join and approves
// (into an organization, with a role) or rejects them. Migration 026.
import { useState } from 'react'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { errorMessage } from '../lib/api'
import { NEEDS_026, signups, type SignupRequest } from '../lib/signups'
import { useApi } from '../lib/useApi'
import { useApp } from '../store/useApp'
import { formatDateTime, timeAgo } from '../utils/format'

type Filter = 'pending' | 'approved' | 'rejected'
const FILTER_LABEL: Record<Filter, string> = { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected' }

export default function SignupsTab({ defaultWorkspaceId }: { defaultWorkspaceId: string }) {
  const { showToast } = useApp()
  const list = useApi(() => signups.list(), [])
  const orgs = useApi(() => signups.organizations(), [])
  const [filter, setFilter] = useState<Filter>('pending')
  const [testing, setTesting] = useState(false)

  const sendTest = async () => {
    setTesting(true)
    try {
      const r = await signups.emailTest()
      showToast(`Test email sent to ${r.to ?? 'you'}`)
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setTesting(false)
    }
  }

  if (list.data === null) return <div className="card"><EmptyState icon="lock" title="Sign-up approval isn't set up yet" text={NEEDS_026} /></div>
  if (list.error && !list.data) return <div className="card"><ErrorState message={list.error} onRetry={list.reload} /></div>
  if (!list.data) return <div className="card"><LoadingState label="Loading sign-up requests…" /></div>

  const rows = list.data.filter((r) => r.status === filter)
  const count = (f: Filter) => list.data!.filter((r) => r.status === f).length
  return (
    <section className="signups">
      <div className="signups-bar">
        <div className="segmented" role="tablist" aria-label="Requests">
          {(Object.keys(FILTER_LABEL) as Filter[]).map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
              {FILTER_LABEL[f]} <span className="seg-count">{count(f)}</span>
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void sendTest()} disabled={testing} title="Checks that emails can be sent from this website">
          <Icon name="mail" size={15} /> {testing ? 'Sending…' : 'Send a test email'}
        </button>
      </div>
      {rows.length === 0 ? (
        <div className="card">
          <EmptyState icon="users" title={filter === 'pending' ? 'No one is waiting' : `No ${FILTER_LABEL[filter].toLowerCase()} requests`} text={filter === 'pending' ? 'New sign-ups show up here, and you get a notification for each one.' : undefined} />
        </div>
      ) : (
        <ul className="signup-list">
          {rows.map((r) => (
            <SignupRow key={r.user_id} r={r} orgs={orgs.data ?? []} defaultWorkspaceId={defaultWorkspaceId} onDone={list.reload} />
          ))}
        </ul>
      )}
    </section>
  )
}

function SignupRow({ r, orgs, defaultWorkspaceId, onDone }: { r: SignupRequest; orgs: { id: string; name: string }[]; defaultWorkspaceId: string; onDone: () => void }) {
  const { showToast } = useApp()
  // The organization list can arrive after this row: fall back to the default until one is picked.
  const [picked, setWorkspaceId] = useState('')
  const workspaceId = picked || (orgs.some((o) => o.id === defaultWorkspaceId) ? defaultWorkspaceId : (orgs[0]?.id ?? ''))
  const [role, setRole] = useState<'member' | 'manager'>('member')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [reviewing, setReviewing] = useState(r.status === 'pending')
  const org = orgs.find((o) => o.id === r.workspace_id)

  const decide = async (approve: boolean) => {
    if (approve && !workspaceId) return showToast('Pick the organization first.', 'error')
    setBusy(true)
    try {
      await signups.decide(r.user_id, approve, { workspaceId, role, note: note.trim() })
      let mail = ''
      try {
        const sent = await signups.emailDecision(r.user_id)
        mail = sent.sent ? ' · email sent' : ''
      } catch (err) {
        mail = ` · email not sent: ${errorMessage(err)}`
      }
      showToast(`${approve ? `${r.name || r.email} approved` : 'Request rejected'}${mail}`, mail.includes('not sent') ? 'error' : undefined)
      onDone()
    } catch (err) {
      showToast(errorMessage(err), 'error')
      setBusy(false)
    }
  }

  return (
    <li className="card signup">
      <div className="signup-who">
        <Avatar user={{ name: r.name || r.email, avatar_color: '#64697d' }} size={36} />
        <div className="signup-main">
          <strong>{r.name || r.email}</strong>
          <span className="muted small">
            <a href={`mailto:${r.email}`}>{r.email}</a>
            {r.phone && <> · {r.phone}</>}
          </span>
        </div>
        <span className="muted small signup-when" title={formatDateTime(r.created_at)}>
          {timeAgo(r.created_at)}
        </span>
      </div>
      <dl className="signup-facts">
        <div>
          <dt>Job title</dt>
          <dd>{r.job_title || '—'}</dd>
        </div>
        {r.message && (
          <div className="signup-message">
            <dt>Message</dt>
            <dd>{r.message}</dd>
          </div>
        )}
        {r.status !== 'pending' && (
          <div>
            <dt>{r.status === 'approved' ? 'Approved' : 'Rejected'}</dt>
            <dd>
              {r.decided_at ? formatDateTime(r.decided_at) : '—'}
              {org && ` · ${org.name}`}
            </dd>
          </div>
        )}
        {r.decision_note && (
          <div className="signup-message">
            <dt>Note</dt>
            <dd>{r.decision_note}</dd>
          </div>
        )}
      </dl>
      {r.status !== 'approved' &&
        (reviewing ? (
          <div className="signup-decide">
            <label className="field">
              <span>Organization</span>
              <select className="input input-sm" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Role</span>
              <select className="input input-sm" value={role} onChange={(e) => setRole(e.target.value as 'member' | 'manager')}>
                <option value="member">Member</option>
                <option value="manager">Manager</option>
              </select>
            </label>
            <label className="field signup-note">
              <span>Note in the email (optional)</span>
              <input className="input input-sm" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Welcome to the design team" />
            </label>
            <div className="signup-actions">
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy || r.status === 'rejected'} onClick={() => void decide(false)}>
                Reject
              </button>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || !workspaceId} onClick={() => void decide(true)}>
                {busy ? 'Saving…' : 'Approve'}
              </button>
            </div>
          </div>
        ) : (
          <div className="signup-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReviewing(true)}>
              Review again
            </button>
          </div>
        ))}
    </li>
  )
}
