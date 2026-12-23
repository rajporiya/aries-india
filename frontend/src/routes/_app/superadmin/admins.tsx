import { createFileRoute } from '@tanstack/react-router'
import { SuperAdminsPage } from '@/components/superadmin/SuperAdminsPage'

export const Route = createFileRoute('/_app/superadmin/admins')({
  component: SuperAdminsPage,
})
