import { createFileRoute } from '@tanstack/react-router'
import { StrategyTagPage } from '@/components/admin/StrategyTagPage'

export const Route = createFileRoute('/_app/admin/Strategy-tag')({
  component: StrategyTagPage,
})
