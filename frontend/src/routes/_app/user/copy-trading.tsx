import { createFileRoute } from '@tanstack/react-router'
import { CopyTradingPage } from '@/components/account/CopyTradingPage'

export const Route = createFileRoute('/_app/user/copy-trading')({
  component: CopyTradingPage,
})
