import { useCallback, useEffect, useState } from 'react'
import { Ban, Briefcase, History, Loader2, Radio, RefreshCw } from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtMoney, fmtNum } from '@/lib/utils'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, TagChip } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'

/* ==========================================================================
   User: Signal Copy — my strategy allocations, open FIFO tranches, paper
   order intents and closed trades / win rate from the research desk signals.
   ========================================================================== */

export function UserSignalCopyPage() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true)
    try {
      const d = await api<any>('/inc/my')
      if (d && d.Status) setData(d)
    } finally {
      setRefreshing(false)
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(false)
    const id = window.setInterval(() => {
      if (localStorage.getItem('ap_token')) void load(true)
    }, 8000)
    return () => window.clearInterval(id)
  }, [load])

  if (loading) {
    return (
      <>
        <PageHeader title="Signal Copy" crumb="Signal Copy" sub="Your strategy allocations, open tranches and closed trades" />
        <div className="flex items-center justify-center gap-2 rounded-[14px] border border-line bg-card p-10 text-xs text-muted shadow-card">
          <RefreshCw className="size-4 animate-spin-slow" /> Loading Signal Copy…
        </div>
      </>
    )
  }

  const allocations: any[] = data?.allocations || []
  const tranches: any[] = data?.tranches || []
  const results: any[] = data?.results || []
  const trades: any[] = data?.trades || []
  const ov = data?.overview || {}
  const openTranches = tranches.filter((t) => t.status === 'OPEN')
  const pnl = Number(ov.gross_pnl || 0)
  const winRate = Number(ov.win_rate || 0)

  return (
    <>
      <PageHeader
        title="Signal Copy"
        crumb="Signal Copy"
        sub="Research desk strategies allocated to your account — signals (LE/SE/LX/SX) are copied to paper order intents with FIFO tranche accounting"
        actions={
          <>
            <Badge variant="teal" className="gap-1"><Radio className="size-3" /> Signal Copy</Badge>
            <Button variant="outline" size="sm" disabled={refreshing} onClick={() => void load(false)}>
              {refreshing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} Refresh
            </Button>
          </>
        }
      />

      <KpiGrid>
        <KpiCard label="My Allocations" value={allocations.length} tone="blue" sub="Strategies + symbols allotted" />
        <KpiCard label="Open Tranches" value={ov.open_tranches || 0} tone="amber" sub={`${ov.open_qty || 0} qty open`} />
        <KpiCard label="Closed Trades" value={ov.trades || 0} tone="teal" sub={`${ov.wins || 0} W · ${ov.losses || 0} L · ${ov.breakeven || 0} BE`} />
        <KpiCard
          label="Win Rate"
          value={ov.trades ? `${winRate.toFixed(1)}%` : '—'}
          tone={winRate >= 55 ? 'green' : winRate >= 45 ? 'amber' : 'red'}
          sub="Wins ÷ (Wins + Losses)"
        />
        <KpiCard label="Gross P&L" value={fmtMoney(pnl)} tone={pnl >= 0 ? 'green' : 'red'} sub="Before brokerage / STT / GST" />
      </KpiGrid>

      <div className="mb-4 rounded-[14px] border border-line bg-card p-4 shadow-card">
        <div className="mb-2 flex items-center gap-2">
          <Briefcase className="size-4 text-teal" />
          <b className="text-[13px] text-ink">My Allocated Strategies</b>
          <span className="text-[11.5px] text-muted">Configured by Admin — every matching desk signal becomes a paper order for your lot size</span>
        </div>
        {allocations.length === 0 ? (
          <EmptyState icon={<Briefcase />} title="No strategies allocated yet" sub="Ask Admin to allot a Signal Copy strategy and symbol to your account." />
        ) : (
          <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {allocations.map((a) => {
              let names: string[] = []
              try { names = JSON.parse(a.strategy_names || '[]') } catch { names = [] }
              return (
                <div key={a.id} className="rounded-xl border border-line bg-soft px-3.5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <b className="text-[13px] text-ink">{a.service_name}</b>
                      <div className="mt-0.5 text-[11px] text-muted">
                        {a.lot_size} lot{a.lot_size === 1 ? '' : 's'} · {a.order_type === '1' ? 'MARKET' : 'LIMIT'} ·{' '}
                        {{ '1': 'CNC', '2': 'MIS', '3': 'BO', '4': 'CO' }[String(a.product_type)] || a.product_type}
                      </div>
                    </div>
                    {String(a.active_status) === '1' ? <Badge variant="green">Active</Badge> : <Badge variant="gray">Off</Badge>}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {names.map((n) => <TagChip key={n}>{n}</TagChip>)}
                  </div>
                  {a.group_qty ? <div className="mt-1.5 text-[11px] text-muted">Group max qty: {a.group_qty}</div> : null}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="mb-4 overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <b className="text-[13px] text-ink">Open Tranches (FIFO)</b>
          <span className="text-[11.5px] text-muted">{openTranches.length} open · exits close the oldest tranche first</span>
        </div>
        <TableWrap className="rounded-none border-0 shadow-none">
          <Table className="min-w-[900px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>STRATEGY</TH><TH>CONTRACT</TH><TH>SIDE</TH><TH className="text-right">QTY / REMAINING</TH>
                <TH className="text-right">ENTRY PRICE</TH><TH className="text-right">TARGET / SL</TH><TH>ENTRY TIME</TH>
              </TR>
            </THead>
            <TBody>
              {openTranches.length === 0 ? (
                <tr><td colSpan={7}><EmptyState icon={<Ban />} title="No open tranches" sub="An LE/SE entry signal from an allocated strategy will open a paper tranche here." /></td></tr>
              ) : openTranches.map((t) => (
                <TR key={t.id}>
                  <TD><b className="text-ink">{t.strategy}</b></TD>
                  <TD className="font-mono text-[11.5px]">{t.trade_symbol}</TD>
                  <TD><Badge variant={t.side === 'LONG' ? 'green' : 'red'}>{t.side}</Badge></TD>
                  <TD className="text-right font-bold tabular-nums">{t.qty_remaining} <span className="font-normal text-muted">/ {t.qty}</span></TD>
                  <TD className="text-right tabular-nums">{fmtNum(t.price, 2)}</TD>
                  <TD className="text-right tabular-nums">{fmtNum(t.target, 2)} / {fmtNum(t.stop_loss, 2)}</TD>
                  <TD className="whitespace-nowrap text-[11.5px]">{t.entry_time}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      </div>

      <div className="mb-4 overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <b className="text-[13px] text-ink">Closed Signal Copy Trades</b>
          <span className="text-[11.5px] text-muted">{trades.length} trades · also visible in Trade History</span>
        </div>
        <TableWrap className="max-h-[420px] rounded-none border-0 shadow-none">
          <Table className="min-w-[1000px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>STRATEGY</TH><TH>CONTRACT</TH><TH>TYPE</TH><TH className="text-right">QTY</TH>
                <TH>ENTRY TIME</TH><TH className="text-right">ENTRY</TH><TH>EXIT TIME</TH><TH className="text-right">EXIT</TH>
                <TH className="text-right">P&amp;L</TH><TH>EXIT STATUS</TH>
              </TR>
            </THead>
            <TBody>
              {trades.length === 0 ? (
                <tr><td colSpan={10}><EmptyState icon={<History />} title="No closed Signal Copy trades yet" sub="Your exits will appear here and in Trade History." /></td></tr>
              ) : trades.map((t) => {
                const p = Number(t.pnl || 0)
                return (
                  <TR key={t.id}>
                    <TD><b className="text-ink">{t.strategy_name}</b></TD>
                    <TD className="font-mono text-[11.5px]">{t.contract_symbol}</TD>
                    <TD><Badge variant={t.trade_type === 'BUY' ? 'green' : 'red'}>{t.trade_type}</Badge></TD>
                    <TD className="text-right tabular-nums">{fmtNum(t.quantity, 0)}</TD>
                    <TD className="whitespace-nowrap text-[11.5px]">{t.entry_time}</TD>
                    <TD className="text-right tabular-nums">{fmtNum(t.entry_price, 2)}</TD>
                    <TD className="whitespace-nowrap text-[11.5px]">{t.exit_time}</TD>
                    <TD className="text-right tabular-nums">{fmtNum(t.exit_price, 2)}</TD>
                    <TD className={cn('text-right font-bold tabular-nums', p > 0 ? 'text-green' : p < 0 ? 'text-red' : 'text-muted')}>{fmtMoney(p)}</TD>
                    <TD>{t.exit_reason || '—'}</TD>
                  </TR>
                )
              })}
            </TBody>
          </Table>
        </TableWrap>
      </div>

      <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <b className="text-[13px] text-ink">My Order Intents</b>
          <span className="text-[11.5px] text-muted">{results.length} paper order intents</span>
        </div>
        <TableWrap className="max-h-[360px] rounded-none border-0 shadow-none">
          <Table className="min-w-[880px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>TIME</TH><TH>SIGNAL</TH><TH>STRATEGY</TH><TH>CONTRACT</TH><TH>ACTION</TH>
                <TH className="text-right">QTY</TH><TH className="text-right">LOTS</TH><TH className="text-right">PRICE</TH><TH>ORDER</TH><TH>STATUS</TH>
              </TR>
            </THead>
            <TBody>
              {results.length === 0 ? (
                <tr><td colSpan={10}><EmptyState title="No order intents yet" /></td></tr>
              ) : results.map((r) => (
                <TR key={r.id}>
                  <TD className="whitespace-nowrap text-[11.5px]">{String(r.created_at || '').slice(11, 19)} <span className="text-muted">{String(r.created_at || '').slice(0, 10)}</span></TD>
                  <TD><Badge variant={r.signal_type === 'LE' || r.signal_type === 'SX' ? 'green' : r.signal_type === 'SE' ? 'red' : 'amber'}>{r.signal_type}</Badge></TD>
                  <TD>{r.strategy}</TD>
                  <TD className="font-mono text-[11.5px]">{r.trade_symbol}</TD>
                  <TD><b>{r.action}</b></TD>
                  <TD className="text-right font-bold tabular-nums">{r.qty || '—'}</TD>
                  <TD className="text-right tabular-nums">{r.lots || '—'}</TD>
                  <TD className="text-right tabular-nums">{fmtNum(r.price, 2)}</TD>
                  <TD className="text-[11.5px]">{r.order_type} {r.product_type}</TD>
                  <TD>{r.status === 'REJECTED' ? <Badge variant="red">Rejected</Badge> : <Badge variant="green">{r.status}</Badge>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      </div>
    </>
  )
}
