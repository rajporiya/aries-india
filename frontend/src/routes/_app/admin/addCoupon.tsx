import { createFileRoute } from '@tanstack/react-router'
import { CouponAddPage } from '@/components/admin/CouponsPage'

export const Route = createFileRoute('/_app/admin/addCoupon')({
  component: CouponAddPage,
})
