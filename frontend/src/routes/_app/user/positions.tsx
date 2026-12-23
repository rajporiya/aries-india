import { createFileRoute } from '@tanstack/react-router'
import { PositionsPage } from '@/components/user/PositionsPage'

export const Route = createFileRoute('/_app/user/positions')({
  component: PositionsPage,
})
