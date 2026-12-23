import { createFileRoute } from '@tanstack/react-router'
import { TradeAnalyticsPage } from '@/components/admin/TradeAnalyticsPage'

export const Route = createFileRoute('/_app/admin/analytics')({
  component: TradeAnalyticsPage,
})
