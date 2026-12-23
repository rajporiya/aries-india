import { createFileRoute } from '@tanstack/react-router'
import { TicketsPage } from '@/components/admin/TicketsPage'

export const Route = createFileRoute('/_app/subadmin/tickets')({
  component: TicketsPage,
})
