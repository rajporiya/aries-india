import { createFileRoute } from '@tanstack/react-router'
import { ScriptLogsPage } from '@/components/account/ScriptLogsPage'

export const Route = createFileRoute('/_app/user/script-logs')({
  component: ScriptLogsPage,
})
