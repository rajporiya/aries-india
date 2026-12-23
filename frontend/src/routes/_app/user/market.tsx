import { createFileRoute } from '@tanstack/react-router'
import { LiveMarketPage } from '@/components/admin/LiveMarketPage'

export const Route = createFileRoute('/_app/user/market')({
  component: LiveMarketPage,
})
