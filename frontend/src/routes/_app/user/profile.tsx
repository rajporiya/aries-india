import { createFileRoute } from '@tanstack/react-router'
import { ProfilePage } from '@/components/account/ProfilePage'

export const Route = createFileRoute('/_app/user/profile')({
  component: ProfilePage,
})
