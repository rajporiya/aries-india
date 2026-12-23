import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, LayoutGrid } from 'lucide-react'
import { api } from '@/lib/api'
import { fmtMoney } from '@/lib/utils'
import { PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, TagChip } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { EmptyRow, LoadingCard, NUM_TD, NUM_TH } from './shared'

function CountRow({ label, count, tone }: { label: string; count: ReactNode; tone: 'teal' | 'indigo' }) {
  return (
    <div className="flex items-center justify-between border-b border-dashed border-line2 py-[7px] text-[12.8px] text-ink2 last:border-b-0">
      <span>{label}</span>
      <Badge variant={tone}>{count}</Badge>
    </div>
  )
}

export function SuperPanelsPage() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    const d = await api('/superadmin/panel-count')
    setData(d && d.Status ? d : null)
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (!data) {
    return (
      <>
        <PageHeader title="All Panel Count" crumb="All Panel Count" />
        <LoadingCard text={loading ? 'Loading panel count…' : 'Unable to load panel count.'} />
      </>
    )
  }

  const s = data.summary || {}
  const panels: any[] = data.Data || []
  const byPlan: any[] = s.by_plan || []
  const bySegment: any[] = s.by_segment || []
  const roleCounts: Array<[string, any]> = Object.entries(s.role_counts || {})

  return (
    <>
      <PageHeader
        title="All Panel Count"
        crumb="All Panel Count"
        sub="Panels across all reseller admins, subadmins and clients — plan, segment, running limits and risk configuration"
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/pannel">
              <LayoutGrid className="size-3.5" /> Open Panel Track <ArrowRight className="size-3.5" />
            </Link>
          </Button>
        }
      />

      <KpiGrid>
        <KpiCard
          tone="blue"
          label="Total Panels"
          value={s.total_panels || 0}
          sub={`${s.clients || 0} clients · ${s.clients_without_panel || 0} without panel`}
        />
        <KpiCard tone="green" label="Trading On" value={s.trading_on || 0} sub="Client trading enabled" />
        <KpiCard tone="teal" label="Admin Signal On" value={s.admin_signal_on || 0} sub="Admin signals active" />
        <KpiCard
          tone="amber"
          label="Running Trades"
          value={`${s.running_trades || 0} / ${s.total_limits || 0}`}
          sub="Open trades / configured limits"
        />
      </KpiGrid>

      <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>By Plan</CardTitle>
          </CardHeader>
          {byPlan.map((x, i) => (
            <CountRow key={`${x.plan}-${i}`} label={x.plan} count={x.count} tone="teal" />
          ))}
          {byPlan.length === 0 && <span className="text-[11.5px] text-muted">No plans</span>}
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>By Segment</CardTitle>
          </CardHeader>
          {bySegment.map((x, i) => (
            <CountRow key={`${x.segment}-${i}`} label={x.segment} count={x.count} tone="indigo" />
          ))}
          {bySegment.length === 0 && <span className="text-[11.5px] text-muted">No segments</span>}
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Accounts</CardTitle>
          </CardHeader>
          {roleCounts.map(([role, n]) => (
            <div
              key={role}
              className="flex items-center justify-between border-b border-dashed border-line2 py-[7px] text-[12.8px] text-ink2 last:border-b-0"
            >
              <span className="capitalize">{role}</span>
              <b className="text-ink">{String(n)}</b>
            </div>
          ))}
          {roleCounts.length === 0 && <span className="text-[11.5px] text-muted">No accounts</span>}
        </Card>
      </div>

      <div className="overflow-auto rounded-xl border border-line bg-card shadow-card">
        <Table className="min-w-[1500px]">
          <THead>
            <TR className="hover:bg-transparent">
              <TH>USERNAME</TH>
              <TH>PLAN</TH>
              <TH>SEGMENT</TH>
              <TH>TRADING</TH>
              <TH>ADMIN SIGNAL</TH>
              <TH className={NUM_TH}>RUNNING/LIMIT</TH>
              <TH className={NUM_TH}>TRADE COUNT</TH>
              <TH className={NUM_TH}>CASH FUND</TH>
              <TH className={NUM_TH}>LOT</TH>
              <TH className={NUM_TH}>MAX PROFIT</TH>
              <TH className={NUM_TH}>MAX LOSS</TH>
              <TH>EXIT DAY</TH>
              <TH>AS STATUS</TH>
              <TH>STRATEGY TAG</TH>
            </TR>
          </THead>
          <TBody>
            {panels.map((p, i) => (
              <TR key={`${p.id ?? i}-${i}`}>
                <TD>
                  <b>@{p.username}</b>
                </TD>
                <TD>{p.plan || '—'}</TD>
                <TD>
                  <TagChip>{p.segment || 'NIFTY'}</TagChip>
                </TD>
                <TD>
                  <Badge variant={p.trading_status === 'On' ? 'green' : 'gray'}>{p.trading_status || '—'}</Badge>
                </TD>
                <TD>
                  <Badge variant={p.admin_status === 'On' ? 'blue' : 'gray'}>{p.admin_status || '—'}</Badge>
                </TD>
                <TD className={NUM_TD}>
                  {p.running_trade || 0} / {p.running_trade_limit || 0}
                </TD>
                <TD className={NUM_TD}>{p.trade_count || 0}</TD>
                <TD className={NUM_TD}>{fmtMoney(p.cash_fund || 0)}</TD>
                <TD className={NUM_TD}>{p.lot || 1}</TD>
                <TD className={NUM_TD}>{p.max_profit != null ? fmtMoney(p.max_profit) : '—'}</TD>
                <TD className={NUM_TD}>{p.max_loss != null ? fmtMoney(p.max_loss) : '—'}</TD>
                <TD className="whitespace-nowrap text-[11.5px]">{p.exit_day || '—'}</TD>
                <TD>
                  <Badge variant={p.as_status === 'On' ? 'green' : 'gray'}>{p.as_status || '—'}</Badge>
                </TD>
                <TD className="text-[11.5px]">{p.strategy_tag || '—'}</TD>
              </TR>
            ))}
            {panels.length === 0 && <EmptyRow colSpan={14} icon={<LayoutGrid />} title="No panels" />}
          </TBody>
        </Table>
      </div>
    </>
  )
}
