import { createFileRoute } from '@tanstack/react-router'
import { QaPage } from '@/components/shared/QaPage'

export const Route = createFileRoute('/_app/subadmin/qa')({
  component: QaPage,
})
