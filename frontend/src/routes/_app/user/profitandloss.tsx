import { createFileRoute } from '@tanstack/react-router'
import { NetPnlPage } from '@/components/user/NetPnlPage'

export const Route = createFileRoute('/_app/user/profitandloss')({
  component: NetPnlPage,
})
