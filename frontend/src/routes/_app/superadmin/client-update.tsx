import { createFileRoute } from '@tanstack/react-router'
import { SuperClientUpdatePage } from '@/components/superadmin/SuperClientUpdatePage'

export const Route = createFileRoute('/_app/superadmin/client-update')({
  component: SuperClientUpdatePage,
})
