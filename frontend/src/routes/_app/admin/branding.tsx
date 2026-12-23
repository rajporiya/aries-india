import { createFileRoute } from '@tanstack/react-router'
import { BrandingPage } from '@/components/admin/BrandingPage'

export const Route = createFileRoute('/_app/admin/branding')({
  component: BrandingPage,
})
