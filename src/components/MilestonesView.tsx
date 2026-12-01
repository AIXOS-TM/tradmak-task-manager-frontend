// A project's milestones: late / upcoming / done, each with its progress and its tasks.
// Managers add, edit, complete and delete them; tasks are linked from the task panel.
import { useState } from 'react'
import { errorMessage } from '../lib/api'
import type { Milestone, Task } from '../lib/types'
import { workItems } from '../lib/workItems'
import { useApp } from '../store/useApp'
import { daysUntil, formatDue } from '../utils/format'
import Avatar from './Avatar'
import { StatusBadge } from './Badges'
import Icon from './Icon'
import { MilestoneForm } from './QuickAdd'
import { EmptyState } from './States'

export default function MilestonesView({
  projectId,
  projectName,
  milestones,
  tasks,
  canManage,
  reload,
}: {
  projectId: string
  projectName: string
  milestones: Milestone[]
  tasks: Task[]
  canManage: boolean
  reload: () => void
}) {
  const { showToast, invalidate, openTask } = useApp()
  const [editing, setEditing] = useState<Milestone | 'new' | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const late = milestones.filter((m) => !m.completed_at && m.due_date && daysUntil(m.due_date) < 0)
  const upcoming = milestones.filter((m) => !m.completed_at && !(m.due_date && daysUntil(m.due_date) < 0))
  const done = milestones.filter((m) => m.completed_at)

  const run = async (id: string, fn: () => Promise<void>, ok: string) => {
    setBusy(id)
    try {
      await fn()
      showToast(ok)
      invalidate()
      reload()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setBusy(null)
    }
  }

  const card = (m: Milestone) => {
    const pct = m.task_count ? Math.round((m.done_count / m.task_count) * 100) : 0
    const mine = tasks.filter((t) => t.milestone_id === m.id)
    const isLate = !m.completed_at && m.due_date && daysUntil(m.due_date) < 0
    const expanded = openId === m.id
    return (
      <li key={m.id} className={`card milestone ${m.completed_at ? 'is-done' : ''} ${isLate ? 'is-late' : ''}`}>
        <div className="milestone-top">
          <span className="milestone-flag" aria-hidden="true">
            <Icon name={m.completed_at ? 'checkCircle' : 'flag'} size={18} />
          </span>
          <div className="milestone-main">
            <h3>{m.title}</h3>
            <div className="milestone-meta small">
              {m.due_date ? (
                <span className={isLate ? 'text-danger' : 'muted'}>
                  <Icon name="calendar" size={12} /> {m.completed_at ? 'Was due' : isLate ? 'Late, was due' : 'Due'} {formatDue(m.due_date)}
                </span>
              ) : (
                <span className="muted">No due date</span>
              )}
              {m.completed_at && <span className="muted"> · completed {new Date(m.completed_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}
            </div>
            {m.description && <p className="milestone-desc small">{m.description}</p>}
          </div>
          {canManage && (
            <div className="milestone-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy === m.id}
                onClick={() => void run(m.id, () => workItems.updateMilestone(m.id, { completed: !m.completed_at }), m.completed_at ? 'Milestone reopened' : `"${m.title}" completed`)}
              >
                {m.completed_at ? 'Reopen' : 'Mark complete'}
              </button>
              <button type="button" className="icon-btn" aria-label={`Edit ${m.title}`} title="Edit" onClick={() => setEditing(m)}>
                <Icon name="edit" size={15} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Delete ${m.title}`}
                title="Delete"
                disabled={busy === m.id}
                onClick={() => {
                  if (window.confirm(`Delete the milestone "${m.title}"? Its tasks stay, they just won't belong to it any more.`)) {
                    void run(m.id, () => workItems.deleteMilestone(m.id), 'Milestone deleted')
                  }
                }}
              >
                <Icon name="trash" size={15} />
              </button>
            </div>
          )}
        </div>
        <div className="milestone-progress">
          <div className="progress">
            <span style={{ width: `${pct}%` }} />
          </div>
          <button type="button" className="link-btn small" onClick={() => setOpenId(expanded ? null : m.id)} aria-expanded={expanded} disabled={m.task_count === 0}>
            {m.task_count === 0 ? 'No tasks linked yet' : `${m.done_count}/${m.task_count} tasks done · ${pct}%`}
            {m.task_count > 0 && <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={12} />}
          </button>
        </div>
        {expanded && mine.length > 0 && (
          <ul className="milestone-tasks">
            {mine.map((t) => (
              <li key={t.id}>
                <button type="button" className="milestone-task" onClick={() => openTask(t.id)}>
                  <StatusBadge status={t.status} />
                  <span className="truncate">{t.title}</span>
                  {t.assignee && <Avatar user={t.assignee} size={20} />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </li>
    )
  }

  const section = (title: string, list: Milestone[], tone = '') =>
    list.length > 0 && (
      <section className="milestone-section">
        <h2 className={`milestone-section-title ${tone}`}>
          {title} <span className="muted">· {list.length}</span>
        </h2>
        <ul className="milestone-list">{list.map(card)}</ul>
      </section>
    )

  return (
    <div className="milestones-view">
      {milestones.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="flag"
            title="No milestones yet"
            text={canManage ? 'Milestones are the big checkpoints of a project, like "Beta launch" or "Client sign-off". Add one, then link tasks to it from the task panel.' : 'Your manager can add milestones: the big checkpoints of this project.'}
            action={
              canManage ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing('new')}>
                  <Icon name="plus" size={15} /> Add milestone
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          {section('Late', late, 'text-danger')}
          {section('Upcoming', upcoming)}
          {section('Completed', done)}
        </>
      )}
      {editing && (
        <MilestoneForm
          projectId={projectId}
          projectName={projectName}
          existing={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={reload}
        />
      )}
    </div>
  )
}

