import { useNavigate } from '@tanstack/react-router'
import { stopMarketStream } from '@/stores/market'
import { useAuthStore } from '@/stores/auth'
import { useBrokerStore } from '@/stores/broker'
import { useUiStore } from '@/stores/ui'

export function useLogout() {
  const navigate = useNavigate()
  return async () => {
    const token = useAuthStore.getState().token
    try {
      await fetch('/backend/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: '{}',
      })
    } catch {
      /* ignore */
    }
    stopMarketStream()
    useBrokerStore.getState().reset()
    useUiStore.setState({ dialog: null })
    useAuthStore.getState().clearSession()
    await navigate({ to: '/login', replace: true })
  }
}
