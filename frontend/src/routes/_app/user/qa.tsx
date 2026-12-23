import { createFileRoute } from '@tanstack/react-router'
import { QaPage } from '@/components/shared/QaPage'

export const Route = createFileRoute('/_app/user/qa')({
  component: QaPage,
})
