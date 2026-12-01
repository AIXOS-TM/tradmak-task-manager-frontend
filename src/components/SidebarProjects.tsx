// Sidebar: starred projects first, then the ones you opened lately (like Teamwork's sidebar).
import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import type { Project } from '../lib/types'
import { useApi } from '../lib/useApi'
import { RECENT_CHANGED, recentProjectIds, STARS_CHANGED, workItems } from '../lib/workItems'
import Icon from './Icon'

export default function SidebarProjects({ projects, error, userId }: { projects: Project[] | undefined; error: string | null; userId: string }) {
  const stars = useApi(() => workItems.starredIds(), [userId], true, { cache: 'stars', persist: true })
  const [recent, setRecent] = useState(() => recentProjectIds(userId))
  const reloadStars = stars.reload
  useEffect(() => {
    const onRecent = () => setRecent(recentProjectIds(userId))
    window.addEventListener(STARS_CHANGED, reloadStars)
    window.addEventListener(RECENT_CHANGED, onRecent)
    return () => {
      window.removeEventListener(STARS_CHANGED, reloadStars)
      window.removeEventListener(RECENT_CHANGED, onRecent)
    }
  }, [reloadStars, userId])

  if (error) return <div className="sidebar-note">Couldn't load projects</div>
  if (!projects) return <div className="sidebar-note">Loading…</div>
  if (projects.length === 0) return <div className="sidebar-note">No projects yet</div>

  const byId = new Map(projects.map((p) => [p.id, p]))
  const starred = (stars.data ?? []).map((id) => byId.get(id)).filter((p): p is Project => !!p)
  const starredIds = new Set(starred.map((p) => p.id))
  let others = recent.map((id) => byId.get(id)).filter((p): p is Project => !!p && !starredIds.has(p.id)).slice(0, 5)
  // Nothing opened yet: show a few projects so the sidebar isn't empty.
  const fallback = others.length === 0
  if (fallback) others = projects.filter((p) => !starredIds.has(p.id)).slice(0, 5)

  const item = (p: Project, star = false) => (
    <NavLink key={p.id} to={`/projects/${p.id}`} className="nav-item nav-project">
      <span className="dot" style={{ background: p.color }} />
      <span className="truncate">{p.name}</span>
      {star && <Icon name="star" size={12} className="nav-star" aria-label="Starred" />}
      {p.is_private && <Icon name="lock" size={12} className="nav-private" aria-label="Private project" />}
    </NavLink>
  )

  return (
    <>
      {starred.length > 0 && (
        <>
          <div className="sidebar-section-title">Starred</div>
          {starred.map((p) => item(p, true))}
        </>
      )}
      <div className="sidebar-section-title">{fallback ? 'Projects' : 'Recent'}</div>
      {others.map((p) => item(p))}
      <NavLink to="/projects" end className="nav-item nav-all-projects">
        <Icon name="folder" size={14} />
        <span>All projects ({projects.length})</span>
      </NavLink>
    </>
  )
}
