import { useCallback, useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Bot, CreditCard, History, LayoutGrid, LifeBuoy, RefreshCw, Users, type LucideIcon } from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtMoney, pnlCls, shortDT } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth'
import { PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

const TRADE_HISTORY_PATH: string = '/subadmin/trade-history'

const QUICK_ACTIONS: Array<{ to: string; label: string; icon: LucideIcon }> = [
  { to: '/subadmin/allclient', label: 'Clients', icon: Users },
  { to: TRADE_HISTORY_PATH, label: 'Trade History', icon: History },
  { to: '/subadmin/groups', label: 'Strategy Bot (View)', icon: Bot },
  { to: '/subadmin/pannel', label: 'Panel Track', icon: LayoutGrid },
  { to: '/subadmin/AllPlan', label: 'All Plan', icon: CreditCard },
  { to: '/subadmin/tickets', label: 'Tickets', icon: LifeBuoy },
]

export function SubadminDashboardPage() {
  const user = useAuthStore((s) => s.user)
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const d = await api('/subadmindashboard')
    if (!d || d.Status === false) {
      setError(d?.message || 'Unable to load dashboard data.')
      setLoading(false)
      return
    }
    setData(d)
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const welcome = `Welcome back, ${user?.name || user?.username || ''} · SubAdmin Panel`

  if (!data) {
    return (
      <>
        <PageHeader title="Dashboard" crumb="Dashboard" sub={welcome} actions={<Badge variant="teal">SubAdmin</Badge>} />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          {loading ? (
            'Loading dashboard…'
          ) : (
            <>
              <div className="text-[13.5px] font-bold text-ink2">Unable to load dashboard</div>
              <div className="mt-1">{error}</div>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
                <RefreshCw className="size-3.5" /> Retry
              </Button>
            </>
          )}
        </div>
      </>
    )
  }

  const recent: any[] = data.recent || []
  const pnl = data.pnl || 0

  return (
    <>
      <PageHeader title="Dashboard" crumb="Dashboard" sub={welcome} actions={<Badge variant="teal">SubAdmin</Badge>} />

      <KpiGrid>
        <KpiCard
          label="My Clients"
          value={data.clients ?? 0}
          sub={`${data.active ?? 0} active · ${data.expired ?? 0} expired`}
          tone="blue"
        />
        <KpiCard label="Active Clients" value={data.active ?? 0} sub="Service running" tone="green" />
        <KpiCard label="Total Trades" value={data.trades ?? 0} sub="All allotted strategies" tone="teal" />
        <KpiCard label="Total P&L" value={fmtMoney(pnl)} sub="Client trades" tone={pnl >= 0 ? 'green' : 'red'} />
      </KpiGrid>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2.5 text-sm font-extrabold text-ink">
            Recent Client Trades
            <Link to={TRADE_HISTORY_PATH} className="text-[11.5px] font-bold text-cyan hover:underline">
              View all →
            </Link>
          </div>
          <div className="overflow-auto">
            <Table className="min-w-[480px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>CLIENT</TH>
                  <TH>FAMILY</TH>
                  <TH>STRATEGY</TH>
                  <TH>PNL</TH>
                  <TH>TIME</TH>
                </TR>
              </THead>
              <TBody>
                {recent.length ? (
                  recent.map((t: any, i: number) => (
                    <TR key={`${t.username}-${t.created_at}-${i}`}>
                      <TD>
                        <b className="text-ink">@{t.username}</b>
                      </TD>
                      <TD>{t.family}</TD>
                      <TD>{t.strategy}</TD>
                      <TD className={cn('font-bold', pnlCls(t.pnl))}>{fmtMoney(t.pnl)}</TD>
                      <TD className="whitespace-nowrap">{shortDT(t.created_at)}</TD>
                    </TR>
                  ))
                ) : (
                  <TR className="hover:bg-transparent">
                    <TD colSpan={5} className="border-b-0 py-9 text-center text-[13.5px] font-bold text-ink2">
                      No trades yet
                    </TD>
                  </TR>
                )}
              </TBody>
            </Table>
          </div>
        </div>

        <div className="min-w-0 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
          <div className="mb-2.5 text-sm font-extrabold text-ink">Quick Actions</div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {QUICK_ACTIONS.map((x) => (
              <Link
                key={x.to}
                to={x.to}
                className="flex items-center gap-2 rounded-xl border border-line2 bg-soft px-3.5 py-3 text-[12.5px] font-bold text-ink transition-colors hover:border-teal/35 hover:bg-teal/5"
              >
                <x.icon className="size-[17px] shrink-0 text-cyan" />
                {x.label}
              </Link>
            ))}
          </div>
          <div className="my-3 border-t border-line2" />
          <div className="text-[11.5px] leading-relaxed text-muted">
            Your clients are scoped to your subadmin account. You can add clients, track their trades and view strategy bots (view only).
          </div>
        </div>
      </div>
    </>
  )
}
