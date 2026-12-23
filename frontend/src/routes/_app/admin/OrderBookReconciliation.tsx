import { createFileRoute } from '@tanstack/react-router'
import { ReconciliationPage } from '@/components/admin/ReconciliationPage'

export const Route = createFileRoute('/_app/admin/OrderBookReconciliation')({
  component: ReconciliationPage,
})
