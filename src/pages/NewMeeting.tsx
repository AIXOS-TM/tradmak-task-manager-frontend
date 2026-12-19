import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { ErrorState, LoadingState } from '../components/States'
import { api, errorMessage } from '../lib/api'
import { AiNotConfigured, meetingImport, readTranscriptFile, type DraftItem, type MeetingDraftRow, type SuggestedItem } from '../lib/meetingImport'
import { usePermissions } from '../lib/permissions'
import type { Priority } from '../lib/types'
import { useApi } from '../lib/useApi'
import { useApp, useCurrentUser } from '../store/useApp'
import { PRIORITY_LABELS, PRIORITY_ORDER } from '../utils/labels'
import { NoAccess } from './Clients'
import '../styles/meetings.css'

interface Row extends DraftItem {
  key: number
  owner_name: string
  speaker_name: string
  /** Came from the AI (shows the quote and how sure it was) or was added by hand. */
  fromAi: boolean
}

let nextKey = 1

/** A date as the value of an <input type="datetime-local"> (local time, minutes). */
function toLocalInput(d: Date): string {
  const copy = new Date(d)
  copy.setSeconds(0, 0)
  return new Date(copy.getTime() - copy.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
const nowLocal = () => toLocalInput(new Date())

function blankRow(projectId: string | null): Row {
  return {
    key: nextKey++,
    title: '',
    description: '',
    assignee_id: null,
    speaker_id: null,
    quote: '',
    timestamp: '',
    confidence: 1,
    note: '',
    project_id: projectId,
    priority: 'medium',
    due_date: null,
    owner_name: '',
    speaker_name: '',
    fromAi: false,
  }
}

function fromSuggestion(s: SuggestedItem, projectId: string | null): Row {
  return { ...s, key: nextKey++, project_id: projectId, fromAi: true }
}

/**
 * /meetings/new — paste (or upload) a meeting transcript, let AI find the action items,
 * review them, then save: items with an owner become tasks, the rest wait in review.
 */
export default function NewMeeting() {
  const { projectWorkspaces } = usePermissions()
  const draftId = useSearchParams()[0].get('draft')
  if (projectWorkspaces.length === 0) return <NoAccess what="adding meetings" />
  if (draftId) return <DraftLoader key={draftId} id={draftId} />
  return <NewMeetingForm />
}

/** /meetings/new?draft=<id> — a meeting Fathom sent in. Waits while the AI is still reading it. */
function DraftLoader({ id }: { id: string }) {
  const draft = useApi(() => meetingImport.draft(id), [id])
  const reload = draft.reload
  const pending = draft.data?.ai_status === 'pending'
  useEffect(() => {
    if (!pending) return
    const timer = setInterval(reload, 4000)
    return () => clearInterval(timer)
  }, [pending, reload])

  const back = (
    <Link to="/meetings" className="back-link">
      <Icon name="chevronLeft" size={16} /> Meetings
    </Link>
  )
  if (draft.error && draft.data === undefined) {
    return (
      <div className="page new-meeting">
        {back}
        <div className="card">
          <ErrorState message={draft.error} onRetry={reload} />
        </div>
      </div>
    )
  }
  if (draft.data === undefined) {
    return (
      <div className="page new-meeting">
        {back}
        <div className="card">
          <LoadingState label="Loading the meeting…" />
        </div>
      </div>
    )
  }
  if (draft.data === null) {
    return (
      <div className="page new-meeting">
        {back}
        <div className="card nm-card">
          <h2>Already handled</h2>
          <p className="muted">This meeting was already saved or removed. You'll find saved meetings in the list.</p>
          <Link to="/meetings" className="btn btn-primary">
            Go to meetings
          </Link>
        </div>
      </div>
    )
  }
  if (pending) {
    return (
      <div className="page new-meeting">
        {back}
        <div className="card nm-card nm-pending">
          <LoadingState label={`AI is reading “${draft.data.title}”…`} />
          <p className="muted small">Fathom sent this meeting a moment ago. The action items will show here by themselves, usually within a minute.</p>
        </div>
      </div>
    )
  }
  return <NewMeetingForm draft={draft.data} />
}

function NewMeetingForm({ draft }: { draft?: MeetingDraftRow }) {
  const navigate = useNavigate()
  const currentUser = useCurrentUser()
  const { showToast, invalidate } = useApp()
  const { projectWorkspaces } = usePermissions()

  // A Fathom draft opens straight on the review step with the AI's suggestions filled in.
  const fromDraft = !!draft && (draft.ai_status === 'done' || draft.items.length > 0)
  const [step, setStep] = useState<'details' | 'review'>(fromDraft ? 'review' : 'details')
  const [workspaceId, setWorkspaceId] = useState(draft?.workspace_id ?? projectWorkspaces[0].id)
  const [title, setTitle] = useState(draft?.title ?? '')
  const [startedAt, setStartedAt] = useState(() => (draft ? toLocalInput(new Date(draft.started_at)) : nowLocal()))
  const [duration, setDuration] = useState(draft?.duration_min ? String(draft.duration_min) : '')
  const [projectId, setProjectId] = useState('')
  const [attendees, setAttendees] = useState<Set<string>>(() => new Set(draft ? [...draft.attendee_ids, ...draft.items.flatMap((i) => [i.assignee_id, i.speaker_id]).filter((x): x is string => !!x)] : [currentUser.id]))
  const [transcript, setTranscript] = useState(draft?.transcript ?? '')
  const [summary, setSummary] = useState(draft?.summary ?? '')
  const [rows, setRows] = useState<Row[]>(() => (draft ? draft.items.map((s) => fromSuggestion(s, null)) : []))
  const [aiUsed, setAiUsed] = useState(fromDraft)
  const [busy, setBusy] = useState<'reading' | 'extracting' | 'saving' | 'discarding' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(() =>
    !draft
      ? null
      : draft.ai_status === 'failed'
        ? `The AI couldn't read this meeting${draft.ai_error ? `: ${draft.ai_error}` : '.'} Try "Find action items with AI" again, or add the items yourself.`
        : draft.items.length === 0
          ? "The AI didn't find any action items in this meeting. You can add them yourself below."
          : null,
  )
  const saved = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const members = useApi(() => api.users(workspaceId), [workspaceId])
  const projects = useApi(() => api.projects(), [], true, { cache: 'projects' })
  const people = useMemo(() => (members.data ?? []).filter((m) => m.status !== 'deactivated').sort((a, b) => a.name.localeCompare(b.name)), [members.data])
  const workspaceProjects = useMemo(
    () => (projects.data ?? []).filter((p) => p.workspace_id === workspaceId && !p.archived).sort((a, b) => a.name.localeCompare(b.name)),
    [projects.data, workspaceId],
  )

  // Don't lose a pasted transcript by closing the tab. (A Fathom draft stays saved until it's reviewed.)
  const dirty = !draft && (transcript.trim() !== '' || rows.length > 0)
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      if (saved.current) return
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const changeWorkspace = (id: string) => {
    setWorkspaceId(id)
    setProjectId('')
    setAttendees(new Set([currentUser.id]))
    setRows((r) => r.map((row) => ({ ...row, assignee_id: null, speaker_id: null, project_id: null })))
  }

  const toggleAttendee = (id: string) =>
    setAttendees((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const onFile = async (file: File | undefined) => {
    if (!file) return
    setBusy('reading')
    setError(null)
    try {
      const textFromFile = await readTranscriptFile(file)
      if (!textFromFile) throw new Error('That file is empty.')
      setTranscript(textFromFile)
      if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim())
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const checkDetails = (): boolean => {
    if (!title.trim()) {
      setError('Give the meeting a title.')
      return false
    }
    if (!startedAt || Number.isNaN(new Date(startedAt).getTime())) {
      setError('Pick when the meeting happened.')
      return false
    }
    const minutes = duration.trim() ? Number(duration) : 0
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) {
      setError('Duration should be a number of minutes (0–1440).')
      return false
    }
    return true
  }

  const extract = async (e?: FormEvent) => {
    e?.preventDefault()
    setError(null)
    setNotice(null)
    if (!checkDetails()) return
    if (transcript.trim().length < 20) {
      setError('Paste the meeting transcript first (or upload the file).')
      return
    }
    setBusy('extracting')
    try {
      const result = await meetingImport.extractActionItems({
        workspace_id: workspaceId,
        transcript,
        title: title.trim(),
        meeting_date: startedAt.slice(0, 10),
      })
      setSummary(result.summary)
      setRows(result.items.map((s) => fromSuggestion(s, projectId || null)))
      setAiUsed(true)
      // People the AI saw speaking count as attendees.
      setAttendees((prev) => {
        const next = new Set(prev)
        for (const s of result.items) {
          if (s.speaker_id) next.add(s.speaker_id)
          if (s.assignee_id) next.add(s.assignee_id)
        }
        return next
      })
      if (result.items.length === 0) setNotice("The AI didn't find any action items. You can add them yourself below.")
      setStep('review')
    } catch (err) {
      if (err instanceof AiNotConfigured) {
        setNotice(`${err.message}`)
        startManual()
      } else {
        setError(errorMessage(err))
      }
    } finally {
      setBusy(null)
    }
  }

  const startManual = () => {
    setError(null)
    if (!checkDetails()) return
    setAiUsed(false)
    setRows((r) => (r.length ? r : [blankRow(projectId || null)]))
    setStep('review')
  }

  const update = (key: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const remove = (key: number) => setRows((all) => all.filter((r) => r.key !== key))

  const toAssign = rows.filter((r) => r.assignee_id).length
  const toReview = rows.length - toAssign

  const save = async () => {
    setError(null)
    if (!checkDetails()) {
      setStep('details')
      return
    }
    if (rows.some((r) => !r.title.trim())) {
      setError('Every action item needs a title (or remove the empty ones).')
      return
    }
    if (rows.some((r) => r.due_date && !/^\d{4}-\d{2}-\d{2}$/.test(r.due_date))) {
      setError('One of the due dates is not a valid date.')
      return
    }
    setBusy('saving')
    try {
      const fields = {
        title: title.trim(),
        started_at: new Date(startedAt).toISOString(),
        duration_min: duration.trim() ? Math.round(Number(duration)) : 0,
        project_id: projectId || null,
        attendee_ids: [...attendees],
        summary: summary.trim(),
        transcript: transcript.trim(),
      }
      const items = rows.map((r) => ({
          title: r.title.trim(),
          description: r.description.trim(),
          assignee_id: r.assignee_id,
          speaker_id: r.speaker_id,
          quote: r.quote,
          timestamp: r.timestamp,
          confidence: r.fromAi ? r.confidence : 1,
          note: r.assignee_id ? '' : r.note || 'Nobody was picked for this yet.',
          project_id: r.project_id,
          priority: r.priority,
          due_date: r.due_date || null,
        }))
      const id = draft ? await meetingImport.publishDraft(draft.id, fields, items) : await meetingImport.saveMeeting({ workspace_id: workspaceId, ...fields }, items)
      saved.current = true
      invalidate()
      showToast(
        rows.length === 0
          ? 'Meeting saved'
          : `Meeting saved · ${toAssign} task${toAssign === 1 ? '' : 's'} created${toReview ? ` · ${toReview} to review` : ''}`,
      )
      navigate(`/meetings/${id}`)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(null)
    }
  }

  const discard = async () => {
    if (!draft || !window.confirm(`Remove "${draft.title}" without saving it? No tasks will be created. The recording stays in Fathom.`)) return
    setBusy('discarding')
    try {
      await meetingImport.discardDraft(draft.id)
      invalidate()
      showToast('Meeting removed')
      navigate('/meetings')
    } catch (err) {
      setError(errorMessage(err))
      setBusy(null)
    }
  }

  const workspaceName = projectWorkspaces.find((w) => w.id === workspaceId)?.name

  return (
    <div className="page new-meeting">
      <Link to="/meetings" className="back-link">
        <Icon name="chevronLeft" size={16} /> Meetings
      </Link>
      <div className="page-header">
        <div>
          <h1>{draft ? 'Review a meeting from Fathom' : 'Add a meeting'}</h1>
          <p className="muted">
            {draft
              ? 'Fathom recorded this meeting and AI found the action items. Check who does what, fix anything, then save: tasks go to the people you picked.'
              : 'Paste the transcript from Fathom, Meetily or any recorder. AI finds who agreed to do what, you check it, and the tasks are created.'}
          </p>
        </div>
        {draft && (
          <div className="page-header-actions">
            {draft.external_url && (
              <a className="btn btn-ghost" href={draft.external_url} target="_blank" rel="noreferrer">
                <Icon name="play" size={15} /> Watch in Fathom
              </a>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => void discard()} disabled={busy !== null}>
              <Icon name="trash" size={15} /> {busy === 'discarding' ? 'Removing…' : 'Discard'}
            </button>
          </div>
        )}
      </div>

      <ol className="nm-steps" aria-label="Steps">
        <li className={step === 'details' ? 'active' : 'done'}>
          <span>1</span> Meeting &amp; transcript
        </li>
        <li className={step === 'review' ? 'active' : ''}>
          <span>2</span> Review action items
        </li>
      </ol>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p className="form-info">{notice}</p>}

      {step === 'details' ? (
        <form className="card nm-card" onSubmit={extract}>
          {projectWorkspaces.length > 1 && (
            <label className="field">
              <span>Organization</span>
              <select id="nm-workspace" className="input" value={workspaceId} onChange={(e) => changeWorkspace(e.target.value)} disabled={!!draft}>
                {projectWorkspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="field">
            <span>Title</span>
            <input id="nm-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Weekly sales sync" maxLength={200} required autoFocus />
          </label>

          <div className="modal-row modal-row-even nm-row-3">
            <label className="field">
              <span>When</span>
              <input id="nm-when" className="input" type="datetime-local" value={startedAt} onChange={(e) => setStartedAt(e.target.value)} required />
            </label>
            <label className="field">
              <span>Duration (minutes)</span>
              <input id="nm-duration" className="input" type="number" min={0} max={1440} inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="e.g. 45" />
            </label>
            <label className="field">
              <span>Project (optional)</span>
              <select id="nm-project" className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">No project</option>
                {workspaceProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="field">
            <span>Who was there</span>
            {members.error ? (
              <small className="text-danger">{members.error}</small>
            ) : !members.data ? (
              <small className="muted">Loading team…</small>
            ) : (
              <div className="nm-people" role="group" aria-label="Attendees">
                {people.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`nm-person ${attendees.has(m.id) ? 'on' : ''}`}
                    aria-pressed={attendees.has(m.id)}
                    onClick={() => toggleAttendee(m.id)}
                  >
                    {attendees.has(m.id) && <Icon name="check" size={12} />}
                    {m.name}
                    {m.id === currentUser.id ? ' (you)' : ''}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="field">
            <div className="nm-transcript-head">
              <span>Transcript</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileInput.current?.click()} disabled={busy !== null}>
                <Icon name="paperclip" size={14} /> {busy === 'reading' ? 'Reading…' : 'Upload file'}
              </button>
              <input
                ref={fileInput}
                type="file"
                hidden
                accept=".txt,.md,.srt,.vtt,.json,text/plain,text/markdown,application/json"
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
            </div>
            <textarea
              id="nm-transcript"
              className="input textarea nm-transcript"
              rows={14}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder={'Paste the transcript here, for example:\n[00:12:48] Ali: I’ll send the revised proposal to the client by Friday.\n[00:13:05] Sara: Great, and I’ll book the review call for Monday.'}
              spellCheck={false}
            />
            <small className="muted">
              {transcript.length.toLocaleString('en-US')} characters · .txt, .md, .srt, .vtt or .json · the transcript is saved with the meeting so everyone in {workspaceName ?? 'the organization'} can read it.
            </small>
          </div>

          <div className="nm-actions">
            <button type="button" className="btn btn-ghost" onClick={startManual} disabled={busy !== null}>
              Skip AI, add items myself
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy !== null}>
              <Icon name="sparkles" size={16} /> {busy === 'extracting' ? 'Reading the transcript…' : 'Find action items with AI'}
            </button>
          </div>
          {busy === 'extracting' && <p className="muted small nm-wait">This usually takes 10–40 seconds for an hour-long meeting.</p>}
        </form>
      ) : (
        <div className="nm-review">
          <div className="card nm-card">
            <div className="nm-review-meta">
              <div>
                <strong>{title}</strong>
                <div className="muted small">
                  {new Date(startedAt).toLocaleString()} {duration ? `· ${duration} min` : ''} · {attendees.size} {attendees.size === 1 ? 'person' : 'people'}
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStep('details')} disabled={busy !== null}>
                <Icon name="edit" size={14} /> Edit details
              </button>
            </div>
            <label className="field">
              <span>{aiUsed ? 'Summary (written by AI — edit freely)' : 'Summary (optional)'}</span>
              <textarea id="nm-summary" className="input textarea" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={5000} placeholder="What was decided in this meeting?" />
            </label>
          </div>

          <div className="action-items-head">
            <h3>
              <Icon name="sparkles" size={16} /> Action items
            </h3>
            <span className="muted small">
              {rows.length} item{rows.length === 1 ? '' : 's'}
            </span>
          </div>

          {rows.length === 0 && <div className="card nm-empty muted">No action items. Add one, or save the meeting without any.</div>}

          <ul className="nm-items">
            {rows.map((r, index) => (
              <ItemEditor
                key={r.key}
                row={r}
                index={index}
                people={people}
                projects={workspaceProjects}
                onChange={(patch) => update(r.key, patch)}
                onRemove={() => remove(r.key)}
              />
            ))}
          </ul>

          <button type="button" className="btn btn-secondary btn-sm nm-add" onClick={() => setRows((all) => [...all, blankRow(projectId || null)])}>
            <Icon name="plus" size={14} /> Add item
          </button>

          <div className="card nm-footer">
            <p className="small">
              <strong>{toAssign}</strong> task{toAssign === 1 ? '' : 's'} will be created and assigned
              {toReview > 0 && (
                <>
                  {' '}
                  · <strong>{toReview}</strong> without an owner will wait in review
                </>
              )}
              .
            </p>
            <div className="nm-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setStep('details')} disabled={busy !== null}>
                Back
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy !== null}>
                {busy === 'saving' ? 'Saving…' : 'Save meeting'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

interface EditorProps {
  row: Row
  index: number
  people: { id: string; name: string }[]
  projects: { id: string; name: string }[]
  onChange: (patch: Partial<Row>) => void
  onRemove: () => void
}

function ItemEditor({ row, index, people, projects, onChange, onRemove }: EditorProps) {
  const pct = Math.round(row.confidence * 100)
  const id = `nm-item-${row.key}`
  const speaker = people.find((p) => p.id === row.speaker_id)?.name ?? row.speaker_name
  return (
    <li className={`card nm-item ${row.assignee_id ? '' : 'needs-review'}`}>
      <div className="nm-item-top">
        <label className="field nm-item-title">
          <span className="sr-only">Title of item {index + 1}</span>
          <input id={`${id}-title`} className="input" value={row.title} onChange={(e) => onChange({ title: e.target.value })} placeholder="What needs to be done?" maxLength={200} />
        </label>
        {row.fromAi && (
          <span className={`confidence ${row.confidence < 0.7 ? 'low' : ''}`} title="How sure the AI is about this item">
            <span className="confidence-bar">
              <span style={{ width: `${pct}%` }} />
            </span>
            <span className="small">{pct}% sure</span>
          </span>
        )}
        <button type="button" className="icon-btn" onClick={onRemove} aria-label={`Remove item ${index + 1}`} title="Remove">
          <Icon name="trash" size={16} />
        </button>
      </div>

      <div className="nm-item-grid">
        <label className="field">
          <span>Assign to</span>
          <select id={`${id}-assignee`} className="input" value={row.assignee_id ?? ''} onChange={(e) => onChange({ assignee_id: e.target.value || null })}>
            <option value="">{row.assignee_id && people.length === 0 ? 'Loading team…' : 'Nobody yet (review later)'}</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {!row.assignee_id && row.owner_name && <small className="muted">Said in the meeting: “{row.owner_name}”</small>}
        </label>
        <label className="field">
          <span>Due date</span>
          <input id={`${id}-due`} className="input" type="date" value={row.due_date ?? ''} onChange={(e) => onChange({ due_date: e.target.value || null })} />
        </label>
        <label className="field">
          <span>Priority</span>
          <select id={`${id}-priority`} className="input" value={row.priority} onChange={(e) => onChange({ priority: e.target.value as Priority })}>
            {PRIORITY_ORDER.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Project</span>
          <select id={`${id}-project`} className="input" value={row.project_id ?? ''} onChange={(e) => onChange({ project_id: e.target.value || null })}>
            <option value="">No project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="field">
        <span>Details</span>
        <textarea id={`${id}-desc`} className="input textarea" rows={2} value={row.description} onChange={(e) => onChange({ description: e.target.value })} placeholder="Optional context" />
      </label>

      {row.quote && (
        <blockquote className="quote">
          “{row.quote}”
          <cite>
            {speaker || 'Unknown speaker'}
            {row.timestamp && ` · at ${row.timestamp}`}
          </cite>
        </blockquote>
      )}
      {!row.assignee_id && row.note && <div className="review-reason small">{row.note}</div>}
    </li>
  )
}
