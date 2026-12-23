import { createFileRoute } from '@tanstack/react-router'
import { SuperApiInfoPage } from '@/components/superadmin/SuperApiInfoPage'

export const Route = createFileRoute('/_app/superadmin/api-info')({
  component: SuperApiInfoPage,
})
