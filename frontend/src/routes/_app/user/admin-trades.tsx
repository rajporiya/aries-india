import { createFileRoute } from '@tanstack/react-router'
import { UserAdminTradesPage } from '@/components/user/UserAdminTradesPage'

export const Route = createFileRoute('/_app/user/admin-trades')({
  component: UserAdminTradesPage,
})
