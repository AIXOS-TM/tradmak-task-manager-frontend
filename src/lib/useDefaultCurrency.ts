import { api } from './api'
import { useApi } from './useApi'

/** The organization's default currency (Admin → Settings, migration 024); USD until known. */
export function useDefaultCurrency(workspaceId: string | null | undefined): string {
  const s = useApi(() => api.workspaceSettings(workspaceId!), [workspaceId], !!workspaceId, { cache: 'ws-settings', persist: true })
  return s.data?.default_currency ?? 'USD'
}
