import { createFileRoute } from '@tanstack/react-router'
import { ChangePasswordPage } from '@/components/account/ChangePasswordPage'

export const Route = createFileRoute('/_app/user/change-password')({
  component: ChangePasswordPage,
})
