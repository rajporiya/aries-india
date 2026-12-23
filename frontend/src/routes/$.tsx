import { createFileRoute, redirect } from '@tanstack/react-router'
import { api } from '@/lib/api'
import { roleHome } from '@/lib/constants'
import { useAuthStore } from '@/stores/auth'

/**
 * Unknown/legacy paths: the original panel bounced any unknown hash to the
 * signed-in role's dashboard (or to login when signed out) instead of showing
 * a dead-end 404. Keep that behaviour for old bookmarks and typos.
 */
export const Route = createFileRoute('/$')({
  beforeLoad: async () => {
    const { token, user, setSession, clearSession } = useAuthStore.getState()
    if (!token) throw redirect({ to: '/login' })

    const vd = await api('/verify_session')
    if (!vd) throw redirect({ to: '/login' })
    if (vd.Status || vd.status) {
      const current = vd.user || user
      if (!current) throw redirect({ to: '/login' })
      if (vd.user) setSession(token, vd.user)
      if (current.must_change_password) throw redirect({ to: '/user/change-password' })
      if (current.role === 'user' && current.subscription_required) throw redirect({ to: '/user/subscribe' })
      throw redirect({ to: roleHome(current.role) })
    }
    if (vd.message === 'Network error' && user) {
      if (user.must_change_password) throw redirect({ to: '/user/change-password' })
      if (user.role === 'user' && user.subscription_required) throw redirect({ to: '/user/subscribe' })
      throw redirect({ to: roleHome(user.role) })
    }
    clearSession()
    throw redirect({ to: '/login' })
  },
  component: () => null,
})
