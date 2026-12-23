import { createFileRoute } from '@tanstack/react-router'
import { BacktestPage } from '@/components/admin/BacktestPage'

export const Route = createFileRoute('/_app/user/backtest')({
  component: BacktestPage,
})
