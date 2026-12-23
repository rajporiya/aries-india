import { createFileRoute } from '@tanstack/react-router'
import { SuperOffersPage } from '@/components/superadmin/SuperOffersPage'

export const Route = createFileRoute('/_app/superadmin/offers')({
  component: SuperOffersPage,
})
