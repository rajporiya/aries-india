import { createFileRoute } from '@tanstack/react-router'
import { UpdatesPage } from '@/components/admin/UpdatesPage'

export const Route = createFileRoute('/_app/admin/release-updates')({
  component: UpdatesPage,
})
