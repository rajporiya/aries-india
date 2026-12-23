import { createFileRoute } from '@tanstack/react-router'
import { TradeResponsePage } from '@/components/admin/TradeResponsePage'

export const Route = createFileRoute('/_app/admin/trade-response')({
  component: TradeResponsePage,
})
