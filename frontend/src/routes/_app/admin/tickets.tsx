import { createFileRoute } from '@tanstack/react-router'
import { TicketsPage } from '@/components/admin/TicketsPage'

export const Route = createFileRoute('/_app/admin/tickets')({
  component: TicketsPage,
})
