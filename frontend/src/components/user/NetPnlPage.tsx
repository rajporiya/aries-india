import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { cn, fmtMoney, pnlCls } from '@/lib/utils'
import { PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { Card, CardSub, CardTitle } from '@/components/ui/card'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

export function NetPnlPage() {
  const [d, setD] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const res = await api<any>('/netpnl')
      if (cancelled) return
      if (res && res.Status) setD(res)
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  if (!d) {
    return (
      <>
        <PageHeader title="Net P&L" crumb="Net P&L" sub="Profit & loss analytics for your account" />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          {loading ? 'Loading Net P&L…' : 'Unable to load Net P&L data.'}
        </div>
      </>
    )
  }

  const daily: any[] = Array.isArray(d.daily) ? d.daily : []
  const byStrategy: any[] = Array.isArray(d.by_strategy) ? d.by_strategy : []
  const maxAbs = Math.max(1, ...daily.map((x) => Math.abs(Number(x.pnl) || 0)))
  const bars = daily.slice(-14)
  const b = d.best
  const w = d.worst
  const totalPnl = Number(d.total_pnl || 0)

  return (
    <>
      <PageHeader title="Net P&L" crumb="Net P&L" sub="Profit & loss analytics for your account" />

      <KpiGrid>
        <KpiCard
          label="Total P&L"
          value={fmtMoney(totalPnl)}
          sub={`${d.trades ?? 0} closed trades`}
          tone={totalPnl >= 0 ? 'green' : 'red'}
        />
        <KpiCard label="Win Rate" value={`${d.win_rate ?? 0}%`} sub="Winning trades" tone="teal" />
        <KpiCard
          label="Best Trade"
          value={b ? fmtMoney(b.pnl) : '—'}
          sub={b ? `${b.strategy_name} · ${b.symbol}` : undefined}
          tone="amber"
        />
        <KpiCard
          label="Worst Trade"
          value={w ? fmtMoney(w.pnl) : '—'}
          sub={w ? `${w.strategy_name} · ${w.symbol}` : undefined}
          tone="red"
        />
      </KpiGrid>

      <Card className="mb-4 px-[18px] py-4">
        <CardTitle className="justify-between">
          Daily P&amp;L <CardSub>Last {Math.min(14, daily.length)} trading days</CardSub>
        </CardTitle>
        <div className="flex h-[150px] items-end gap-2.5 overflow-x-auto px-1 pt-2">
          {bars.length ? (
            bars.map((x, i) => {
              const pnl = Number(x.pnl) || 0
              const h = Math.max(4, Math.round((Math.abs(pnl) / maxAbs) * 105))
              return (
                <div key={i} className="flex min-w-[44px] flex-1 flex-col items-center gap-1" title={`${x.date}: ${fmtMoney(pnl)}`}>
                  <div className={cn('text-[9.5px] font-bold', pnlCls(pnl))}>
                    {pnl >= 0 ? '+' : ''}
                    {Math.round(pnl)}
                  </div>
                  <div
                    className={cn(
                      'w-[22px] rounded-t-[4px]',
                      pnl >= 0
                        ? 'bg-linear-to-b from-emerald-400 to-emerald-600'
                        : 'bg-linear-to-b from-red-400 to-red-600',
                    )}
                    style={{ height: h }}
                  />
                  <div className="whitespace-nowrap text-[9.5px] text-muted">{String(x.date ?? '').slice(5)}</div>
                </div>
              )
            })
          ) : (
            <span className="text-[11.5px] text-muted">No data</span>
          )}
        </div>
      </Card>

      <Card className="px-[18px] py-4">
        <CardTitle>P&amp;L by Strategy</CardTitle>
        <div className="overflow-auto">
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>STRATEGY FAMILY</TH>
                <TH>TRADES</TH>
                <TH>WIN RATE</TH>
                <TH>NET P&amp;L</TH>
              </TR>
            </THead>
            <TBody>
              {byStrategy.length ? (
                byStrategy.map((s: any, i: number) => (
                  <TR key={s.strategy ?? i}>
                    <TD>
                      <b>{s.strategy}</b>
                    </TD>
                    <TD>{s.trades}</TD>
                    <TD>{s.win_rate}%</TD>
                    <TD className={cn('font-bold', pnlCls(s.pnl))}>{fmtMoney(s.pnl)}</TD>
                  </TR>
                ))
              ) : (
                <TR className="hover:bg-transparent">
                  <TD colSpan={4} className="border-b-0 py-8 text-center text-[12px] text-muted">
                    No strategy P&amp;L yet
                  </TD>
                </TR>
              )}
            </TBody>
          </Table>
        </div>
      </Card>
    </>
  )
}
