// ☆ / ★ next to a project: starred projects sit at the top of the sidebar.
import { useState } from 'react'
import { errorMessage } from '../lib/api'
import { workItems } from '../lib/workItems'
import { useApp } from '../store/useApp'
import Icon from './Icon'

export default function StarButton({ projectId, name, starredIds, size = 18 }: { projectId: string; name: string; starredIds: string[] | undefined; size?: number }) {
  const { showToast } = useApp()
  const [optimistic, setOptimistic] = useState<boolean | null>(null)
  const starred = optimistic ?? (starredIds ?? []).includes(projectId)
  const [busy, setBusy] = useState(false)

  const toggle = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (busy) return
    const next = !starred
    setOptimistic(next)
    setBusy(true)
    try {
      await workItems.setStar(projectId, next)
    } catch (err) {
      setOptimistic(!next)
      showToast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
      setTimeout(() => setOptimistic(null), 1500)
    }
  }

  return (
    <button
      type="button"
      className={`icon-btn star-btn ${starred ? 'on' : ''}`}
      onClick={(e) => void toggle(e)}
      aria-pressed={starred}
      aria-label={starred ? `Unstar ${name}` : `Star ${name}`}
      title={starred ? 'Starred: shown at the top of the sidebar' : 'Star: keep it at the top of the sidebar'}
    >
      <Icon name="star" size={size} fill={starred ? 'currentColor' : 'none'} />
    </button>
  )
}
