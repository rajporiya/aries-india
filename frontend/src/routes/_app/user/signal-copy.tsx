import { createFileRoute } from '@tanstack/react-router'
import { UserSignalCopyPage } from '@/components/user/UserSignalCopyPage'

export const Route = createFileRoute('/_app/user/signal-copy')({
  component: UserSignalCopyPage,
})
