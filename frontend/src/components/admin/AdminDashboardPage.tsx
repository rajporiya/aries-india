import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Activity, History, Radio, TriangleAlert, Users } from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtMoney, istTodayStr, pnlCls } from '@/lib/utils'
import { PageHeader } from '@/components/shared/PageHeader'
import { FlowBars, SignedBars } from '@/components/shared/Charts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

const COLS = ['Scalping', 'Option Strategy', 'Pattern', 'ChartingPlatform'] as const
const COL_LABEL: Record<string, string> = {
  Scalping: 'Scalping',
  'Option Strategy': 'Option',
  Pattern: 'Pattern',
  ChartingPlatform: 'Charting',
}

function AccountCard({
  title,
  accent,
  a,
}: {
  title: string
  accent: string
  a: { total?: number; active?: number; expired?: number }
}) {
  return (
    <div className="relative min-w-0 overflow-hidden rounded-[14px] border border-line bg-card px-4 py-[15px] shadow-card">
      <div className={cn('absolute inset-x-0 top-0 h-1 bg-linear-to-r', accent)} />
      <h3 className="mb-2.5 text-[15px] font-extrabold text-ink">{title}</h3>
      {[
        ['Total', a.total ?? 0, 'bg-blue-500'],
        ['Active', a.active ?? 0, 'bg-emerald-500'],
        ['Expired', a.expired ?? 0, 'bg-red-500'],
      ].map(([label, value, dot]) => (
        <div key={label as string} className="flex items-center justify-between gap-2 border-b border-dashed border-line2 py-[5px] text-[12.8px] text-ink2 last:border-b-0">
          <span className="flex items-center">
            <span className={cn('mr-1.5 inline-block size-2 rounded-full', dot as string)} />
            {label}
          </span>
          <b className="text-[15px] font-extrabold text-ink">{value as number}</b>
        </div>
      ))}
    </div>
  )
}

function AnalyticsCard({ title, obj }: { title: string; obj?: Record<string, number> }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-card px-[15px] py-[13px] shadow-card">
      <h4 className="mb-[9px] text-xs font-extrabold uppercase tracking-[.6px] text-teal-d">{title}</h4>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {COLS.map((c) => (
          <div key={c} className="rounded-lg border border-line2 bg-soft px-[9px] py-[7px] text-center">
            <div className="text-[10px] font-bold uppercase tracking-[.4px] text-muted">{COL_LABEL[c]}</div>
            <div className="mt-px text-base font-extrabold text-ink">{obj?.[c] ?? 0}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function AdminDashboardPage() {
  const [fromInput, setFromInput] = useState('2026-12-01')
  const [toInput, setToInput] = useState(istTodayStr())
  const [range, setRange] = useState({ from: '2026-12-01', to: istTodayStr() })
  const [data, setData] = useState<any>(null)
  const [analytics, setAnalytics] = useState<any>({})
  const [overview, setOverview] = useState<any>({})
  const [notification, setNotification] = useState<any>({})
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    ;(async () => {
      const [d, an, anv, notif] = await Promise.all([
        api('/admindashboardData'),
        api('/admindashboardtrade', 'POST', { From_date: range.from, To_date: range.to }),
        api('/analytics/overview?from=' + encodeURIComponent(range.from) + '&to=' + encodeURIComponent(range.to)),
        api('/notifications'),
      ])
      if (cancelled) return
      if (d?.Status) setData(d)
      setAnalytics(an || {})
      setOverview(anv || {})
      setNotification(notif || {})
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [range])

  if (!data) {
    return (
      <>
        <PageHeader title="Dashboard" sub="Overview of accounts, trading activity and revenue" actions={<Badge variant="teal">Admin Panel</Badge>} />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          {loading ? 'Loading dashboard…' : 'Unable to load dashboard data.'}
        </div>
      </>
    )
  }

  const acc = data.accounts || { live: {}, demo: {}, trial: {} }
  const totalActive = (acc.live?.active || 0) + (acc.demo?.active || 0) + (acc.trial?.active || 0)
  const expiring = notification.expiring || []
  const summary = overview.summary || {}
  const monthlyRevenue = (overview.revenue?.monthly || []).map((m: any) => ({ month: m.month, total: m.total }))
  const dailyPnl = overview.pnl?.daily || []
  const recent = data.recent_activity || []

  return (
    <>
      <PageHeader
        title="Dashboard"
        sub="Overview of accounts, trading activity and revenue"
        actions={<Badge variant="teal">Admin Panel</Badge>}
      />

      <div className="mb-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <AccountCard title="Live Account" accent="from-[#0d9488] to-[#06b6d4]" a={acc.live} />
        <AccountCard title="Free Demo Account" accent="from-amber-500 to-orange-500" a={acc.demo} />
        <AccountCard title="Three Days Live Account" accent="from-indigo-500 to-purple-500" a={acc.trial} />
        <div className="relative min-w-0 overflow-hidden rounded-[14px] border border-line bg-card px-4 py-[15px] shadow-card">
          <div className="absolute inset-x-0 top-0 h-1 bg-linear-to-r from-teal to-cyan" />
          <h3 className="mb-2.5 text-[15px] font-extrabold text-ink">Administrator</h3>
          {[
            ['Total Revenue', fmtMoney(data.revenue)],
            ['Total Clients', data.total_clients ?? 0],
            ['Total Trades', data.total_trades ?? 0],
          ].map(([label, value]) => (
            <div key={label} className="flex items-center justify-between gap-2 border-b border-dashed border-line2 py-[5px] text-[12.8px] text-ink2 last:border-b-0">
              <span>{label}</span>
              <b className="text-[15px] font-extrabold text-ink">{value}</b>
            </div>
          ))}
        </div>
      </div>

      <div className="mb-4 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <h3 className="text-sm font-extrabold text-ink">Trade Analytics Filter</h3>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-ink2">
            From
            <Input type="date" value={fromInput} onChange={(e) => setFromInput(e.target.value)} className="h-auto w-auto px-2 py-[5px]" />
            To
            <Input type="date" value={toInput} onChange={(e) => setToInput(e.target.value)} className="h-auto w-auto px-2 py-[5px]" />
            <Button variant="teal" size="sm" onClick={() => setRange({ from: fromInput, to: toInput })}>
              Generate
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <AnalyticsCard title="Total Trade" obj={analytics.total} />
          <AnalyticsCard title="Mock Trade" obj={analytics.mock} />
          <AnalyticsCard title="Live Trade" obj={analytics.live} />
        </div>
      </div>

      {expiring.length > 0 && (
        <Link
          to="/admin/reports"
          className="mb-4 block rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed text-amber-800 hover:brightness-[.99] dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200"
        >
          <TriangleAlert className="mr-1 inline size-4" /> <b>{expiring.length} client{expiring.length === 1 ? '' : 's'} expiring within {notification.days} day(s):</b>{' '}
          {expiring.map((x: any, i: number) => (
            <span key={x.username}>
              {i > 0 ? ' • ' : ''}
              {x.username} ({x.service_end} • {x.days_left}d)
            </span>
          ))}{' '}
          — click to open Reports &amp; Expiry Alerts
        </Link>
      )}

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
          <div className="mb-2.5 flex flex-wrap items-center gap-2.5 text-sm font-extrabold text-ink">
            Revenue Analytics
            <span className="text-[11.5px] font-medium text-muted">
              Collected payments + active-plan MRR • {monthlyRevenue.length ? 'monthly' : 'no payments yet'}
            </span>
            <Link to="/admin/analytics" className="ml-auto text-[11.5px] font-bold text-cyan hover:underline">
              Open Trade Analytics →
            </Link>
          </div>
          <FlowBars items={monthlyRevenue} labelKey="month" valueKey="total" />
          <div className="mt-2 flex flex-wrap gap-4 text-[11.5px] text-muted">
            <span>
              MRR <b className="text-ink2">{fmtMoney(summary.mrr || 0)}</b>
            </span>
            <span>
              Booked <b className="text-ink2">{fmtMoney(summary.booked_revenue || 0)}</b>
            </span>
            <span>
              Collected <b className="text-ink2">{fmtMoney(summary.collected_total || 0)}</b>
            </span>
            <span>
              Net P&amp;L <b className={pnlCls(summary.net_pnl || 0)}>{fmtMoney(summary.net_pnl || 0)}</b>
            </span>
          </div>
        </div>
        <div className="min-w-0 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
          <div className="mb-2.5 flex flex-wrap items-center gap-2.5 text-sm font-extrabold text-ink">
            Daily P&amp;L
            <span className="text-[11.5px] font-medium text-muted">Equity &amp; drawdown summary</span>
            <Link to="/admin/analytics" className="ml-auto text-[11.5px] font-bold text-cyan hover:underline">
              Equity Curve →
            </Link>
          </div>
          <SignedBars items={dailyPnl} labelKey="date" valueKey="pnl" />
          <div className="mt-2 flex flex-wrap gap-4 text-[11.5px] text-muted">
            <span>
              Trades <b className="text-ink2">{summary.trades || 0}</b>
            </span>
            <span>
              Win rate <b className="text-ink2">{Number(summary.win_rate || 0).toFixed(1)}%</b>
            </span>
            <span>
              Max drawdown <b className="text-red">{fmtMoney(summary.max_drawdown || 0)}</b>
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
          <div className="mb-2.5 flex items-center gap-2.5 text-sm font-extrabold text-ink">
            Recent Activity <span className="text-[11.5px] font-medium text-muted">Latest logins / logouts</span>
          </div>
          <div className="overflow-auto">
            <Table className="min-w-[420px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>USER / ROLE</TH>
                  <TH>ACTION</TH>
                  <TH>DATE &amp; TIME</TH>
                </TR>
              </THead>
              <TBody>
                {recent.map((a: any, i: number) => (
                  <TR key={i}>
                    <TD>
                      <b>{a.user}</b>
                      <div className="text-[11.5px] text-muted">{a.role}</div>
                    </TD>
                    <TD>
                      <Badge variant={a.action === 'Login' ? 'green' : a.action === 'Logout' ? 'gray' : 'blue'}>{a.action}</Badge>
                    </TD>
                    <TD className="whitespace-nowrap">{a.created_at}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        </div>

        <div className="min-w-0 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
          <div className="mb-2.5 text-sm font-extrabold text-ink">Quick Summary</div>
          <div className="mb-3 flex flex-wrap gap-2.5">
            {[
              ['Total PnL (period)', fmtMoney(analytics.total_pnl || 0), pnlCls(analytics.total_pnl || 0)],
              ['Active accounts', `${totalActive} / ${data.total_clients ?? 0}`, 'text-ink'],
              ['Renewal alerts', String(Math.max(0, (acc.live?.expired || 0) + (acc.demo?.expired || 0) + (acc.trial?.expired || 0))), 'text-amber'],
            ].map(([label, value, tone]) => (
              <div key={label} className="min-w-[120px] flex-1 rounded-[10px] border border-line2 bg-soft px-3 py-[9px]">
                <div className="text-[10px] font-extrabold uppercase tracking-[.5px] text-muted">{label}</div>
                <div className={cn('mt-px text-[17px] font-extrabold', tone)}>{value}</div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {[
              { to: '/admin/strategygroup', label: 'Strategy Bot', icon: Activity },
              { to: '/admin/clientservice', label: 'Clients', icon: Users },
              { to: '/admin/tradehistory', label: 'Trade History', icon: History },
              { to: '/admin/signals', label: 'Signals', icon: Radio },
            ].map((x) => (
              <Link
                key={x.to}
                to={x.to}
                className="flex items-center gap-2 rounded-xl border border-line2 bg-soft px-3.5 py-3 text-[12.5px] font-bold text-ink transition-colors hover:border-teal/35 hover:bg-teal/5"
              >
                <x.icon className="size-[17px] text-cyan" />
                {x.label}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </>
  )
}
