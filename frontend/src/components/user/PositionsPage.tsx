import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Loader2, Package, Receipt, RefreshCw } from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtMoney, fmtNum, istTodayStr, pnlCls, shortDT } from '@/lib/utils'
import { confirmDialog, toast } from '@/stores/ui'
import { PageHeader, EmptyState } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

/* ==========================================================================
   User: Positions & Orders — open positions with live P&L, today's closed
   trades and broker order responses (auto-refresh every 4s)
   ========================================================================== */

const POS_POLL_MS = 4000

function Panel({
  title,
  sub,
  right,
  children,
  className,
  scrollClassName,
}: {
  title: ReactNode
  sub?: ReactNode
  right?: ReactNode
  children: ReactNode
  className?: string
  scrollClassName?: string
}) {
  return (
    <div className={cn('overflow-hidden rounded-[14px] border border-line bg-card shadow-card', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="text-[12.5px] font-bold text-ink">
          {title}
          {sub && <span className="ml-1 text-[11.5px] font-normal text-muted">{sub}</span>}
        </div>
        {right && <div className="text-[11.5px] text-muted">{right}</div>}
      </div>
      <div className={cn('overflow-auto', scrollClassName)}>{children}</div>
    </div>
  )
}

export function PositionsPage() {
  const [items, setItems] = useState<any[]>([])
  const [orders, setOrders] = useState<any[]>([])
  const [summary, setSummary] = useState<any>({})
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const mountedRef = useRef(true)

  const refresh = useCallback(async () => {
    const [p, o] = await Promise.all([api('/positions'), api('/orders')])
    if (!mountedRef.current) return
    if (p && p.Status) {
      setItems(p.Data || [])
      setSummary(p.summary || {})
      setOrders((o && o.Data) || [])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void refresh()
    const id = window.setInterval(() => {
      void refresh()
    }, POS_POLL_MS)
    return () => {
      mountedRef.current = false
      window.clearInterval(id)
    }
  }, [refresh])

  const manualRefresh = async () => {
    if (refreshing) return
    setRefreshing(true)
    await refresh()
    if (mountedRef.current) setRefreshing(false)
  }

  const squareOff = (id: unknown) => {
    confirmDialog(
      'Square off position?',
      'Close this open position at the current market price?',
      async () => {
        const d = await api('/positions/close', 'POST', { id })
        if (d && d.Status) {
          toast(d.message || 'Position closed', 'success')
          await refresh()
        } else toast((d && d.message) || 'Failed to close position', 'error')
      },
      'Square Off',
    )
  }

  const headerActions = (
    <Button variant="outline" size="sm" disabled={refreshing} onClick={() => void manualRefresh()}>
      {refreshing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} Refresh
    </Button>
  )

  if (loading) {
    return (
      <>
        <PageHeader
          title="Positions & Orders"
          crumb="Positions"
          sub="Open positions with live P&L, today's closed trades and broker order responses — auto-refresh every 4s"
          actions={headerActions}
        />
        <div className="flex items-center justify-center gap-2 rounded-[14px] border border-line bg-card p-10 text-xs text-muted shadow-card">
          <RefreshCw className="size-4 animate-spin-slow" /> Loading positions &amp; orders…
        </div>
      </>
    )
  }

  const s = summary || {}
  const open = items.filter((p) => p.status === 'OPEN')
  const closed = items.filter((p) => p.status === 'CLOSED').slice(0, 20)
  const today = istTodayStr()
  const ordersToday = orders.filter((o) => String(o.created_at || '').slice(0, 10) === today)
  const liveToday = ordersToday.filter((o) => o.mode === 'LIVE').length

  return (
    <>
      <PageHeader
        title="Positions & Orders"
        crumb="Positions"
        sub="Open positions with live P&L, today's closed trades and broker order responses — auto-refresh every 4s"
        actions={headerActions}
      />

      <KpiGrid>
        <KpiCard label="Open Positions" value={s.open_count || 0} sub="Auto-managed by strategy engine" tone="blue" />
        <KpiCard
          label="Unrealised P&L"
          value={fmtMoney(s.unrealised_pnl || 0)}
          sub="Marked at live price"
          tone={Number(s.unrealised_pnl || 0) >= 0 ? 'green' : 'red'}
        />
        <KpiCard
          label="Realised Today"
          value={fmtMoney(s.realised_today || 0)}
          sub={`${s.closed_today || 0} closed today`}
          tone={Number(s.realised_today || 0) >= 0 ? 'green' : 'red'}
        />
        <KpiCard
          label="Orders Today"
          value={ordersToday.length}
          sub={`LIVE ${liveToday} · Paper ${ordersToday.length - liveToday}`}
          tone="teal"
        />
      </KpiGrid>

      {/* Open positions */}
      <Panel
        className="mb-4"
        title="Open Positions"
        sub={`· ${open.length} (auto-refresh 4s)`}
        right="Trades are opened by active strategies — target / stop-loss / time exits are automated"
      >
        {open.length ? (
          <Table className="min-w-[1100px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>STRATEGY</TH>
                <TH>SYMBOL</TH>
                <TH>TYPE</TH>
                <TH className="text-right">QTY</TH>
                <TH className="text-right">ENTRY</TH>
                <TH className="text-right">LTP</TH>
                <TH className="text-right">LIVE P&amp;L</TH>
                <TH className="text-right">TARGET / SL</TH>
                <TH>MODE</TH>
                <TH>OPENED</TH>
                <TH>ACTION</TH>
              </TR>
            </THead>
            <TBody>
              {open.map((p) => (
                <TR key={p.id}>
                  <TD>
                    <b className="text-ink">{p.strategy_name}</b>
                    <div className="text-[11.5px] text-muted">{p.strategy_family}</div>
                  </TD>
                  <TD>{p.symbol}</TD>
                  <TD>
                    <Badge variant={p.trade_type === 'BUY' ? 'green' : 'red'}>{p.trade_type}</Badge>
                  </TD>
                  <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(p.qty, 0)}</TD>
                  <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(p.entry_price, 2)}</TD>
                  <TD className="whitespace-nowrap text-right tabular-nums">
                    <b className="text-ink">{fmtNum(p.live_price, 2)}</b>
                  </TD>
                  <TD className={cn('whitespace-nowrap text-right tabular-nums', pnlCls(p.live_pnl))}>
                    {fmtMoney(p.live_pnl)}
                    <div className="text-[11.5px]">
                      {Number(p.live_pnl_pct || 0) >= 0 ? '+' : ''}
                      {Number(p.live_pnl_pct || 0).toFixed(2)}%
                    </div>
                  </TD>
                  <TD className="whitespace-nowrap text-right text-[11.5px] tabular-nums">
                    T {p.target ? fmtNum(p.target, 2) : '—'}
                    <br />S {p.sl ? fmtNum(p.sl, 2) : '—'}
                  </TD>
                  <TD>
                    <Badge variant={String(p.execution_mode).startsWith('Live') ? 'green' : 'blue'}>{p.execution_mode}</Badge>
                  </TD>
                  <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(p.entry_time)}</TD>
                  <TD className="whitespace-nowrap">
                    <Button variant="dangerSoft" size="xs" onClick={() => squareOff(p.id)}>
                      Square Off
                    </Button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <EmptyState
            icon={<Package />}
            title="No open positions"
            sub="Positions appear here when your active strategies fire entries — closed trades are saved in Trade History."
          />
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Recently closed */}
        <Panel
          title="Recently Closed"
          scrollClassName="max-h-[460px]"
          right={
            <Link to="/user/tradehistory" className="text-[11.5px] font-bold text-cyan hover:underline">
              Trade History →
            </Link>
          }
        >
          {closed.length ? (
            <Table className="min-w-[900px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>STRATEGY</TH>
                  <TH>SYMBOL</TH>
                  <TH>TYPE</TH>
                  <TH className="text-right">QTY</TH>
                  <TH className="text-right">ENTRY</TH>
                  <TH className="text-right">EXIT</TH>
                  <TH className="text-right">P&amp;L</TH>
                  <TH>REASON</TH>
                  <TH>MODE</TH>
                  <TH>EXIT TIME</TH>
                </TR>
              </THead>
              <TBody>
                {closed.map((p) => (
                  <TR key={p.id}>
                    <TD>
                      <b className="text-ink">{p.strategy_name}</b>
                      <div className="text-[11.5px] text-muted">{p.strategy_family}</div>
                    </TD>
                    <TD>{p.symbol}</TD>
                    <TD>
                      <Badge variant={p.trade_type === 'BUY' ? 'green' : 'red'}>{p.trade_type}</Badge>
                    </TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(p.qty, 0)}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(p.entry_price, 2)}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(p.exit_price, 2)}</TD>
                    <TD className={cn('whitespace-nowrap text-right font-bold tabular-nums', pnlCls(p.pnl))}>{fmtMoney(p.pnl)}</TD>
                    <TD>
                      <Badge
                        variant={
                          String(p.exit_reason) === 'TARGET' ? 'green' : String(p.exit_reason) === 'STOPLOSS' ? 'red' : 'gray'
                        }
                      >
                        {String(p.exit_reason || '—').replace('_', ' ')}
                      </Badge>
                    </TD>
                    <TD>
                      <Badge variant={String(p.execution_mode).startsWith('Live') ? 'green' : 'blue'}>{p.execution_mode}</Badge>
                    </TD>
                    <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(p.exit_time)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          ) : (
            <EmptyState title="No closed positions yet" />
          )}
        </Panel>

        {/* Orders & broker responses */}
        <Panel
          title="Orders & Broker Responses"
          scrollClassName="max-h-[460px]"
          right={
            <Link to="/user/traderesponse" className="text-[11.5px] font-bold text-cyan hover:underline">
              Trade Response →
            </Link>
          }
        >
          {orders.length ? (
            <Table className="min-w-[860px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>TIME</TH>
                  <TH>SYMBOL</TH>
                  <TH>SIDE</TH>
                  <TH className="text-right">QTY</TH>
                  <TH className="text-right">PRICE</TH>
                  <TH>MODE</TH>
                  <TH>STATUS</TH>
                  <TH>ORDER ID</TH>
                  <TH>RESPONSE</TH>
                </TR>
              </THead>
              <TBody>
                {orders.slice(0, 15).map((o) => (
                  <TR key={o.id}>
                    <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(o.created_at)}</TD>
                    <TD>{o.symbol}</TD>
                    <TD>
                      <Badge variant={o.transaction_type === 'BUY' ? 'green' : 'red'}>{o.transaction_type}</Badge>
                    </TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(o.quantity, 0)}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(o.filled_price || o.price, 2)}</TD>
                    <TD>
                      <Badge variant={o.mode === 'LIVE' ? 'green' : 'indigo'}>{o.mode}</Badge>
                    </TD>
                    <TD>
                      <Badge variant={o.status === 'COMPLETE' ? 'green' : 'red'}>{o.status}</Badge>
                    </TD>
                    <TD className="text-[11.5px] text-muted">{o.broker_order_id || '—'}</TD>
                    <TD className="text-[11.5px] text-muted">{String(o.message || '').slice(0, 80)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          ) : (
            <EmptyState icon={<Receipt />} title="No orders yet" />
          )}
        </Panel>
      </div>
    </>
  )
}
