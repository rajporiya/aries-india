import { createFileRoute } from '@tanstack/react-router'
import { CouponsPage } from '@/components/admin/CouponsPage'

export const Route = createFileRoute('/_app/admin/Coupon')({
  component: CouponsPage,
})
