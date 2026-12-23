import { createFileRoute } from '@tanstack/react-router'
import { DescriptionPage } from '@/components/user/DescriptionPage'

export const Route = createFileRoute('/_app/user/discription')({
  component: DescriptionPage,
})
