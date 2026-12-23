import { createFileRoute } from '@tanstack/react-router'
import { UpdatesPage } from '@/components/admin/UpdatesPage'

export const Route = createFileRoute('/_app/subadmin/release-updates')({
  component: UpdatesPage,
})
