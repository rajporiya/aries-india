import { createFileRoute } from '@tanstack/react-router'
import { TicketsPage } from '@/components/admin/TicketsPage'

export const Route = createFileRoute('/_app/user/tickets')({
  component: TicketsPage,
})
