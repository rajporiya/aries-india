import { createFileRoute } from '@tanstack/react-router'
import { UpdatesPage } from '@/components/admin/UpdatesPage'

export const Route = createFileRoute('/_app/user/release-updates')({
  component: UpdatesPage,
})
