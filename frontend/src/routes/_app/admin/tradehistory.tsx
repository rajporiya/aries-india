import { createFileRoute } from '@tanstack/react-router'
import { TradeHistoryPage } from '@/components/admin/TradeHistoryPage'

export const Route = createFileRoute('/_app/admin/tradehistory')({
  component: TradeHistoryPage,
})
