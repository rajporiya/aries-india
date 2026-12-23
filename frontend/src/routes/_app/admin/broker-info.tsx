import { createFileRoute } from '@tanstack/react-router'
import { AdminBrokersPage } from '@/components/admin/AdminBrokersPage'

export const Route = createFileRoute('/_app/admin/broker-info')({
  component: AdminBrokersPage,
})
