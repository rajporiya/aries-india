import { createFileRoute } from '@tanstack/react-router'
import { ServiceReportPage } from '@/components/account/ServiceReportPage'

export const Route = createFileRoute('/_app/user/service-report')({
  component: ServiceReportPage,
})
