import { createFileRoute } from '@tanstack/react-router'
import { SuperPanelsPage } from '@/components/superadmin/SuperPanelsPage'

export const Route = createFileRoute('/_app/superadmin/panels')({
  component: SuperPanelsPage,
})
