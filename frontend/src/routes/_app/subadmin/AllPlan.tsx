import { createFileRoute } from '@tanstack/react-router'
import { PlansPage } from '@/components/admin/PlansPage'

export const Route = createFileRoute('/_app/subadmin/AllPlan')({
  component: PlansPage,
})
