import { createFileRoute } from '@tanstack/react-router'
import { ClientIpPage } from '@/components/admin/ClientIpPage'

export const Route = createFileRoute('/_app/subadmin/clientip')({
  component: ClientIpPage,
})
