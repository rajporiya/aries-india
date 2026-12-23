import { createFileRoute } from '@tanstack/react-router'
import { OptionChainPage } from '@/components/admin/OptionChainPage'

export const Route = createFileRoute('/_app/subadmin/option-chain')({
  component: OptionChainPage,
})
