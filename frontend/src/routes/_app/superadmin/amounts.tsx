import { createFileRoute } from '@tanstack/react-router'
import { SuperAmountsPage } from '@/components/superadmin/SuperAmountsPage'

export const Route = createFileRoute('/_app/superadmin/amounts')({
  component: SuperAmountsPage,
})
