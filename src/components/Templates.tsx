// Templates UI: create a project from a template (roles → people, start date), save a project as a
// template, and the task-template picker used in the New task form.
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, errorMessage } from '../lib/api'
import { extras } from '../lib/extras'
import { usePermissions } from '../lib/permissions'
import { planning } from '../lib/planning'
import { BUILT_IN_TEMPLATES, templatesByCategory, payloadFromProject, templates, templateStats, type ProjectTemplate, type TaskTemplate } from '../lib/templates'
import type { Project, Task, TaskList } from '../lib/types'
import { useApi } from '../lib/useApi'
import { workItems } from '../lib/workItems'
import { useApp } from '../store/useApp'
import Icon from './Icon'
import '../styles/templates.css'

const today = () => {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

/**
 * plain: on the Templates page the section heading already says the category, and every card
 * has the same action, so the card drops the tag and uses a quieter button.
 */
export function TemplateCard({ t, onUse, onDelete, plain = false }: { t: ProjectTemplate; onUse: () => void; onDelete?: () => void; plain?: boolean }) {
  const s = templateStats(t.payload)
  return (
    <li className="card tpl-card">
      {!plain && <span className="tpl-accent" style={{ background: t.color }} />}
      <div className="tpl-top">
        {plain && <span className="dot" style={{ background: t.color }} aria-hidden="true" />}
        <strong>{t.name}</strong>
        {!plain && (t.builtIn ? <span className="chip chip-sm">{t.category ?? 'Starter'}</span> : <span className="chip chip-sm">Yours</span>)}
      </div>
      {t.description && <p className="muted small tpl-desc">{t.description}</p>}
      {plain ? (
        <>
          <dl className="tpl-facts">
            <div><dt>Tasks</dt><dd>{s.tasks}</dd></div>
            <div><dt>Lists</dt><dd>{s.lists}</dd></div>
            {s.milestones > 0 && <div><dt>Milestones</dt><dd>{s.milestones}</dd></div>}
            <div><dt>Length</dt><dd>{s.days} days</dd></div>
          </dl>
          {t.payload.roles.length > 0 && (
            <p className="muted small tpl-roles-line" title={t.payload.roles.join(', ')}>
              {t.payload.roles.join(' · ')}
            </p>
          )}
        </>
      ) : (
        <p className="small tpl-stats">
          {s.tasks} tasks · {s.lists} lists{s.milestones ? ` · ${s.milestones} milestones` : ''} · about {s.days} days
          {t.payload.roles.length > 0 && <span className="muted"> · roles: {t.payload.roles.join(', ')}</span>}
        </p>
      )}
      <div className="tpl-actions">
        <button type="button" className={`btn ${plain ? 'btn-secondary' : 'btn-primary'} btn-sm`} onClick={onUse}>
          Use template
        </button>
        {onDelete && (
          <button type="button" className="icon-btn" aria-label={`Delete ${t.name}`} onClick={onDelete}>
            <Icon name="trash" size={15} />
          </button>
        )}
      </div>
    </li>
  )
}

/** Pick a template (or start from the one given) and create a project from it. */
export function UseTemplateModal({ initial, defaultWorkspaceId, onClose }: { initial?: ProjectTemplate; defaultWorkspaceId?: string; onClose: () => void }) {
  const navigate = useNavigate()
  const { showToast, invalidate } = useApp()
  const { projectWorkspaces } = usePermissions()
  const [workspaceId, setWorkspaceId] = useState(initial?.workspace_id ?? defaultWorkspaceId ?? projectWorkspaces[0]?.id ?? '')
  const saved = useApi(() => templates.projectTemplates(workspaceId), [workspaceId], !!workspaceId && !initial)
  const [tpl, setTpl] = useState<ProjectTemplate | null>(initial ?? null)
  const members = useApi(() => api.users(workspaceId), [workspaceId], !!workspaceId)
  const clients = useApi(() => planning.clients(workspaceId), [workspaceId], !!workspaceId)
  const [name, setName] = useState(initial?.name ?? '')
  const [start, setStart] = useState(today)
  const [clientId, setClientId] = useState('')
  const [roles, setRoles] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const people = (members.data ?? []).filter((m) => m.status !== 'deactivated').sort((a, b) => a.name.localeCompare(b.name))

  const pick = (t: ProjectTemplate) => {
    setTpl(t)
    setName(t.name)
    setRoles({})
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!tpl || !name.trim()) return
    setSaving(true)
    setError(null)
    try {
      const id = await templates.createFromTemplate(workspaceId, { name: name.trim(), description: tpl.description, color: tpl.color, start_date: start, client_id: clientId || null }, tpl.payload, roles)
      const s = templateStats(tpl.payload)
      showToast(`Project created with ${s.tasks} tasks`)
      invalidate()
      onClose()
      navigate(`/projects/${id}`)
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }
  const s = tpl ? templateStats(tpl.payload) : null
  const end = s ? new Date(new Date(`${start}T00:00`).getTime() + s.days * 86400000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : ''

  return (
    <>
      <div className="modal-backdrop" onClick={() => !saving && onClose()} />
      <form className="modal modal-wide tpl-modal" role="dialog" aria-modal="true" aria-labelledby="ut-title" onSubmit={submit}>
        <header className="modal-header">
          <div>
            <h2 id="ut-title">{tpl ? `New project from “${tpl.name}”` : 'Start from a template'}</h2>
            <p className="muted small">{tpl ? 'Pick a start date and who plays each role. All dates move with the start date.' : 'Every task, list and milestone is created for you.'}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" disabled={saving}>
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-body">
          {error && <p className="form-error">{error}</p>}
          {/* Always asked. A saved template belongs to one organization, so its projects go there. */}
          {projectWorkspaces.length > 0 && (
            <label className="field">
              <span>Organization</span>
              <select
                id="ut-workspace"
                className="input"
                value={workspaceId}
                disabled={!!tpl?.workspace_id}
                onChange={(e) => {
                  // People and clients differ per organization: pick them again.
                  setWorkspaceId(e.target.value)
                  setRoles({})
                  setClientId('')
                }}
                required
              >
                {projectWorkspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!tpl ? (
            <>
              {[...(saved.data?.length ? [{ category: 'Your templates', items: saved.data }] : []), ...templatesByCategory(BUILT_IN_TEMPLATES)].map((g) => (
                <section key={g.category} className="tpl-cat">
                  <h3 className="tpl-cat-title">{g.category}</h3>
                  <ul className="tpl-grid">
                    {g.items.map((t) => (
                      <TemplateCard key={t.id} t={t} onUse={() => pick(t)} />
                    ))}
                  </ul>
                </section>
              ))}
            </>
          ) : (
            <>
              <div className="modal-row modal-row-even">
                <label className="field">
                  <span>Project name</span>
                  <input id="ut-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoFocus />
                </label>
                <label className="field">
                  <span>Start date</span>
                  <input id="ut-start" className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
                  <small className="muted">Ends around {end}</small>
                </label>
              </div>
              {(clients.data ?? []).filter((c) => c.status === 'active').length > 0 && (
                <label className="field">
                  <span>Client (optional)</span>
                  <select id="ut-client" className="input" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                    <option value="">No client</option>
                    {(clients.data ?? [])
                      .filter((c) => c.status === 'active')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {tpl.payload.roles.length > 0 && (
                <fieldset className="tpl-roles">
                  <legend>Who does what</legend>
                  {tpl.payload.roles.map((r) => {
                    const n = tpl.payload.lists.flatMap((l) => l.tasks).filter((x) => x.role === r).length
                    return (
                      <label key={r} className="tpl-role">
                        <span>
                          <strong>{r}</strong> <span className="muted small">· {n} task{n === 1 ? '' : 's'}</span>
                        </span>
                        <select className="input" value={roles[r] ?? ''} onChange={(e) => setRoles({ ...roles, [r]: e.target.value })} aria-label={`Who is the ${r}`}>
                          <option value="">Nobody yet (tasks wait without an owner)</option>
                          {people.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                              {m.role ? ` · ${m.role}` : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                    )
                  })}
                </fieldset>
              )}
              {s && (
                <p className="small tpl-stats">
                  Creates {s.lists} list{s.lists === 1 ? '' : 's'}, {s.tasks} task{s.tasks === 1 ? '' : 's'}
                  {s.milestones ? `, ${s.milestones} milestone${s.milestones === 1 ? '' : 's'}` : ''}
                  {s.fields ? `, ${s.fields} custom field${s.fields === 1 ? '' : 's'}` : ''}
                  {s.automations ? `, ${s.automations} automation${s.automations === 1 ? '' : 's'}` : ''}. Everyone you pick is added to the project.
                </p>
              )}
            </>
          )}
        </div>
        <footer className="modal-footer">
          {tpl && !initial ? (
            <button type="button" className="btn btn-ghost" onClick={() => setTpl(null)} disabled={saving}>
              <Icon name="chevronLeft" size={15} /> Other templates
            </button>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
              Cancel
            </button>
          )}
          {tpl && (
            <button type="submit" className="btn btn-primary" disabled={saving || !name.trim()}>
              {saving ? 'Creating…' : 'Create project'}
            </button>
          )}
        </footer>
      </form>
    </>
  )
}

/** Project → More → Save as template. */
export function SaveTemplateModal({ project, lists, tasks, onClose }: { project: Project; lists: TaskList[]; tasks: Task[]; onClose: () => void }) {
  const { showToast } = useApp()
  // Load everything the template copies here, so nothing is missed if the page is still loading.
  const members = useApi(() => api.users(project.workspace_id), [project.workspace_id])
  const msQ = useApi(() => workItems.milestones(project.id), [project.id])
  const fieldsQ = useApi(() => extras.fields(project.id), [project.id])
  const rulesQ = useApi(() => extras.rules(project.id), [project.id])
  const milestones = msQ.data
  const fields = fieldsQ.data
  const rules = rulesQ.data
  const ready = !!members.data && msQ.data !== undefined && fieldsQ.data !== undefined && rulesQ.data !== undefined
  const people = [...new Map(tasks.filter((t) => t.assignee).map((t) => [t.assignee!.id, t.assignee!])).values()]
  const [roleNames, setRoleNames] = useState<Record<string, string>>({})
  const [name, setName] = useState(`${project.name} template`)
  const [description, setDescription] = useState(project.description)
  const [withMs, setWithMs] = useState(true)
  const [withFields, setWithFields] = useState(true)
  const [withRules, setWithRules] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // One role per person: their job title (or name), made unique if two people share a title.
  const suggested = new Map<string, string>()
  for (const person of people) {
    const m = members.data?.find((x) => x.id === person.id)
    const base = m?.role?.trim() || person.name
    let name = base
    for (let n = 2; [...suggested.values()].includes(name); n++) name = `${base} (${n})`
    suggested.set(person.id, name)
  }
  const roleOf = (id: string) => roleNames[id]?.trim() || suggested.get(id) || 'Team member'

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const payload = payloadFromProject(project, lists, tasks, withMs ? milestones : [], withFields ? fields : [], withRules ? rules : [], roleOf)
      await templates.saveProjectTemplate({ workspace_id: project.workspace_id, name, description, color: project.color, payload })
      showToast(`Saved “${name.trim()}”. Use it from Projects → From a template.`)
      onClose()
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  return (
    <>
      <div className="modal-backdrop" onClick={() => !saving && onClose()} />
      <form className="modal tpl-modal" role="dialog" aria-modal="true" aria-labelledby="st-title" onSubmit={submit}>
        <header className="modal-header">
          <div>
            <h2 id="st-title">Save as template</h2>
            <p className="muted small">Lists, tasks and dates are copied. Dates become “days after the start”, people become roles.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" disabled={saving}>
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-body">
          {error && <p className="form-error">{error}</p>}
          <label className="field">
            <span>Template name</span>
            <input id="st-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoFocus />
          </label>
          <label className="field">
            <span>Description</span>
            <textarea className="input textarea" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
          </label>
          {people.length > 0 && (
            <fieldset className="tpl-roles">
              <legend>Turn people into roles</legend>
              {people.map((p) => (
                <label key={p.id} className="tpl-role">
                  <span>{p.name}’s tasks become</span>
                  <input className="input" value={roleNames[p.id] ?? ''} placeholder={roleOf(p.id)} onChange={(e) => setRoleNames({ ...roleNames, [p.id]: e.target.value })} aria-label={`Role for ${p.name}`} />
                </label>
              ))}
            </fieldset>
          )}
          <div className="tpl-include">
            {milestones && milestones.length > 0 && (
              <label className="check-inline">
                <input type="checkbox" checked={withMs} onChange={(e) => setWithMs(e.target.checked)} /> {milestones.length} milestones
              </label>
            )}
            {fields && fields.length > 0 && (
              <label className="check-inline">
                <input type="checkbox" checked={withFields} onChange={(e) => setWithFields(e.target.checked)} /> {fields.length} custom fields
              </label>
            )}
            {rules && rules.length > 0 && (
              <label className="check-inline">
                <input type="checkbox" checked={withRules} onChange={(e) => setWithRules(e.target.checked)} /> {rules.length} automations
              </label>
            )}
          </div>
          <p className="muted small">{tasks.filter((t) => t.source === 'assigned').length} tasks in {lists.length} lists will be saved. Comments, files and time are not copied.</p>
        </div>
        <footer className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving || !name.trim() || !ready}>
            {saving ? 'Saving…' : ready ? 'Save template' : 'Loading…'}
          </button>
        </footer>
      </form>
    </>
  )
}

/** New task form: fill it in from a task template, or save what you typed as one. */
export function TaskTemplateBar({ workspaceId, onPick, current }: { workspaceId: string; onPick: (t: TaskTemplate) => void; current: { title: string; description: string; priority: TaskTemplate['priority']; estimate_minutes: number | null } }) {
  const { showToast } = useApp()
  const list = useApi(() => templates.taskTemplates(workspaceId), [workspaceId], true, { cache: 'task-templates' })
  const [saving, setSaving] = useState(false)
  if (list.data === null) return null // migration 018 not run
  const save = async () => {
    if (!current.title.trim()) return showToast('Write a title first.', 'error')
    setSaving(true)
    try {
      await templates.saveTaskTemplate({ workspace_id: workspaceId, name: current.title.trim().slice(0, 120), title: current.title.trim(), description: current.description, priority: current.priority, estimate_minutes: current.estimate_minutes })
      showToast('Saved as a task template')
      list.reload()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="task-tpl-bar">
      <Icon name="layers" size={15} />
      <select
        id="nt-template"
        className="input input-sm"
        value=""
        onChange={(e) => {
          const t = list.data?.find((x) => x.id === e.target.value)
          if (t) onPick(t)
        }}
        aria-label="Use a task template"
      >
        <option value="">{list.data?.length ? 'Use a task template…' : 'No task templates yet'}</option>
        {(list.data ?? []).map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <button type="button" className="link-btn small" onClick={() => void save()} disabled={saving}>
        Save this as a template
      </button>
    </div>
  )
}
