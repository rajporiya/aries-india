import { createFileRoute } from '@tanstack/react-router'
import { AiResearchPage } from '@/components/admin/AiResearchPage'

function TradingAgentGitRepoPage() {
  return (
    <AiResearchPage
      pageTitle="Treding Agent Git Repo"
      pageCrumb="Treding Agent Git Repo"
      pageSub="TradingAgents by Tauric Research (github.com/tauricresearch/tradingagents) — pick any AI provider & model, enter your requirement and start multi-agent research"
      repoLink
    />
  )
}

export const Route = createFileRoute('/_app/admin/trading-agent-git-repo')({
  component: TradingAgentGitRepoPage,
})
