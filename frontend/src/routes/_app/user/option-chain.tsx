import { createFileRoute } from '@tanstack/react-router'
import { OptionChainPage } from '@/components/admin/OptionChainPage'

export const Route = createFileRoute('/_app/user/option-chain')({
  component: OptionChainPage,
})
