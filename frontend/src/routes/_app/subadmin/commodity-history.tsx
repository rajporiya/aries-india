import { createFileRoute } from '@tanstack/react-router'
import { TradeHistoryPage } from '@/components/admin/TradeHistoryPage'

function CommodityTradeHistoryRoute() {
  return <TradeHistoryPage commodityOnly />
}

export const Route = createFileRoute('/_app/subadmin/commodity-history')({
  component: CommodityTradeHistoryRoute,
})
