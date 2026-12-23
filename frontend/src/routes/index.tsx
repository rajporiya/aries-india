import { createFileRoute, redirect } from '@tanstack/react-router'
import { api } from '@/lib/api'
import { roleHome } from '@/lib/constants'
import { useAuthStore } from '@/stores/auth'

export const Route = createFileRoute('/')({
  beforeLoad: async () => {
    const { token, user, clearSession, updateUser } = useAuthStore.getState()
    if (!token) throw redirect({ to: '/login' })

    const vd = await api('/verify_session')
    if (!vd) {
      // 401 — api() already showed the Logged Out dialog and cleared the session.
      throw redirect({ to: '/login' })
    }
    const ok = !!(vd.Status || vd.status) && !!vd.user
    let effective = ok ? vd.user : null
    if (ok) {
      updateUser(vd.user)
    } else if (vd.message === 'Network error') {
      // Transient network failure: keep the existing session and route home if known.
      effective = user
    } else {
      clearSession()
      throw redirect({ to: '/login' })
    }
    if (!effective) throw redirect({ to: '/login' })
    throw redirect({
      to: effective.role === 'user' && effective.subscription_required ? '/user/subscribe' : roleHome(effective.role),
    })
  },
  component: () => null,
})
