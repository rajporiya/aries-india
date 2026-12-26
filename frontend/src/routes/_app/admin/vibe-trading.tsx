import { createFileRoute } from '@tanstack/react-router'
import { VibeTradingPage } from '@/components/admin/VibeTradingPage'

export const Route = createFileRoute('/_app/admin/vibe-trading')({
  component: VibeTradingPage,
})
