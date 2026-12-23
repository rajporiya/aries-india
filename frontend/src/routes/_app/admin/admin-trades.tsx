import { createFileRoute } from '@tanstack/react-router'
import { AdminTradesPage } from '@/components/admin/AdminTradesPage'

export const Route = createFileRoute('/_app/admin/admin-trades')({
  component: AdminTradesPage,
})
