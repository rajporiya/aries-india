import { createFileRoute } from '@tanstack/react-router'
import { AiResearchPage } from '@/components/admin/AiResearchPage'

export const Route = createFileRoute('/_app/admin/ai-research')({
  component: AiResearchPage,
})
