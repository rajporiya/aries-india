import { createFileRoute } from '@tanstack/react-router'
import { BrokerAdvicePage } from '@/components/shared/BrokerAdvicePage'

export const Route = createFileRoute('/_app/broker-advice')({
  component: BrokerAdvicePage,
})
