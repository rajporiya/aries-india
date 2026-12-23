import { createFileRoute } from '@tanstack/react-router'
import { StrategyTodayPage } from '@/components/admin/StrategyTodayPage'

export const Route = createFileRoute('/_app/admin/strategy-today')({
  component: StrategyTodayPage,
})
