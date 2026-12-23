import { createFileRoute } from '@tanstack/react-router'
import { SubadminsPage } from '@/components/admin/SubadminsPage'

export const Route = createFileRoute('/_app/admin/allSubadmin')({
  component: SubadminsPage,
})
