// Project → Messages (024) and Project → People.
import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, errorMessage } from '../lib/api'
import { messages, NEEDS_024, type ProjectMessage } from '../lib/messages'
import { ROLE_LABELS } from '../lib/permissions'
import type { Member, Project } from '../lib/types'
import { useApi } from '../lib/useApi'
import { useApp, useCurrentUser } from '../store/useApp'
import { formatDateTime, timeAgo } from '../utils/format'
import Avatar from './Avatar'
import Icon from './Icon'
import { EmptyState, ErrorState, LoadingState } from './States'

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------
export function ProjectMessages({ project, manager }: { project: Project; manager: boolean }) {
  const { showToast } = useApp()
  const [params, setParams] = useSearchParams()
  const openId = params.get('message')
  const list = useApi(() => messages.list(project.id), [project.id])
  const [composing, setComposing] = useState(false)
  const [q, setQ] = useState('')
  const open = (id: string | null) => {
    const next = new URLSearchParams(params)
    if (id) next.set('message', id)
    else next.delete('message')
    setParams(next, { replace: true })
  }

  if (list.data === null) return <div className="card"><EmptyState icon="message" title="Messages aren't set up yet" text={NEEDS_024} /></div>
  if (list.error && !list.data) return <div className="card"><ErrorState message={list.error} onRetry={list.reload} /></div>
  if (!list.data) return <div className="card"><LoadingState label="Loading messages…" /></div>

  const current = list.data.find((m) => m.id === openId)
  if (current) return <MessageThread message={current} manager={manager} onBack={() => open(null)} onChanged={list.reload} />

  const s = q.trim().toLowerCase()
  const shown = list.data.filter((m) => !s || `${m.title} ${m.body} ${m.author?.name ?? ''}`.toLowerCase().includes(s))
  return (
    <div className="messages">
      <div className="tw-toolbar">
        <label className="pill-search">
          <Icon name="search" size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search messages" aria-label="Search messages" />
        </label>
        <span className="muted small tw-toolbar-count">{list.data.length} message{list.data.length === 1 ? '' : 's'}</span>
        <button type="button" className="btn btn-primary btn-sm tw-toolbar-end" onClick={() => setComposing(true)}>
          <Icon name="plus" size={15} /> New message
        </button>
      </div>
      {composing && (
        <MessageForm
          onCancel={() => setComposing(false)}
          onSave={async (title, body) => {
            const id = await messages.post(project.id, title, body)
            showToast('Message posted')
            setComposing(false)
            list.reload()
            open(id)
          }}
        />
      )}
      {shown.length === 0 ? (
        <div className="card">
          <EmptyState icon="message" title={s ? 'Nothing matches' : 'No messages yet'} text={s ? undefined : 'Post updates, decisions and questions for everyone on this project.'} />
        </div>
      ) : (
        <ul className="card message-list">
          {shown.map((m) => (
            <li key={m.id}>
              <button type="button" className="message-row" onClick={() => open(m.id)}>
                <Avatar user={m.author} size={32} />
                <span className="message-row-text">
                  <span className="message-row-title">
                    {m.pinned && <Icon name="pin" size={13} />} {m.title}
                  </span>
                  <span className="muted small truncate">{m.body || 'No details'}</span>
                </span>
                <span className="message-row-meta muted small">
                  {m.author?.name ?? 'Someone'} · {timeAgo(m.created_at)}
                  {m.reply_count > 0 && (
                    <span className="chip chip-sm">
                      <Icon name="message" size={12} /> {m.reply_count}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function MessageForm({ initial, onCancel, onSave }: { initial?: { title: string; body: string }; onCancel: () => void; onSave: (title: string, body: string) => Promise<void> }) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return setError('Give the message a title.')
    setSaving(true)
    setError(null)
    try {
      await onSave(title, body)
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }
  return (
    <form className="card message-form" onSubmit={submit}>
      {error && <p className="form-error">{error}</p>}
      <input className="input" autoFocus value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="Title" aria-label="Title" />
      <textarea className="input" rows={6} value={body} maxLength={20000} onChange={(e) => setBody(e.target.value)} placeholder="Write your message…" aria-label="Message" />
      <div className="form-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !title.trim()}>
          {saving ? 'Saving…' : initial ? 'Save' : 'Post message'}
        </button>
      </div>
    </form>
  )
}

function MessageThread({ message: m, manager, onBack, onChanged }: { message: ProjectMessage; manager: boolean; onBack: () => void; onChanged: () => void }) {
  const me = useCurrentUser()
  const { showToast } = useApp()
  const replies = useApi(() => messages.replies(m.id), [m.id])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const mine = m.author_id === me.id
  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true)
    try {
      await fn()
      showToast(ok)
      return true
    } catch (err) {
      showToast(errorMessage(err), 'error')
      return false
    } finally {
      setBusy(false)
    }
  }
  const sendReply = async (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    if (await run(() => messages.reply(m.id, text), 'Reply posted')) {
      setText('')
      replies.reload()
      onChanged()
    }
  }
  return (
    <div className="messages">
      <button type="button" className="link-btn small message-back" onClick={onBack}>
        <Icon name="chevronLeft" size={14} /> All messages
      </button>
      {editing ? (
        <MessageForm
          initial={{ title: m.title, body: m.body }}
          onCancel={() => setEditing(false)}
          onSave={async (title, body) => {
            await messages.update(m.id, { title: title.trim(), body: body.trim() })
            showToast('Message saved')
            setEditing(false)
            onChanged()
          }}
        />
      ) : (
        <article className="card message-detail">
          <header className="message-head">
            <Avatar user={m.author} size={36} />
            <div>
              <h2>
                {m.pinned && <Icon name="pin" size={15} />} {m.title}
              </h2>
              <p className="muted small">
                {m.author?.name ?? 'Someone'} · {formatDateTime(m.created_at)}
                {m.updated_at !== m.created_at && ' · edited'}
              </p>
            </div>
            <div className="message-actions">
              {manager && (
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void run(() => messages.update(m.id, { pinned: !m.pinned }), m.pinned ? 'Unpinned' : 'Pinned to the top').then((ok) => ok && onChanged())}>
                  <Icon name="pin" size={14} /> {m.pinned ? 'Unpin' : 'Pin'}
                </button>
              )}
              {mine && (
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setEditing(true)}>
                  <Icon name="edit" size={14} /> Edit
                </button>
              )}
              {(mine || manager) && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Delete message"
                  disabled={busy}
                  onClick={() => window.confirm('Delete this message and its replies?') && void run(() => messages.remove(m.id), 'Message deleted').then((ok) => ok && (onChanged(), onBack()))}
                >
                  <Icon name="trash" size={15} />
                </button>
              )}
            </div>
          </header>
          {m.body && <div className="message-body">{m.body}</div>}
        </article>
      )}

      <section className="card message-replies">
        <h3>Replies{replies.data?.length ? ` (${replies.data.length})` : ''}</h3>
        {replies.error && !replies.data ? (
          <ErrorState message={replies.error} onRetry={replies.reload} />
        ) : !replies.data ? (
          <LoadingState label="Loading replies…" />
        ) : replies.data.length === 0 ? (
          <p className="muted small">No replies yet.</p>
        ) : (
          <ul className="reply-list">
            {replies.data.map((r) => (
              <li key={r.id}>
                <Avatar user={r.author} size={28} />
                <div>
                  <div className="small">
                    <strong>{r.author?.name ?? 'Someone'}</strong> <span className="muted">{timeAgo(r.created_at)}</span>
                    {(r.author_id === me.id || manager) && (
                      <button type="button" className="link-btn small link-danger reply-delete" disabled={busy} onClick={() => void run(() => messages.removeReply(r.id), 'Reply deleted').then((ok) => ok && (replies.reload(), onChanged()))}>
                        Delete
                      </button>
                    )}
                  </div>
                  <div className="message-body">{r.body}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <form className="reply-form" onSubmit={sendReply}>
          <textarea className="input" rows={3} value={text} maxLength={10000} onChange={(e) => setText(e.target.value)} placeholder="Write a reply…" aria-label="Reply" />
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !text.trim()}>
            Reply
          </button>
        </form>
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// People on this project
// ---------------------------------------------------------------------------
export function ProjectPeople({ project, manager }: { project: Project; manager: boolean }) {
  const { showToast, invalidate } = useApp()
  const people = useApi(() => api.users(project.workspace_id), [project.workspace_id], true, { cache: 'team', persist: true })
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const memberIds = new Set(project.members.map((m) => m.id))
  if (project.owner_id) memberIds.add(project.owner_id)
  if (people.error && !people.data) return <div className="card"><ErrorState message={people.error} onRetry={people.reload} /></div>
  if (!people.data) return <div className="card"><LoadingState label="Loading people…" /></div>
  const all = people.data.filter((p) => p.status !== 'deactivated')
  const onProject = all.filter((p) => memberIds.has(p.id))
  const others = all.filter((p) => !memberIds.has(p.id))
  const s = q.trim().toLowerCase()
  const match = (p: Member) => !s || `${p.name} ${p.email} ${p.role ?? ''}`.toLowerCase().includes(s)
  const setMembers = async (ids: string[], ok: string) => {
    setBusy(true)
    try {
      await api.setProjectMembers(project.id, ids)
      showToast(ok)
      invalidate()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <div className="tw-toolbar">
        <label className="pill-search">
          <Icon name="search" size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" />
        </label>
        <span className="muted small tw-toolbar-count">{onProject.length} on this project</span>
        {manager && (
          <button type="button" className="btn btn-primary btn-sm tw-toolbar-end" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
            <Icon name="plus" size={15} /> Add people
          </button>
        )}
      </div>
      {adding && manager && (
        <div className="card project-people-add">
          <p className="muted small">People in the organization who aren't on this project. Members only see projects they're on.</p>
          {others.filter(match).length === 0 ? (
            <p className="muted small">Everyone is already on this project.</p>
          ) : (
            <ul className="people-checklist">
              {others.filter(match).map((p) => (
                <li key={p.id}>
                  <span className="with-avatar">
                    <Avatar user={p} size={24} /> {p.name} <span className="muted small">{ROLE_LABELS[p.member_role]}</span>
                  </span>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void setMembers([...memberIds, p.id], `${p.name} added`)}>
                    Add
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="card wt-card">
        <table className="wt-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Job title</th>
              <th>Role</th>
              <th>Email</th>
              {manager && <th aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {onProject.filter(match).map((p) => (
              <tr key={p.id}>
                <td>
                  <span className="with-avatar">
                    <Avatar user={p} size={24} /> {p.name}
                    {p.id === project.owner_id && <span className="chip chip-sm">Owner</span>}
                  </span>
                </td>
                <td className="muted">{p.role || '—'}</td>
                <td>{ROLE_LABELS[p.member_role]}</td>
                <td className="muted small">{p.email}</td>
                {manager && (
                  <td className="num">
                    {p.id !== project.owner_id && (
                      <button type="button" className="link-btn small link-danger" disabled={busy} onClick={() => void setMembers([...memberIds].filter((id) => id !== p.id), `${p.name} removed`)}>
                        Remove
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
