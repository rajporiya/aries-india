import { createFileRoute } from '@tanstack/react-router'
import { EditProfilePage } from '@/components/account/EditProfilePage'

export const Route = createFileRoute('/_app/user/edit-profile')({
  component: EditProfilePage,
})
