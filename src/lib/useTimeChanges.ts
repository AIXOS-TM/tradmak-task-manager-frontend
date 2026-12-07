import { useEffect } from 'react'
import { TIME_CHANGED } from './extras'

/** Re-runs `reload` whenever time is logged anywhere in the app. */
export function useTimeChanges(reload: () => void) {
  useEffect(() => {
    window.addEventListener(TIME_CHANGED, reload)
    return () => window.removeEventListener(TIME_CHANGED, reload)
  }, [reload])
}
