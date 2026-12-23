import { createFileRoute } from '@tanstack/react-router'
import { StrategyBotPage } from '@/components/admin/StrategyBotPage'

export const Route = createFileRoute('/_app/admin/strategygroup')({
  component: StrategyBotPage,
})
