import { createFileRoute } from '@tanstack/react-router'
import { PermissionsPage } from '@/components/superadmin/PermissionsPage'

export const Route = createFileRoute('/_app/superadmin/permissions')({
  component: PermissionsPage,
})
