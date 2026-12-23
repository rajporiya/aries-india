import { createFileRoute } from '@tanstack/react-router'
import { UserTagsPage } from '@/components/user/UserTagsPage'

export const Route = createFileRoute('/_app/user/StrategyTag')({
  component: UserTagsPage,
})
