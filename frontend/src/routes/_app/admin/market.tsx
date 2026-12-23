import { createFileRoute } from '@tanstack/react-router'
import { LiveMarketPage } from '@/components/admin/LiveMarketPage'

export const Route = createFileRoute('/_app/admin/market')({
  component: LiveMarketPage,
})
