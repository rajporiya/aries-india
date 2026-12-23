import { createFileRoute, redirect } from '@tanstack/react-router'
import { roleHome } from '@/lib/constants'
import { useAuthStore } from '@/stores/auth'
import { LoginPage } from '@/components/auth/LoginPage'

export const Route = createFileRoute('/login')({
  beforeLoad: () => {
    const { token, user } = useAuthStore.getState()
    if (token && user) {
      throw redirect({ to: user.role === 'user' && user.subscription_required ? '/user/subscribe' : roleHome(user.role) })
    }
  },
  component: LoginPage,
})
