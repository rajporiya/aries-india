import { createFileRoute } from '@tanstack/react-router'
import { BrokerGuidesPage } from '@/components/shared/BrokerGuidesPage'

export const Route = createFileRoute('/_app/broker-guides')({
  component: BrokerGuidesPage,
})
