import { createFileRoute } from '@tanstack/react-router'
import { SignalCopyPage } from '@/components/admin/SignalCopyPage'

export const Route = createFileRoute('/_app/admin/signal-copy')({
  component: SignalCopyPage,
})
