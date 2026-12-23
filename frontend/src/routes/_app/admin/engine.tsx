import { createFileRoute } from '@tanstack/react-router'
import { EngineWorkerPage } from '@/components/admin/EngineWorkerPage'

export const Route = createFileRoute('/_app/admin/engine')({
  component: EngineWorkerPage,
})
