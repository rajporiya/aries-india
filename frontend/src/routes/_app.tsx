import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { api } from '@/lib/api'
import { ROUTE_ROLES, roleHome } from '@/lib/constants'
import { useAuthStore } from '@/stores/auth'
import { AppShell } from '@/components/layout/AppShell'

/**
 * Shared authentication / subscription gate used by the main shell and by
 * top-level routes that also need verified-session behaviour.
 * Mirrors the legacy route() flow (verify_session on every navigation).
 */
export async function runSessionGate(pathname: string): Promise<'ok' | 'network-error'> {
  const { token } = useAuthStore.getState()
  if (!token) throw redirect({ to: '/login' })

  const vd = await api('/verify_session')
  if (!vd) {
    // 401 — api() already cleared the session and showed the Logged Out dialog.
    throw redirect({ to: '/login' })
  }
  if (!(vd.Status || vd.status) || !vd.user) {
    // A transient network failure must not log the user out (legacy stayed put).
    if (vd.message === 'Network error') {
      if (useAuthStore.getState().user) return 'network-error'
      useAuthStore.getState().clearSession()
      throw redirect({ to: '/login' })
    }
    useAuthStore.getState().clearSession()
    throw redirect({ to: '/login' })
  }

  const user = vd.user
  useAuthStore.getState().setSession(token, user)

  if (user.must_change_password) {
    if (pathname !== '/user/change-password') throw redirect({ to: '/user/change-password' })
  } else if (user.role === 'user' && user.subscription_required) {
    const allowed = ['/user/subscribe', '/user/tickets', '/user/release-updates']
    if (!allowed.includes(pathname)) throw redirect({ to: '/user/subscribe' })
  }

  const allowed = ROUTE_ROLES[pathname]
  if (allowed && !allowed.includes(user.role)) {
    throw redirect({ to: roleHome(user.role) })
  }
  return 'ok'
}

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location }) => {
    // Normalize trailing slashes so `/admin/dashboard/` cannot bypass the role map.
    const pathname = location.pathname.replace(/\/+$/, '') || '/'
    await runSessionGate(pathname)
    return { user: useAuthStore.getState().user }
  },
  component: AppLayout,
})

function AppLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  )
}
