import { createFileRoute } from '@tanstack/react-router'
import { TransactionRequestsPage } from '@/components/account/TransactionRequestsPage'

export const Route = createFileRoute('/_app/user/transaction-requests')({
  component: TransactionRequestsPage,
})
