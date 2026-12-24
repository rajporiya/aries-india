import { createFileRoute } from '@tanstack/react-router'
import { StrategyWinRatePage } from '@/components/admin/StrategyWinRatePage'

export const Route = createFileRoute('/_app/admin/strategy-win-rate')({
  component: StrategyWinRatePage,
})
