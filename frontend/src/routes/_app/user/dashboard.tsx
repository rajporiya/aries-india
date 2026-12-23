import { createFileRoute } from '@tanstack/react-router'
import { UserDashboardPage } from '@/components/user/UserDashboardPage'

export const Route = createFileRoute('/_app/user/dashboard')({
  component: UserDashboardPage,
})
