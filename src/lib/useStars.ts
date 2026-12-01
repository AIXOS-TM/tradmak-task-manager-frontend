import { useEffect } from 'react'
import { useCurrentUser } from '../store/useApp'
import { useApi } from './useApi'
import { STARS_CHANGED, workItems } from './workItems'

/** Shared list of starred project ids (one request for the whole page). */
export function useStars() {
  const user = useCurrentUser()
  const stars = useApi(() => workItems.starredIds(), [user.id], true, { cache: 'stars', persist: true })
  const reload = stars.reload
  useEffect(() => {
    window.addEventListener(STARS_CHANGED, reload)
    return () => window.removeEventListener(STARS_CHANGED, reload)
  }, [reload])
  return stars
}
