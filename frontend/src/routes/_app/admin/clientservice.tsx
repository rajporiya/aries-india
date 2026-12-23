import { createFileRoute } from '@tanstack/react-router'
import { ClientsPage } from '@/components/admin/ClientsPage'

export const Route = createFileRoute('/_app/admin/clientservice')({
  component: ClientsPage,
})
