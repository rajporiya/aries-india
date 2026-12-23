import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, RefreshCw, TrendingDown, Trophy } from 'lucide-react'
import { api } from '@/lib/api'
import { toast } from '@/stores/ui'
import {
  addDaysStr,
  badgeToneForStatus,
  downloadTextFile,
  fmtMoney,
  istTodayStr,
  pnlCls,
  rowsToCsv,
} from '@/lib/utils'
import { PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { AreaChart, FlowBars, SignedBars } from '@/components/shared/Charts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PillTabs } from '@/components/ui/tabs'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

type Row = Record<string, any>

const INITIAL_FROM = '2026-11-01'

function TopTradesTable({ list, positive, empty }: { list: Row[]; positive: boolean; empty: string }) {
  return (
    <div className="overflow-auto">
      <Table>
        <THead>
          <TR className="hover:bg-transparent">
            <TH>#</TH>
            <TH>CLIENT / STRATEGY</TH>
            <TH>SYMBOL</TH>
            <TH>TYPE</TH>
            <TH className="text-right">P&amp;L</TH>
            <TH className="text-right">P&amp;L %</TH>
            <TH>REASON</TH>
          </TR>
        </THead>
        <TBody>
          {list.length === 0 ? (
            <TR className="hover:bg-transparent">
              <TD colSpan={7} className="border-b-0">
                <div className="px-4 py-7 text-center text-[12.5px] font-bold text-ink2">{empty}</div>
              </TD>
            </TR>
          ) : (
            list.map((t, i) => (
              <TR key={`${t.id ?? i}-${i}`}>
                <TD>{i + 1}</TD>
                <TD>
                  <b className="text-ink">@{t.username}</b>
                  <div className="text-[11.5px] text-muted">
                    {t.strategy}
                    {t.mode ? ` · ${t.mode}` : ''}
                  </div>
                </TD>
                <TD>{t.symbol}</TD>
                <TD>
                  <Badge variant={t.type === 'BUY' ? 'green' : 'red'}>{t.type}</Badge>
                </TD>
                <TD className={`text-right font-bold ${positive ? 'text-green' : 'text-red'}`}>{fmtMoney(t.pnl)}</TD>
                <TD className={`text-right ${positive ? 'text-green' : 'text-red'}`}>
                  {Number(t.pnl_pct) >= 0 ? '+' : ''}
                  {Number(t.pnl_pct || 0).toFixed(2)}%
                </TD>
                <TD>
                  <Badge variant="gray">{String(t.exit_reason || '—').replace('_', ' ')}</Badge>
                </TD>
              </TR>
            ))
          )}
        </TBody>
      </Table>
    </div>
  )
}

export function TradeAnalyticsPage() {
  const [initialTo] = useState(() => istTodayStr())
  const [fromInput, setFromInput] = useState(INITIAL_FROM)
  const [toInput, setToInput] = useState(initialTo)
  const [applied, setApplied] = useState({ from: INITIAL_FROM, to: initialTo })
  const [repTab, setRepTab] = useState<'weekly' | 'monthly'>('monthly')
  const [data, setData] = useState<Record<string, any> | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [failed, setFailed] = useState(false)
  const reqRef = useRef(0)

  const load = useCallback(async (from: string, to: string, spinner = false) => {
    const req = ++reqRef.current
    if (spinner) setRefreshing(true)
    else setLoading(true)
    const d = await api(
      `/analytics/overview?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    )
    if (req !== reqRef.current) return
    setLoading(false)
    setRefreshing(false)
    if (d && d.Status) {
      setData(d)
      setFailed(false)
    } else {
      setFailed(true)
      if (d && d.message) toast(d.message, 'error')
    }
  }, [])

  useEffect(() => {
    void load(INITIAL_FROM, initialTo)
    return () => {
      reqRef.current++
    }
  }, [load, initialTo])

  const generate = async () => {
    const from = fromInput || INITIAL_FROM
    const to = toInput || istTodayStr()
    setApplied({ from, to })
    await load(from, to, true)
    toast('Analytics refreshed', 'success')
  }

  const quick = (days: number) => {
    const to = istTodayStr()
    const from = addDaysStr(to, -Number(days))
    setFromInput(from)
    setToInput(to)
    setApplied({ from, to })
    void load(from, to, true)
  }

  const exportReport = () => {
    if (!data) return
    const reps = data.reports || {}
    const rep = reps[repTab] || reps.monthly || {}
    const rows: Row[] = rep.rows || []
    if (!rows.length) {
      toast('No report rows to export', 'warn')
      return
    }
    const cols = ['Client', 'Name', 'Plan', 'Status', 'Trades', 'Wins', 'Win Rate %', 'Net P&L', 'Revenue', 'Service End']
    const csv = rowsToCsv(
      cols,
      rows.map((r) => [
        `@${r.username}`,
        r.name ?? '',
        r.plan ?? '',
        r.status ?? '',
        r.trades ?? '',
        r.wins ?? '',
        r.win_rate ?? '',
        r.pnl ?? '',
        r.revenue ?? '',
        r.service_end ?? '',
      ]),
    )
    downloadTextFile(`Client_Report_${repTab}_${istTodayStr()}.csv`, csv)
    toast('Client report CSV exported', 'success')
  }

  const header = (
    <PageHeader
      title="Trade Analytics"
      crumb="Trade Analytics"
      sub="Revenue analytics, P&L bar chart, equity curve, drawdown, top 5 profit / loss and weekly / monthly client reports — computed from live database trades, plans & payments"
      actions={
        <>
          <Badge variant="indigo">Admin</Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load(applied.from, applied.to, true)}
            disabled={refreshing}
          >
            <RefreshCw className={refreshing ? 'size-3.5 animate-spin' : 'size-3.5'} /> Refresh
          </Button>
        </>
      }
    />
  )

  if (!data) {
    return (
      <>
        {header}
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          {loading ? 'Loading trade analytics…' : failed ? 'Unable to load analytics for this account.' : 'No analytics data.'}
        </div>
      </>
    )
  }

  const s = data.summary || {}
  const rev = data.revenue || {}
  const pnl = data.pnl || {}
  const top = data.top || {}
  const reps = data.reports || {}
  const rep = reps[repTab] || reps.monthly || { rows: [], totals: {}, label: '' }
  const repRows: Row[] = rep.rows || []
  const totals = rep.totals || {}
  const revItems = (rev.monthly || []).map((m: Row) => ({
    month: m.month,
    total: m.total,
    collected: m.collected,
    mrr: m.mrr,
  }))
  const eqPts = (pnl.equity || []).map((p: Row) => ({ time: String(p.label ?? ''), value: Number(p.value) || 0 }))
  const ddPts = (pnl.drawdown || []).map((p: Row) => ({ time: String(p.label ?? ''), value: Number(p.value) || 0 }))

  return (
    <>
      {header}

      <div className="mb-4 rounded-[14px] border border-line bg-card px-[18px] py-3.5 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11.5px] font-bold text-muted">PERIOD</span>
            <Input
              type="date"
              aria-label="From date"
              value={fromInput}
              onChange={(e) => setFromInput(e.target.value)}
              className="w-auto"
            />
            <span className="text-[11.5px] text-muted">to</span>
            <Input
              type="date"
              aria-label="To date"
              value={toInput}
              onChange={(e) => setToInput(e.target.value)}
              className="w-auto"
            />
            <Button variant="teal" size="sm" onClick={() => void generate()} disabled={refreshing}>
              Generate
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => quick(30)} disabled={refreshing}>
              Last 30 days
            </Button>
            <Button variant="outline" size="sm" onClick={() => quick(90)} disabled={refreshing}>
              Last 90 days
            </Button>
          </div>
        </div>
      </div>

      <KpiGrid>
        <KpiCard
          label="Collected Revenue"
          value={fmtMoney(s.collected_total || 0)}
          sub={`${s.payments_count || 0} paid payments in period`}
          tone="green"
        />
        <KpiCard
          label="Booked Revenue"
          value={fmtMoney(s.booked_revenue || 0)}
          sub={`MRR ${fmtMoney(s.mrr || 0)} · ARR ${fmtMoney(s.arr || 0)}`}
          tone="teal"
        />
        <KpiCard
          label="Active Subscribers"
          value={s.active_subscribers || 0}
          sub={`of ${s.total_clients || 0} clients`}
          tone="blue"
        />
        <KpiCard
          label="Trades"
          value={s.trades || 0}
          sub={`Win rate ${Number(s.win_rate || 0).toFixed(1)}%`}
          tone="indigo"
        />
        <KpiCard
          label="Net P&L"
          value={fmtMoney(s.net_pnl || 0)}
          sub="Closed trades in range"
          tone={Number(s.net_pnl) >= 0 ? 'green' : 'red'}
        />
        <KpiCard
          label="Max Drawdown"
          value={fmtMoney(s.max_drawdown || 0)}
          sub="Peak-to-trough on trade equity"
          tone="amber"
        />
      </KpiGrid>

      <div className="mb-4 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
        <div className="mb-2.5 flex flex-wrap items-center gap-2.5 text-sm font-extrabold text-ink">
          Revenue Analytics
          <span className="text-[11.5px] font-medium text-muted">
            Collected payments + active-plan MRR baseline (monthly)
          </span>
        </div>
        <div className="overflow-x-auto pb-1">
          <FlowBars items={revItems} labelKey="month" valueKey="total" />
        </div>
        <div className="mt-2.5 flex flex-wrap gap-4 text-[11.5px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-full bg-teal" /> Active-plan MRR baseline:{' '}
            <b className="text-ink2">{fmtMoney(s.mrr || 0)}</b>/mo
          </span>
          <span>
            Collected in period: <b className="text-ink2">{fmtMoney(s.collected_total || 0)}</b>
          </span>
          <span>
            Total clients: <b className="text-ink2">{s.total_clients || 0}</b>
          </span>
        </div>
      </div>

      <div className="mb-4 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
        <div className="mb-2.5 flex flex-wrap items-center gap-2.5 text-sm font-extrabold text-ink">
          Daily P&amp;L
          <span className="text-[11.5px] font-medium text-muted">Realised P&L per trading day in selected period</span>
        </div>
        <div className="overflow-x-auto pb-1">
          <SignedBars items={pnl.daily || []} labelKey="date" valueKey="pnl" />
        </div>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
          <div className="mb-1.5 flex flex-wrap items-center gap-2.5 text-[13px] font-extrabold text-ink">
            Equity Curve <span className="text-[11.5px] font-medium text-muted">Cumulative P&amp;L</span>
          </div>
          <AreaChart points={eqPts} color="#0d9488" />
        </div>
        <div className="min-w-0 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
          <div className="mb-1.5 flex flex-wrap items-center gap-2.5 text-[13px] font-extrabold text-ink">
            Drawdown <span className="text-[11.5px] font-medium text-muted">Below equity peak</span>
          </div>
          <AreaChart points={ddPts} color="#e11d48" />
        </div>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-3">
            <div className="flex items-center gap-2 text-[12.5px] font-extrabold text-ink">
              <Trophy className="size-4 text-amber" /> Top 5 Profit Trades
            </div>
            <span className="text-[11.5px] text-muted">Highest P&amp;L</span>
          </div>
          <TopTradesTable list={top.profit || []} positive empty="No trades in this period" />
        </div>
        <div className="min-w-0 overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-3">
            <div className="flex items-center gap-2 text-[12.5px] font-extrabold text-ink">
              <TrendingDown className="size-4 text-red" /> Top 5 Loss Trades
            </div>
            <span className="text-[11.5px] text-muted">Biggest drawdowns</span>
          </div>
          <TopTradesTable list={top.loss || []} positive={false} empty="No losing trades in this period" />
        </div>
      </div>

      <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <b className="text-[12.5px] font-extrabold text-ink">Client Reports</b>
            <PillTabs
              size="sm"
              className="mb-0"
              value={repTab}
              onChange={(k) => setRepTab(k === 'weekly' ? 'weekly' : 'monthly')}
              items={[
                { key: 'weekly', label: 'Weekly' },
                { key: 'monthly', label: 'Monthly' },
              ]}
            />
            <span className="text-[11.5px] text-muted">
              {rep.label || ''} ({rep.from || ''} → {rep.to || ''})
            </span>
          </div>
          <Button variant="outline" size="sm" onClick={exportReport}>
            <Download className="size-3.5" /> Export CSV
          </Button>
        </div>
        <div className="overflow-auto">
          <Table className="min-w-[1000px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>CLIENT</TH>
                <TH>PLAN</TH>
                <TH>STATUS</TH>
                <TH className="text-right">TRADES</TH>
                <TH className="text-right">WINS</TH>
                <TH className="text-right">WIN %</TH>
                <TH className="text-right">NET P&amp;L</TH>
                <TH className="text-right">REVENUE</TH>
                <TH>SERVICE END</TH>
              </TR>
            </THead>
            <TBody>
              {repRows.length === 0 ? (
                <TR className="hover:bg-transparent">
                  <TD colSpan={9} className="border-b-0">
                    <div className="px-4 py-7 text-center text-[12.5px] font-bold text-ink2">No clients</div>
                  </TD>
                </TR>
              ) : (
                repRows.map((r, i) => (
                  <TR key={`${r.username ?? i}-${i}`}>
                    <TD>
                      <b className="text-ink">@{r.username}</b>
                      <div className="text-[11.5px] text-muted">{r.name || ''}</div>
                    </TD>
                    <TD>{r.plan}</TD>
                    <TD>
                      <Badge variant={badgeToneForStatus(r.status)}>{r.status}</Badge>
                    </TD>
                    <TD className="text-right">{r.trades}</TD>
                    <TD className="text-right">{r.wins}</TD>
                    <TD className="text-right">{Number(r.win_rate || 0).toFixed(1)}%</TD>
                    <TD className={`text-right font-bold ${pnlCls(r.pnl)}`}>{fmtMoney(r.pnl)}</TD>
                    <TD className="text-right">{fmtMoney(r.revenue)}</TD>
                    <TD className="whitespace-nowrap text-[11.5px]">{r.service_end || '—'}</TD>
                  </TR>
                ))
              )}
            </TBody>
            <tfoot>
              <tr className="bg-soft font-extrabold">
                <TD colSpan={3} className="border-b-0 text-ink">
                  TOTAL ({totals.clients || 0} clients · {totals.active || 0} active)
                </TD>
                <TD className="border-b-0 text-right text-ink">{totals.trades || 0}</TD>
                <TD className="border-b-0" />
                <TD className="border-b-0" />
                <TD className={`border-b-0 text-right text-ink ${pnlCls(totals.pnl)}`}>{fmtMoney(totals.pnl)}</TD>
                <TD className="border-b-0 text-right text-ink">{fmtMoney(totals.revenue)}</TD>
                <TD className="border-b-0" />
              </tr>
            </tfoot>
          </Table>
        </div>
      </div>
    </>
  )
}
