import { createFileRoute } from '@tanstack/react-router'
import { RuleStrategiesPage } from '@/components/admin/RuleStrategiesPage'

export const Route = createFileRoute('/_app/admin/rule-strategies')({
  component: RuleStrategiesPage,
})
