import { createFileRoute } from '@tanstack/react-router'
import { SuperDashboardPage } from '@/components/superadmin/SuperDashboardPage'

export const Route = createFileRoute('/_app/superadmin/dashboard')({
  component: SuperDashboardPage,
})
