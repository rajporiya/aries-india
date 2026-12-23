import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { AppShell } from '@/components/layout/AppShell'
import { PageHeader } from '@/components/shared/PageHeader'
import { ForgotPasswordCard, ForgotPasswordStandalone } from '@/components/auth/ForgotPassword'

export const Route = createFileRoute('/forgot-password')({
  beforeLoad: async () => {
    const { token } = useAuthStore.getState()
    if (!token) return
    const vd = await api('/verify_session')
    if (!vd) throw redirect({ to: '/login' })
    if (!(vd.Status || vd.status) || !vd.user) {
      // Transient network failure: keep the existing session/user rather than logging out.
      if (vd.message === 'Network error') return
      useAuthStore.getState().clearSession()
      throw redirect({ to: '/login' })
    }
    const user = vd.user
    useAuthStore.getState().setSession(token, user)
    // Same gates as legacy route(): forced password change & subscription-required users
    // cannot sit on Forgot Password until those are resolved.
    if (user.must_change_password) throw redirect({ to: '/user/change-password' })
    if (user.role === 'user' && user.subscription_required) throw redirect({ to: '/user/subscribe' })
  },
  component: ForgotPasswordRoute,
})

function ForgotPasswordRoute() {
  const token = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)

  if (!token || !user) return <ForgotPasswordStandalone />

  return (
    <AppShell>
      <PageHeader
        title="Forgot Password"
        crumb="Forgot Password"
        sub="Reset your account password with a one-time verification code — sessions are signed out after a successful reset"
        actions={
          <Link to="/user/profile" className="inline-flex items-center gap-1.5 rounded-[7px] border border-field bg-card px-2.5 py-1.5 text-[11.5px] font-bold text-ink2 hover:border-teal/45 hover:bg-teal/5 hover:text-teal-d">
            <ArrowLeft className="size-3.5" /> Back to Profile
          </Link>
        }
      />
      <div className="max-w-[620px] rounded-[14px] border border-line bg-card p-4 shadow-card">
        <ForgotPasswordCard initialIdentifier={user.username || ''} />
      </div>
    </AppShell>
  )
}
