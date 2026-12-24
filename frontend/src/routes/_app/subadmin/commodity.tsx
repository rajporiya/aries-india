import { createFileRoute } from '@tanstack/react-router'
import { CommodityMarketPage } from '@/components/admin/CommodityMarketPage'

export const Route = createFileRoute('/_app/subadmin/commodity')({
  component: CommodityMarketPage,
})
