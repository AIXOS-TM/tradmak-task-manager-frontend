import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Avatar, { AvatarStack } from '../components/Avatar'
import PasswordInput from '../components/PasswordInput'
import { DueDate, StatusBadge } from '../components/Badges'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { api, errorMessage } from '../lib/api'
import { meetingImport, type DraftListItem, type FathomConnection } from '../lib/meetingImport'
import { usePermissions } from '../lib/permissions'
import type { ActionItem, MeetingDetail, Member } from '../lib/types'
import { useApi } from '../lib/useApi'
import { useApp } from '../store/useApp'
import { formatDateTime } from '../utils/format'
import '../styles/meetings.css'

export default function Meetings() {
  const { meetingId } = useParams()
  const meetings = useApi(() => api.meetings(), [], true, { cache: 'meetings', persist: true })
  const canAdd = usePermissions().projectWorkspaces.length > 0
  const addButton = canAdd ? (
    <Link to="/meetings/new" className="btn btn-primary" data-tour="add-meeting">
      <Icon name="plus" size={16} /> Add meeting
    </Link>
  ) : null

  const drafts = useApi(() => meetingImport.drafts(), [], canAdd, { cache: 'meeting-drafts' })
  const [showFathom, setShowFathom] = useState(false)

  const list = meetings.data ?? []
  // No id in the URL: show the newest meeting (desktop) or just the list (mobile).
  const selectedId = meetingId ?? list[0]?.id
  const waiting = drafts.data ?? []

  return (
    <div className="page">
      <PageHeader
        crumbs={[{ label: 'Meetings' }]}
        icon="mic"
        title="Meetings"
        right={
          addButton && (
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setShowFathom(true)} data-tour="fathom">
              <Icon name="mic" size={16} /> Fathom
            </button>
            {addButton}
          </>
          )
        }
        sub={<p className="muted">AI turns what people commit to in a meeting into tasks. Connect Fathom and meetings arrive by themselves.</p>}
      />

      {waiting.length > 0 && <DraftList drafts={waiting} />}
      {showFathom && <FathomModal onClose={() => setShowFathom(false)} />}

      {meetings.error && !meetings.data ? (
        <div className="card">
          <ErrorState message={meetings.error} onRetry={meetings.reload} />
        </div>
      ) : !meetings.data ? (
        <div className="card">
          <LoadingState label="Loading meetings…" />
        </div>
      ) : list.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="mic"
            title="No meetings yet"
            text={canAdd ? 'Record a meeting with Meetily, then add its transcript here. AI finds the action items for you.' : 'Meetings and the action items AI finds in them will appear here.'}
            action={addButton}
          />
        </div>
      ) : (
        <div className={`meetings-layout ${meetingId ? 'has-selection' : ''}`}>
          <section className="meeting-list" aria-label="Recent meetings">
            {list.map((m) => (
              <Link key={m.id} to={`/meetings/${m.id}`} className={`card meeting-item ${selectedId === m.id ? 'active' : ''}`}>
                <div className="meeting-item-top">
                  <span className="meeting-icon">
                    <Icon name="mic" size={16} />
                  </span>
                  <div className="meeting-item-body">
                    <h2>{m.title}</h2>
                    <div className="muted small">
                      {formatDateTime(m.started_at)} · {m.duration_min} min
                    </div>
                  </div>
                </div>
                <div className="meeting-item-foot">
                  <AvatarStack users={m.attendees} max={4} size={22} />
                  <span className="meeting-item-tags">
                    {m.project && (
                      <span className="chip chip-sm">
                        <span className="dot" style={{ background: m.project.color }} />
                        {m.project.name}
                      </span>
                    )}
                    <span className="chip chip-sm" title="Action items found by AI">
                      <Icon name="sparkles" size={12} /> {m.action_item_count}
                    </span>
                    {m.needs_review_count > 0 && <span className="chip chip-sm chip-warn">{m.needs_review_count} need review</span>}
                  </span>
                </div>
              </Link>
            ))}
          </section>

          {selectedId && <MeetingDetail key={selectedId} meetingId={selectedId} />}
        </div>
      )}
    </div>
  )
}

function MeetingDetail({ meetingId }: { meetingId: string }) {
  const meeting = useApi(() => api.meeting(meetingId), [meetingId], true, { cache: 'meeting' })

  if (meeting.error && !meeting.data) {
    return (
      <section className="meeting-detail">
        <Link to="/meetings" className="back-link">
          <Icon name="chevronLeft" size={16} /> All meetings
        </Link>
        <div className="card">
          <ErrorState message={meeting.error} onRetry={meeting.reload} />
        </div>
      </section>
    )
  }
  if (!meeting.data) {
    return (
      <section className="meeting-detail">
        <div className="card">
          <LoadingState label="Loading meeting…" />
        </div>
      </section>
    )
  }

  const m = meeting.data
  return <MeetingView m={m} />
}

function MeetingView({ m }: { m: MeetingDetail }) {
  const navigate = useNavigate()
  const { showToast, invalidate } = useApp()
  const manager = usePermissions().canManageWork(m.workspace_id)
  const [showTranscript, setShowTranscript] = useState(false)
  const transcript = useApi(() => meetingImport.transcript(m.id), [m.id], showTranscript)
  const [deleting, setDeleting] = useState(false)
  const people = useApi(() => api.users(m.workspace_id), [m.workspace_id], manager)

  const remove = async () => {
    if (!window.confirm(`Delete "${m.title}"? Its transcript and action items are removed. Tasks already created from it stay.`)) return
    setDeleting(true)
    try {
      await meetingImport.deleteMeeting(m.id)
      invalidate()
      showToast('Meeting deleted')
      navigate('/meetings')
    } catch (err) {
      showToast(errorMessage(err), 'error')
      setDeleting(false)
    }
  }

  return (
    <section className="meeting-detail" aria-label={m.title}>
      <Link to="/meetings" className="back-link">
        <Icon name="chevronLeft" size={16} /> All meetings
      </Link>

      <div className="card meeting-head">
        <div className="meeting-head-top">
          <h2>{m.title}</h2>
          <div className="meeting-head-actions">
            <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showTranscript} onClick={() => setShowTranscript((v) => !v)}>
              <Icon name="file" size={14} /> {showTranscript ? 'Hide transcript' : 'Transcript'}
            </button>
            {manager && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void remove()} disabled={deleting} aria-label="Delete meeting" title="Delete meeting">
                <Icon name="trash" size={14} />
              </button>
            )}
          </div>
        </div>
        <div className="meeting-meta">
          <span>
            <Icon name="calendar" size={14} /> {formatDateTime(m.started_at)}
          </span>
          {m.duration_min > 0 && (
            <span>
              <Icon name="clock" size={14} /> {m.duration_min} min
            </span>
          )}
          {m.project && (
            <Link to={`/projects/${m.project.id}`} className="chip">
              <span className="dot" style={{ background: m.project.color }} />
              {m.project.name}
            </Link>
          )}
        </div>
        {m.attendees.length > 0 && (
          <div className="attendees">
            {m.attendees.map((u) => (
              <span key={u.id} className="attendee">
                <Avatar user={u} size={24} />
                {u.name}
              </span>
            ))}
          </div>
        )}
        {showTranscript &&
          (transcript.error ? (
            <p className="text-danger small">{transcript.error}</p>
          ) : transcript.data === undefined || transcript.data === null ? (
            <p className="muted small">Loading transcript…</p>
          ) : transcript.data.trim() ? (
            <pre className="meeting-transcript">{transcript.data}</pre>
          ) : (
            <p className="muted small">No transcript was saved with this meeting.</p>
          ))}
        {m.summary && (
          <div className="ai-summary">
            <div className="ai-summary-label">
              <Icon name="sparkles" size={14} /> AI summary
            </div>
            <p>{m.summary}</p>
          </div>
        )}
      </div>

      <div className="action-items-head">
        <h3>
          <Icon name="sparkles" size={16} /> Action items found by AI
        </h3>
        <span className="muted small">{m.action_items.length} items</span>
      </div>

      {m.action_items.length === 0 ? (
        <div className="card">
          <EmptyState icon="sparkles" title="No action items" text="The AI didn't find any commitments in this meeting." compact />
        </div>
      ) : (
        <ul className="action-items">
          {m.action_items.map((a) => (
            <ActionItemCard key={a.id} item={a} workspaceId={m.workspace_id} people={people.data ?? []} />
          ))}
        </ul>
      )}
    </section>
  )
}

function ActionItemCard({ item, workspaceId, people }: { item: ActionItem; workspaceId: string; people: Member[] }) {
  const { openTask, showToast, invalidate } = useApp()
  const canIgnore = usePermissions().canManageWork(workspaceId)
  const [busy, setBusy] = useState(false)
  const [assignee, setAssignee] = useState('')

  const giveTo = async () => {
    const who = people.find((p) => p.id === assignee)
    if (!who) return
    setBusy(true)
    try {
      await meetingImport.assignActionItem(item.id, who.id)
      showToast(`"${item.suggested_title}" was assigned to ${who.name}`)
      invalidate()
    } catch (err) {
      showToast(errorMessage(err), 'error')
      setBusy(false)
    }
  }
  const task = item.task
  const title = task?.title ?? item.suggested_title
  const confidencePct = Math.round(item.confidence * 100)

  const resolve = async (action: 'assign' | 'ignore') => {
    setBusy(true)
    try {
      if (action === 'assign') {
        await api.assignActionItemToMe(item.id)
        showToast(`"${item.suggested_title}" was added to your tasks`)
      } else {
        await api.ignoreActionItem(item.id)
        showToast('Suggestion ignored')
      }
      invalidate()
    } catch (err) {
      showToast(errorMessage(err), 'error')
      setBusy(false)
    }
  }

  return (
    <li className={`card action-item ${item.status === 'needs_review' ? 'needs-review' : ''} ${item.status === 'ignored' ? 'is-ignored' : ''}`}>
      <div className="action-item-main">
        <div className="action-item-title">
          <span className="action-task">{title}</span>
          {task && <StatusBadge status={task.status} />}
        </div>

        <div className="action-assignee">
          <span className="muted small">Assigned to</span>
          {task?.assignee ? (
            <span className="with-avatar">
              <Avatar user={task.assignee} size={22} />
              <strong>{task.assignee.name}</strong>
            </span>
          ) : item.status === 'ignored' ? (
            <span className="muted">Ignored</span>
          ) : item.task_id ? (
            // A task exists but isn't visible to you (no project, and it isn't yours).
            <span className="muted">Task created</span>
          ) : (
            <span className="unassigned">
              <Icon name="alert" size={14} /> No clear owner
            </span>
          )}
          {task && <DueDate date={task.due_date} done={task.status === 'done'} />}
        </div>

        <blockquote className="quote">
          “{item.quote}”
          <cite>
            {item.speaker?.name ?? 'Unknown speaker'}
            {item.timestamp && ` · at ${item.timestamp}`}
          </cite>
        </blockquote>
        {item.status === 'needs_review' && item.ai_note && <div className="review-reason small">{item.ai_note}</div>}
      </div>

      <div className="action-item-side">
        <div className={`confidence ${item.confidence < 0.7 ? 'low' : ''}`} title="How sure the AI is about this item">
          <span className="confidence-bar">
            <span style={{ width: `${confidencePct}%` }} />
          </span>
          <span className="small">{confidencePct}% sure</span>
        </div>
        {task ? (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openTask(task.id)}>
            Open task <Icon name="arrowRight" size={14} />
          </button>
        ) : item.status === 'needs_review' ? (
          <div className="action-buttons">
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void resolve('assign')}>
              Assign to me
            </button>
            {canIgnore && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void resolve('ignore')}>
                Ignore
              </button>
            )}
            {canIgnore && people.length > 0 && (
              <span className="assign-other">
                <select className="input" aria-label="Assign to someone else" value={assignee} onChange={(e) => setAssignee(e.target.value)} disabled={busy}>
                  <option value="">Assign to…</option>
                  {people
                    .filter((p) => p.status !== 'deactivated')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
                {assignee && (
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void giveTo()}>
                    Assign
                  </button>
                )}
              </span>
            )}
          </div>
        ) : null}
      </div>
    </li>
  )
}

/** Meetings Fathom sent in that a manager still has to check. */
function DraftList({ drafts }: { drafts: DraftListItem[] }) {
  return (
    <section className="card draft-list" aria-labelledby="drafts-title">
      <header className="draft-list-head">
        <span className="meeting-icon">
          <Icon name="sparkles" size={16} />
        </span>
        <div>
          <h2 id="drafts-title">Waiting for your review</h2>
          <p className="muted small">Fathom recorded these. Check the action items and save to create the tasks.</p>
        </div>
      </header>
      <ul>
        {drafts.map((d) => (
          <li key={d.id}>
            <Link to={`/meetings/new?draft=${d.id}`} className="draft-row">
              <div className="draft-row-main">
                <strong className="truncate">{d.title}</strong>
                <span className="muted small">
                  {formatDateTime(d.started_at)}
                  {d.duration_min ? ` · ${d.duration_min} min` : ''}
                </span>
              </div>
              {d.ai_status === 'pending' ? (
                <span className="chip chip-sm">AI is reading…</span>
              ) : d.ai_status === 'failed' ? (
                <span className="chip chip-sm chip-warn">AI couldn't read it</span>
              ) : (
                <span className="chip chip-sm">
                  <Icon name="sparkles" size={12} /> {d.item_count} item{d.item_count === 1 ? '' : 's'}
                </span>
              )}
              <span className="btn btn-primary btn-sm">Review</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Connect / disconnect Fathom for one organization. */
function FathomModal({ onClose }: { onClose: () => void }) {
  const { projectWorkspaces } = usePermissions()
  const { showToast } = useApp()
  const connections = useApi(() => meetingImport.fathomConnections(), [])
  const [workspaceId, setWorkspaceId] = useState(projectWorkspaces[0]?.id ?? '')
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const notReady = connections.data === null
  const current: FathomConnection | undefined = connections.data?.find((c) => c.workspace_id === workspaceId)
  const wsName = (id: string) => projectWorkspaces.find((w) => w.id === id)?.name ?? 'this organization'

  const connect = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await meetingImport.connectFathom(workspaceId, apiKey.trim())
      setApiKey('')
      showToast('Fathom is connected')
      connections.reload()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const disconnect = async (c: FathomConnection) => {
    if (!window.confirm(`Stop getting meetings from Fathom in ${wsName(c.workspace_id)}? Meetings already here stay.`)) return
    setError(null)
    setBusy(true)
    try {
      await meetingImport.disconnectFathom(c.id)
      showToast('Fathom disconnected')
      connections.reload()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="modal-backdrop" onClick={() => !busy && onClose()} />
      <form className="modal fathom-modal" role="dialog" aria-modal="true" aria-labelledby="fathom-title" onSubmit={connect}>
        <header className="modal-header">
          <div>
            <h2 id="fathom-title">Meetings from Fathom</h2>
            <p className="muted small">After each recorded call, the transcript comes here by itself and AI finds the action items. You check them before any task is created.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" disabled={busy}>
            <Icon name="x" />
          </button>
        </header>

        <div className="modal-body">
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {connections.error && <p className="form-error">{connections.error}</p>}
          {notReady && <p className="form-info">This needs a database update first: run database/migrations/015_fathom.sql in the Supabase SQL Editor.</p>}

          {projectWorkspaces.length > 1 && (
            <label className="field">
              <span>Organization</span>
              <select id="fathom-workspace" className="input" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)} disabled={busy}>
                {projectWorkspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {!connections.data && !connections.error && !notReady ? (
            <LoadingState label="Checking…" />
          ) : current ? (
            <div className="fathom-status">
              <span className="fathom-dot" aria-hidden="true" />
              <div>
                <strong>Connected</strong>
                <div className="muted small">
                  Since {formatDateTime(current.created_at)}
                  {current.last_event_at ? ` · last meeting received ${formatDateTime(current.last_event_at)}` : ' · no meeting received yet'}
                </div>
                {current.last_error && <div className="text-danger small">{current.last_error}</div>}
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void disconnect(current)} disabled={busy}>
                Disconnect
              </button>
            </div>
          ) : (
            !notReady && (
              <>
                <ol className="fathom-steps">
                  <li>
                    Open{' '}
                    <a href="https://fathom.video/customize#api-access-header" target="_blank" rel="noreferrer">
                      Fathom → Settings → API Access
                    </a>{' '}
                    and click <strong>Generate API key</strong>.
                  </li>
                  <li>Copy the key and paste it below.</li>
                  <li>
                    Click <strong>Connect</strong>. From now on, meetings <em>you</em> record with Fathom show up here.
                  </li>
                </ol>
                <label className="field">
                  <span>Fathom API key</span>
                  <PasswordInput
                    id="fathom-key"
                    className="input"
                    autoComplete="off"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="Paste your Fathom API key"
                    disabled={busy}
                  />
                  <small className="muted">Used once to set up the connection. It is not saved.</small>
                </label>
              </>
            )
          )}
          <p className="muted small">
            Tip: ask people to say names when giving work (“Ali, ye tum Friday tak kar dena”). Fathom also tells us who spoke, so the AI picks the right person more often.
          </p>
        </div>

        <footer className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Close
          </button>
          {!current && !notReady && (
            <button type="submit" className="btn btn-primary" disabled={busy || apiKey.trim().length < 10}>
              {busy ? 'Connecting…' : 'Connect'}
            </button>
          )}
        </footer>
      </form>
    </>
  )
}
