import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CirclePause,
  Loader2,
  Package,
  Play,
  Receipt,
  RefreshCw,
  Square,
} from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtMoney, fmtNum, pnlCls, shortDT } from '@/lib/utils'
import { confirmDialog, toast } from '@/stores/ui'
import { PageHeader, EmptyState } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

/* ==========================================================================
   Strategy Engine Worker (Admin) — live worker status, config, positions & orders
   ========================================================================== */

const ENG_POLL_MS = 5000

export function EngineWorkerPage() {
  const [status, setStatus] = useState<any>(null)
  const [positions, setPositions] = useState<any[]>([])
  const [orders, setOrders] = useState<any[]>([])
  const [summary, setSummary] = useState<any>({})
  const [loading, setLoading] = useState(true)
  const [toggling, setToggling] = useState<string | null>(null)
  const [runningCycle, setRunningCycle] = useState(false)

  const mountedRef = useRef(true)
  const followTimers = useRef<number[]>([])

  const refresh = useCallback(async (_silent: boolean) => {
    const [st, pos, ord] = await Promise.all([api('/engine/status'), api('/positions'), api('/orders')])
    if (!mountedRef.current) return
    if (st && st.Status) {
      setStatus(st)
      setPositions((pos && pos.Data) || [])
      setSummary((pos && pos.summary) || {})
      setOrders((ord && ord.Data) || [])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void refresh(false)
    const id = window.setInterval(() => {
      void refresh(true)
    }, ENG_POLL_MS)
    return () => {
      mountedRef.current = false
      window.clearInterval(id)
      followTimers.current.forEach((t) => window.clearTimeout(t))
      followTimers.current = []
    }
  }, [refresh])

  const runNow = async () => {
    if (runningCycle) return
    setRunningCycle(true)
    const d = await api('/engine/run', 'POST', {})
    if (!mountedRef.current) return
    setRunningCycle(false)
    if (d && d.Status) {
      toast(d.message || 'Engine cycle started', 'success')
      const t1 = window.setTimeout(() => {
        if (mountedRef.current) void refresh(true)
      }, 1500)
      const t2 = window.setTimeout(() => {
        if (mountedRef.current) void refresh(true)
      }, 4200)
      followTimers.current.push(t1, t2)
    } else {
      toast((d && d.message) || 'Failed to start engine cycle', 'error')
    }
  }

  const toggle = async (key: 'enabled' | 'live_exec', val: boolean) => {
    if (toggling) return
    setToggling(key)
    const d = await api('/engine/config', 'PUT', { [key]: val })
    if (!mountedRef.current) return
    setToggling(null)
    if (d && d.Status) {
      toast(d.message || 'Engine settings saved', 'success')
      await refresh(false)
    } else {
      toast((d && d.message) || 'Failed to save', 'error')
    }
  }

  const closePos = (id: unknown) => {
    confirmDialog(
      'Square off position?',
      'Close this open position at the current market price?',
      async () => {
        const d = await api('/positions/close', 'POST', { id })
        if (d && d.Status) {
          toast(d.message || 'Position closed', 'success')
          await refresh(true)
        } else toast((d && d.message) || 'Failed to close position', 'error')
      },
      'Square Off',
    )
  }

  const headerActions = (
    <>
      <Button variant="teal" size="sm" disabled={runningCycle || !status} onClick={() => void runNow()}>
        {runningCycle ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />} Run Cycle Now
      </Button>
      <Button variant="outline" size="sm" onClick={() => void refresh(false)}>
        <RefreshCw className="size-3.5" /> Refresh
      </Button>
    </>
  )

  if (loading && !status) {
    return (
      <>
        <PageHeader
          title="Engine Worker"
          crumb="Strategy Engine"
          sub="Live strategy execution worker — 42 strategies, mock/live broker orders, positions with live P&L & order responses"
          actions={headerActions}
        />
        <div className="flex items-center justify-center gap-2 rounded-[14px] border border-line bg-card p-10 text-xs text-muted shadow-card">
          <RefreshCw className="size-4 animate-spin-slow" /> Loading engine status…
        </div>
      </>
    )
  }

  if (!status) {
    return (
      <>
        <PageHeader
          title="Engine Worker"
          crumb="Strategy Engine"
          sub="Live strategy execution worker — 42 strategies, mock/live broker orders, positions with live P&L & order responses"
          actions={headerActions}
        />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          Unable to load engine status right now. Please refresh.
        </div>
      </>
    )
  }

  const st = status
  const s = summary || {}
  const open = positions.filter((p) => p.status === 'OPEN')
  const lr = st.last_result || {}
  const bannerTone = st.last_error
    ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-400/25 dark:bg-rose-400/10 dark:text-rose-200'
    : st.enabled
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200'
      : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200'

  return (
    <>
      <PageHeader
        title="Engine Worker"
        crumb="Strategy Engine"
        sub="Live strategy execution worker — 42 strategies, mock/live broker orders, positions with live P&L & order responses"
        actions={headerActions}
      />

      {/* Worker status banner */}
      <div className={cn('mb-3.5 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px] font-semibold leading-relaxed', bannerTone)}>
        {st.last_error ? (
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        ) : st.enabled ? (
          <span className="mt-1 inline-block size-2 shrink-0 rounded-full bg-emerald-500 animate-live-dot" />
        ) : (
          <CirclePause className="mt-0.5 size-4 shrink-0" />
        )}
        <span>
          {st.last_error ? st.last_error : st.enabled ? <b>Strategy worker is ON</b> : <b>Strategy worker is OFF</b>}
          {' · '}Market: <b>{st.market_open ? 'OPEN' : 'CLOSED'}</b> · IST {st.ist_time || ''} · Engine:{' '}
          <b>{st.strategy_engine ? `${st.strategy_count || 0} strategies loaded` : 'unavailable'}</b> · Auto-runs every ~12s during
          market hours (09:15–15:30 IST); use <b>Run Cycle Now</b> for a forced cycle.
        </span>
      </div>

      <KpiGrid>
        <KpiCard
          label="Worker"
          value={st.enabled ? 'ON' : 'OFF'}
          sub={`${st.cycles || 0} cycles · last ${String(st.last_cycle || '').slice(11, 19) || '—'}`}
          tone={st.enabled ? 'green' : 'amber'}
        />
        <KpiCard label="Active Scripts" value={st.active_scripts || 0} sub="Enabled for trading" tone="blue" />
        <KpiCard
          label="Open Positions"
          value={s.open_count || 0}
          sub={`Unrealised ${fmtMoney(s.unrealised_pnl || 0)}`}
          tone="teal"
        />
        <KpiCard
          label="Closed Today"
          value={s.closed_today || 0}
          sub={`Realised ${fmtMoney(s.realised_today || 0)}`}
          tone={Number(s.realised_today || 0) >= 0 ? 'green' : 'red'}
        />
      </KpiGrid>

      {/* Worker controls */}
      <div className="mb-4 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={st.enabled ? 'dangerSoft' : 'teal'}
              size="sm"
              disabled={toggling === 'enabled'}
              onClick={() => void toggle('enabled', !st.enabled)}
            >
              {st.enabled ? <Square className="size-3" /> : <Play className="size-3" />} {st.enabled ? 'Stop Worker' : 'Start Worker'}
            </Button>
            <Button
              variant={st.live_exec ? 'dangerSoft' : 'outline'}
              size="sm"
              disabled={toggling === 'live_exec'}
              onClick={() => void toggle('live_exec', !st.live_exec)}
            >
              {st.live_exec ? <Square className="size-3" /> : <Play className="size-3" />}{' '}
              {st.live_exec ? 'Live Order Routing: ON' : 'Live Order Routing: OFF (paper)'}
            </Button>
            <Button variant="teal" size="sm" disabled={runningCycle} onClick={() => void runNow()}>
              {runningCycle ? <Loader2 className="size-3 animate-spin" /> : <Play className="size-3" />} Run Cycle Now
            </Button>
          </div>
          <span className="text-[11.5px] text-muted">
            Orders today: <b className="text-ink2">{st.orders_today || 0}</b> · LIVE {st.live_orders || 0} · Paper {st.paper_orders || 0}{' '}
            · Adapters: {(st.adapters || []).join(', ')}
          </span>
        </div>
        <div className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
          Live Order Routing sends orders through broker adapters (Angel One SmartAPI, Dhan, Zerodha Kite, Fyers, Upstox) only for
          scripts with <b className="text-ink2">Trade Execution = Live Trade</b>, user <b className="text-ink2">Live Trading ON</b> and
          a connected broker. If a broker token is missing or an order is rejected, the response is logged and the trade fills as paper
          (fallback). Last cycle: {lr.time || '—'} · entries {lr.entries || 0} · exits {lr.exits || 0}
          {lr.errors && lr.errors.length ? ` · errors: ${String(lr.errors.join('; ')).slice(0, 160)}` : ''}.
        </div>
      </div>

      {/* Open positions */}
      <div className="mb-4 overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="text-[12.5px] font-bold text-ink">
            Open Positions <span className="ml-1 text-[11.5px] font-normal text-muted">· {open.length} live (auto-refresh 5s)</span>
          </div>
          <span className="text-[11.5px] text-muted">Live P&amp;L is marked from the current market price · Square Off closes at market</span>
        </div>
        {open.length ? (
          <div className="overflow-auto">
            <Table className="min-w-[1180px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>#</TH>
                  <TH>USER</TH>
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
                    <TD>#{p.id}</TD>
                    <TD>
                      <b className="text-ink">@{p.username}</b>
                    </TD>
                    <TD>
                      <b className="text-ink">{p.strategy_name}</b>
                      <div className="text-[11.5px] text-muted">
                        {p.strategy_family}
                        {p.group_name ? ` · ${p.group_name}` : ''}
                      </div>
                    </TD>
                    <TD>
                      {p.symbol}
                      <div className="text-[11.5px] text-muted">{p.exchange}</div>
                    </TD>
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
                      <Button variant="dangerSoft" size="xs" onClick={() => closePos(p.id)}>
                        Square Off
                      </Button>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        ) : (
          <EmptyState
            icon={<Package />}
            title="No open positions"
            sub="Click “Run Cycle Now” (or wait for the market-hours worker) to open paper/live trades from active scripts."
          />
        )}
      </div>

      {/* Orders & broker responses */}
      <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="text-[12.5px] font-bold text-ink">
            Orders &amp; Broker Responses{' '}
            <span className="ml-1 text-[11.5px] font-normal text-muted">
              · latest {Math.min(25, orders.length)} of {orders.length}
            </span>
          </div>
          <span className="text-[11.5px] text-muted">Entry &amp; exit orders — LIVE (broker adapter) or PAPER (simulated fill)</span>
        </div>
        {orders.length ? (
          <div className="overflow-auto">
            <Table className="min-w-[1120px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>#</TH>
                  <TH>TIME</TH>
                  <TH>USER</TH>
                  <TH>BROKER / ORDER ID</TH>
                  <TH>SYMBOL</TH>
                  <TH>SIDE</TH>
                  <TH className="text-right">QTY</TH>
                  <TH className="text-right">PRICE</TH>
                  <TH>MODE</TH>
                  <TH>STATUS</TH>
                  <TH>RESPONSE</TH>
                </TR>
              </THead>
              <TBody>
                {orders.slice(0, 25).map((o) => (
                  <TR key={o.id}>
                    <TD>#{o.id}</TD>
                    <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(o.created_at)}</TD>
                    <TD>
                      <b className="text-ink">@{o.username}</b>
                    </TD>
                    <TD>
                      {o.broker_name || '—'}
                      <div className="text-[11.5px] text-muted">{o.broker_order_id || ''}</div>
                    </TD>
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
                    <TD className="text-[11.5px] text-muted">
                      {String(o.message || '').slice(0, 90)}
                      {o.fallback_reason && (
                        <div className="text-[11.5px] font-semibold text-amber">Fallback: {String(o.fallback_reason).slice(0, 80)}</div>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        ) : (
          <EmptyState icon={<Receipt />} title="No orders yet" />
        )}
      </div>
    </>
  )
}
