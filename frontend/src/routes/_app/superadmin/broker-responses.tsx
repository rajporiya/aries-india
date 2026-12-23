import { createFileRoute } from '@tanstack/react-router'
import { SuperBrokerResponsesPage } from '@/components/superadmin/SuperBrokerResponsesPage'

export const Route = createFileRoute('/_app/superadmin/broker-responses')({
  component: SuperBrokerResponsesPage,
})
