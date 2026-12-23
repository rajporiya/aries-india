import { createFileRoute } from '@tanstack/react-router'
import { SubadminDashboardPage } from '@/components/subadmin/SubadminDashboardPage'

export const Route = createFileRoute('/_app/subadmin/dashboard')({
  component: SubadminDashboardPage,
})
