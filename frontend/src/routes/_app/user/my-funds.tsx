import { createFileRoute } from '@tanstack/react-router'
import { MyFundsPage } from '@/components/account/MyFundsPage'

export const Route = createFileRoute('/_app/user/my-funds')({
  component: MyFundsPage,
})
