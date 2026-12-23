import { createFileRoute } from '@tanstack/react-router'
import { MasterAccountPage } from '@/components/account/MasterAccountPage'

export const Route = createFileRoute('/_app/user/master-account')({
  component: MasterAccountPage,
})
