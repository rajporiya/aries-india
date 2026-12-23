import { createFileRoute } from '@tanstack/react-router'
import { SubscribePage } from '@/components/user/SubscribePage'

export const Route = createFileRoute('/_app/user/subscribe')({
  component: SubscribePage,
})
