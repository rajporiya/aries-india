import { createFileRoute } from '@tanstack/react-router'
import { SignalsPage } from '@/components/admin/SignalsPage'

export const Route = createFileRoute('/_app/admin/signals')({
  component: SignalsPage,
})
