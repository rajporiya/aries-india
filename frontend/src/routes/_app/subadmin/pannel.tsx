import { createFileRoute } from '@tanstack/react-router'
import { PanelTrackPage } from '@/components/admin/PanelTrackPage'

export const Route = createFileRoute('/_app/subadmin/pannel')({
  component: PanelTrackPage,
})
