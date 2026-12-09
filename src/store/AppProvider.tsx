import { useCallback, useRef, useState, type ReactNode } from 'react'
import { resetShared } from '../lib/cache'
import { AppContext, type AppContextValue, type Toast } from './context'

/** UI state only (open task panel, toasts, refresh counter). All data comes from the API. */
export function AppProvider({ children }: { children: ReactNode }) {
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const [version, setVersion] = useState(0)

  const openTask = useCallback((id: string) => setSelectedTaskId(id), [])
  const closeTask = useCallback(() => setSelectedTaskId(null), [])
  const showToast = useCallback(
    (message: string, tone: Toast['tone'] = 'success') => setToast({ id: Date.now(), message, tone }),
    [],
  )
  const dismissToast = useCallback(() => setToast(null), [])
  // Something changed: shared / reused reads must go to the server again.
  // Refresh everything now, and once more shortly after (the server can lag a moment behind a save).
  const again = useRef(0)
  const invalidate = useCallback(() => {
    resetShared()
    setVersion((v) => v + 1)
    window.clearTimeout(again.current)
    again.current = window.setTimeout(() => {
      resetShared()
      setVersion((v) => v + 1)
    }, 1500)
  }, [])

  const value: AppContextValue = {
    selectedTaskId,
    openTask,
    closeTask,
    toast,
    showToast,
    dismissToast,
    version,
    invalidate,
  }
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}
