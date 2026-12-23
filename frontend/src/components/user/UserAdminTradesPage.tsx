import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { CircleCheck, FolderOpen, Radio, RefreshCw, Square, TriangleAlert } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { confirmDialog, toast } from '@/stores/ui'
import { cn, fmtMoney, fmtNum, pnlCls, shortDT, type Role } from '@/lib/utils'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'

function contractLabel(t: any): string {
  if (!t) return ''
  const inst = String(t.instrument || '').toUpperCase()
  if (inst === 'OPTION') return `${t.symbol} ${Number(t.strike || 0).toLocaleString('en-IN')} ${t.option_type} · ${t.expiry || ''}`
  if (inst === 'FUTURE') return `${t.symbol} FUT`
  return `${t.symbol} · ${inst || 'INDEX'}`
}

function modalIsOpen(): boolean {
  return !!document.querySelector('[data-slot="dialog-content"]')
}

export function UserAdminTradesPage() {
  const role = ((useAuthStore((s) => s.user)?.role || 'user') as Role)
  const allowed = role === 'user'

  const [loaded, setLoaded] = useState(false)
  const [data, setData] = useState<any[]>([])
  const [summary, setSummary] = useState<any>({})
  const [tradingOn, setTradingOn] = useState(true)
  const [tradingStatus, setTradingStatus] = useState('On')

  const load = useCallback(async (silent: boolean): Promise<boolean> => {
    const d = await api<any>('/user/admin-trades')
    if (!d || !d.Status) {
      if (!silent && d && d.message) toast(d.message, 'error')
      return false
    }
    setData(d.Data || [])
    setSummary(d.summary || {})
    setTradingOn(!!d.trading_on)
    setTradingStatus(d.trading_status || 'Off')
    return true
  }, [])

  const loadRef = useRef(load)
  loadRef.current = load

  useEffect(() => {
    if (!allowed) return
    let cancelled = false
    loadRef.current(false).finally(() => {
      if (!cancelled) setLoaded(true)
    })
    const timer = window.setInterval(() => {
      if (!localStorage.getItem('ap_token')) return
      if (modalIsOpen()) return
      loadRef.current(true)
    }, 6000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [allowed])

  function squareOff(positionId: number) {
    if (!positionId) return
    confirmDialog(
      'Square off admin trade?',
      'Close this admin-sent position at the current live price? The exit response & P&L will be sent back to Admin.',
      async () => {
        const d = await api<any>('/positions/close', 'POST', { id: positionId })
        if (d && d.Status) {
          toast(d.message || 'Position squared off', 'success')
          await load(false)
        } else {
          toast((d && d.message) || 'Square off failed', 'error')
        }
      },
      'Yes, square off',
    )
  }

  if (!allowed) {
    return (
      <>
        <PageHeader title="Admin Trades" crumb="Admin Trades" sub="Trades sent to you by Admin" />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          Client access required.
        </div>
      </>
    )
  }

  if (!loaded) {
    return (
      <>
        <PageHeader
          title="Admin Trades"
          crumb="Admin Trades"
          sub="Trades sent to you by Admin — executed automatically while your Trading is ON"
        />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          Loading admin trades…
        </div>
      </>
    )
  }

  const sum = summary || {}
  const list = data || []
  const openPnl = Number(sum.open_pnl || 0)
  const realizedPnl = Number(sum.realized_pnl || 0)

  return (
    <>
      <PageHeader
        title="Admin Trades"
        crumb="Admin Trades"
        sub="Trades sent to you by Admin — executed automatically while your Trading is ON"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => load(false)}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
            <Button asChild variant="teal" size="sm">
              <Link to="/user/positions">
                <FolderOpen className="size-3.5" /> Open Positions
              </Link>
            </Button>
          </>
        }
      />

      {tradingOn ? (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-teal/25 bg-teal/8 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed text-ink2">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-teal-d" />
          <span>
            <b>Your Trading is ON</b> — admin trades sent to you are executed automatically in your account. You can square off an open trade
            here or from <b>Positions</b>; the result is sent back to Admin. Live Trading is daily: it turns <b>OFF automatically at 3:30 PM IST</b>,
            so turn it ON again tomorrow.
          </span>
        </div>
      ) : (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber/30 bg-amber/10 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed text-ink2">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber" />
          <span>
            <b>Your Trading is {tradingStatus || 'OFF'}</b> — new admin trades will be skipped until you turn <b>Live Trading ON</b> from
            the top-bar toggle (after setting your API key). Turn it ON <b>daily</b> — it turns OFF automatically at 3:30 PM IST after day close.
          </span>
        </div>
      )}

      <KpiGrid>
        <KpiCard label="Open Admin Trades" value={sum.open_count || 0} tone="amber" sub="Executed for you · live now" />
        <KpiCard label="Closed" value={sum.closed_count || 0} tone="blue" sub="Results received" />
        <KpiCard
          label="Unrealised P&L"
          value={fmtMoney(openPnl)}
          tone={openPnl >= 0 ? 'green' : 'red'}
          sub="Marked at live price"
        />
        <KpiCard
          label="Realised P&L"
          value={fmtMoney(realizedPnl)}
          tone={realizedPnl >= 0 ? 'green' : 'red'}
          sub="Closed admin trades"
        />
      </KpiGrid>

      <div className="overflow-hidden rounded-xl border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="text-[12.5px] font-extrabold text-ink">
            Trades Sent by Admin{' '}
            <span className="text-[11.5px] font-medium text-muted">
              · {list.length} trade{list.length === 1 ? '' : 's'} · auto-refresh 6s
            </span>
          </div>
          <span className="text-[11.5px] text-muted">Entry &amp; exit responses are also visible in Trade Response &amp; Trade History</span>
        </div>

        {list.length ? (
          <TableWrap className="thin-scrollbar rounded-none border-0 shadow-none">
            <Table className="min-w-[1150px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>SENT</TH>
                  <TH>CONTRACT</TH>
                  <TH>SIDE</TH>
                  <TH className="text-right">LOTS / QTY</TH>
                  <TH className="text-right">ENTRY</TH>
                  <TH className="text-right">LIVE / EXIT</TH>
                  <TH className="text-right">TARGET / SL</TH>
                  <TH className="text-right">P&amp;L</TH>
                  <TH>STATUS</TH>
                  <TH>ACTION</TH>
                </TR>
              </THead>
              <TBody>
                {list.map((t, i) => {
                  const closed = t.status === 'CLOSED'
                  const pnl = closed ? Number(t.pnl || 0) : Number(t.live_pnl || 0)
                  const ltp = Number(
                    (closed ? t.exit_price : t.live_price != null ? t.live_price : t.entry_price) || 0,
                  )
                  const side = String(t.side || '').toUpperCase()
                  return (
                    <TR key={t.id ?? i} className="align-middle">
                      <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(t.trade_created_at || t.created_at)}</TD>
                      <TD>
                        <b className="text-ink">{contractLabel(t)}</b>
                        <div className="text-[11px] text-muted">
                          {t.contract || ''}
                          {t.note ? ' · ' + t.note : ''}
                        </div>
                      </TD>
                      <TD>
                        <Badge variant={side === 'BUY' ? 'green' : 'red'}>{side}</Badge>
                      </TD>
                      <TD className="text-right">
                        {fmtNum(t.lots, 0)} lot{Number(t.lots) === 1 ? '' : 's'}
                        <div className="text-[11px] text-muted">
                          {fmtNum(t.qty, 0)} qty · lot {fmtNum(t.lot_size, 0)}
                        </div>
                      </TD>
                      <TD className="text-right tabular-nums">{fmtNum(t.entry_price)}</TD>
                      <TD className="text-right tabular-nums">
                        <b className="text-ink">{fmtNum(ltp)}</b>
                        <div className="text-[11px] text-muted">{closed ? 'exit' : 'live'}</div>
                      </TD>
                      <TD className="text-right text-[11.5px]">
                        T {t.target ? fmtNum(t.target) : '—'}
                        <br />S {t.sl ? fmtNum(t.sl) : '—'}
                      </TD>
                      <TD className={cn('text-right tabular-nums', pnlCls(pnl))}>
                        <b>{fmtMoney(pnl)}</b>
                      </TD>
                      <TD>
                        {closed ? (
                          <>
                            <Badge variant="green">Closed</Badge>
                            <div className="text-[11px] text-muted">{String(t.exit_reason || 'closed').replace(/_/g, ' ')}</div>
                          </>
                        ) : (
                          <Badge variant="amber">
                            <span className="size-1.5 rounded-full bg-current" /> Open
                          </Badge>
                        )}
                      </TD>
                      <TD>
                        {closed ? (
                          <span className="text-[11.5px] text-muted">—</span>
                        ) : (
                          <Button variant="dangerSoft" size="xs" onClick={() => squareOff(Number(t.position_id))}>
                            Square Off
                          </Button>
                        )}
                      </TD>
                    </TR>
                  )
                })}
              </TBody>
            </Table>
          </TableWrap>
        ) : (
          <EmptyState
            icon={<Radio />}
            title="No admin trades yet"
            sub="When Admin sends a trade while your Trading is ON, the position appears here and in Positions automatically."
          />
        )}
      </div>
    </>
  )
}
