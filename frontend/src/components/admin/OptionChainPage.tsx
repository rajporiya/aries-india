import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  FolderOpen,
  Layers,
  Loader2,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  Zap,
} from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtMoney, fmtNum, pnlCls, shortDT } from '@/lib/utils'
import { confirmDialog, toast } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { PageHeader, EmptyState } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, TagChip } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Table, TBody, TD, TH, THead, TR, TableWrap } from '@/components/ui/table'
import { PillTabs } from '@/components/ui/tabs'

/* ==========================================================================
   LIVE OPTION CHAIN TERMINAL — Option Chain / Trade / Open Position
   Real NSE CE/PE LTP, OI, volume + manual trade control (StrategyTradeControl)
   ========================================================================== */

const OCT_SYMBOLS = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'RELIANCE', 'HDFCBANK', 'TCS', 'INFY', 'ICICIBANK', 'SBIN', 'SENSEX']
const OCT_POLL_MS = 12000

type OptionType = 'CE' | 'PE'
type Side = 'BUY' | 'SELL'
type OctTab = 'chain' | 'trade' | 'positions'

interface TradeState {
  strike: number | null
  option_type: OptionType
  side: Side
  lots: number
  target_points: number
  sl_points: number
}

const EMPTY_TRADE: TradeState = {
  strike: null,
  option_type: 'CE',
  side: 'BUY',
  lots: 1,
  target_points: 0,
  sl_points: 0,
}

function ocFmtOI(v: unknown): string {
  const n = Number(v || 0)
  if (n >= 10000000) return (n / 10000000).toFixed(2) + 'Cr'
  if (n >= 100000) return (n / 100000).toFixed(2) + 'L'
  if (n >= 1000) return (n / 1000).toFixed(1) + 'K'
  return String(n)
}

function ocFmtVol(v: unknown): string {
  const n = Number(v || 0)
  if (n >= 100000) return (n / 100000).toFixed(2) + 'L'
  if (n >= 1000) return (n / 1000).toFixed(1) + 'K'
  return String(n)
}

function fmtRaw(n: unknown): string {
  const v = Number(n)
  return Number.isFinite(v) ? String(+v.toFixed(2)) : '0'
}

function findStrike(d: any, strike: unknown): any | null {
  return ((d && d.strikes) || []).find((x: any) => Math.abs(Number(x.strike) - Number(strike)) < 1e-6) || null
}

function legOf(d: any, tr: TradeState): any | null {
  const row = findStrike(d, tr.strike)
  return row ? (tr.option_type === 'CE' ? row.ce : row.pe) || {} : null
}

function ensureTrade(d: any, tr: TradeState): TradeState {
  const next = { ...tr }
  if (!findStrike(d, next.strike)) {
    const strikes: any[] = (d && d.strikes) || []
    const atm = strikes.find((x) => x.atm) || strikes[Math.floor(strikes.length / 2)]
    if (atm) next.strike = Number(atm.strike)
  }
  if (!next.option_type) next.option_type = 'CE'
  if (!next.side) next.side = 'BUY'
  if (!next.lots) next.lots = 1
  return next
}

function contractOf(p: any): string {
  const nj = p.notes_json || {}
  return nj.contract || (p.strategy_family === 'Manual Option' ? `${p.symbol} ${nj.strike || ''} ${nj.option_type || ''}` : p.symbol)
}

function nowTimeStr(): string {
  return new Date().toLocaleTimeString('en-IN', { hour12: false })
}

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

function SourceBadge({ d }: { d: any }) {
  if (d && d.source === 'NSE') {
    return (
      <Badge variant="green" className="gap-1.5">
        <span className="inline-block size-2 rounded-full bg-emerald-500 animate-live-dot" /> NSE REAL CHAIN
      </Badge>
    )
  }
  return <Badge variant="amber">SIMULATED FALLBACK</Badge>
}

function SpotChange({ d }: { d: any }) {
  if (d.spot_change_pct == null) {
    return (
      <span className="inline-flex items-center rounded-full border border-white/25 bg-white/10 px-2.5 py-[3px] text-[10.8px] font-bold text-sky-100">
        Underlying {fmtNum(d.underlying || d.spot)}
      </span>
    )
  }
  const up = Number(d.spot_change_pct) >= 0
  return (
    <Badge variant={up ? 'green' : 'red'} className="gap-1">
      {up ? <ArrowUp className="size-3" strokeWidth={3} /> : <ArrowDown className="size-3" strokeWidth={3} />}
      {Number(d.spot_change_pct).toFixed(2)}%
    </Badge>
  )
}

function QuoteCard({ d, tr, px }: { d: any; tr: TradeState; px: number }) {
  const row = findStrike(d, tr.strike)
  if (!row) {
    return <div className="py-9 text-center text-xs text-muted">Select a strike to see live quote</div>
  }
  const leg = (tr.option_type === 'CE' ? row.ce : row.pe) || {}
  const lot = Number(d.lot_size || 1)
  const lots = Math.max(1, Number(tr.lots || 1))
  const qty = lots * lot
  const val = px * qty
  const spot = Number(d.spot || 0)
  const strike = Number(row.strike)
  const money = spot > strike ? (tr.option_type === 'CE' ? 'ITM' : 'OTM') : spot < strike ? (tr.option_type === 'CE' ? 'OTM' : 'ITM') : 'ATM'
  const chg = Number(leg.chg || 0)
  const chgPct = Number(leg.chg_pct || 0)
  const up = chgPct >= 0
  return (
    <div className="rounded-[14px] border border-line bg-soft p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={tr.option_type === 'CE' ? 'green' : 'red'}>
            {tr.option_type === 'CE' ? 'CALL' : 'PUT'} {strike.toLocaleString('en-IN')}
          </Badge>
          <TagChip>{money}</TagChip>
          <span className="inline-flex items-center rounded-full border border-line bg-card px-2.5 py-[3px] text-[10.8px] font-bold text-muted">
            {d.expiry || ''}
          </span>
        </div>
        <div className="text-[11.5px] text-muted">Lot {lot}</div>
      </div>
      <div className={cn('my-2.5 text-[34px] font-extrabold leading-none tracking-[-.5px]', up ? 'text-green' : 'text-red')}>
        {fmtNum(leg.ltp)}{' '}
        <span className="ml-1.5 text-[13px] font-bold">
          {chg >= 0 ? '+' : ''}
          {fmtNum(chg)} ({up ? '+' : ''}
          {chgPct.toFixed(2)}%)
        </span>
      </div>
      <div className="mb-2.5 grid grid-cols-2 gap-2">
        <div className="rounded-[10px] border border-line bg-card px-2.5 py-2">
          <span className="block text-[10.5px] font-bold uppercase tracking-[.4px] text-muted">Open Interest</span>
          <b className="my-0.5 block text-sm text-ink">{ocFmtOI(leg.oi)}</b>
          <small className="text-[10.5px] text-muted">
            {Number(leg.oi_chg_pct || 0) >= 0 ? '+' : ''}
            {Number(leg.oi_chg_pct || 0).toFixed(1)}% OI chg
          </small>
        </div>
        <div className="rounded-[10px] border border-line bg-card px-2.5 py-2">
          <span className="block text-[10.5px] font-bold uppercase tracking-[.4px] text-muted">Volume</span>
          <b className="my-0.5 block text-sm text-ink">{ocFmtVol(leg.vol)}</b>
          <small className="text-[10.5px] text-muted">traded today</small>
        </div>
        <div className="rounded-[10px] border border-line bg-card px-2.5 py-2">
          <span className="block text-[10.5px] font-bold uppercase tracking-[.4px] text-muted">Implied Volatility</span>
          <b className="my-0.5 block text-sm text-ink">{leg.iv != null ? Number(leg.iv).toFixed(2) + '%' : '—'}</b>
          <small className="text-[10.5px] text-muted">NSE IV</small>
        </div>
        <div className="rounded-[10px] border border-line bg-card px-2.5 py-2">
          <span className="block text-[10.5px] font-bold uppercase tracking-[.4px] text-muted">Bid / Ask</span>
          <b className="my-0.5 block text-sm text-ink">
            {leg.bid ? fmtNum(leg.bid) : '—'} / {leg.ask ? fmtNum(leg.ask) : '—'}
          </b>
          <small className="text-[10.5px] text-muted">live depth</small>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-dashed border-line pt-2.5 text-xs text-muted">
        <span>
          {tr.side} {lots} lot × {lot} = <b className="text-ink">{qty}</b> qty
        </span>
        <span>
          Premium <b className="text-ink">{fmtNum(px)}</b>
        </span>
        <span>
          Order value <b className="text-ink">{fmtMoney(val)}</b>
        </span>
      </div>
    </div>
  )
}

export function OptionChainPage() {
  const role = useAuthStore((s) => s.user?.role || 'user')
  const historyPath = role === 'subadmin' ? '/subadmin/trade-history' : role === 'user' ? '/user/tradehistory' : '/admin/tradehistory'

  const [symbol, setSymbol] = useState('NIFTY')
  const [expiry, setExpiry] = useState('')
  const [data, setData] = useState<any>(null)
  const [tab, setTab] = useState<OctTab>('chain')
  const [positions, setPositions] = useState<any[]>([])
  const [orders, setOrders] = useState<any[]>([])
  const [posSummary, setPosSummary] = useState<any>({})
  const [trade, setTrade] = useState<TradeState>(EMPTY_TRADE)
  const [priceInput, setPriceInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [placing, setPlacing] = useState(false)
  const [updatedAt, setUpdatedAt] = useState('')

  const mountedRef = useRef(true)
  const busyRef = useRef(false)
  const symbolRef = useRef(symbol)
  const expiryRef = useRef(expiry)
  const tabRef = useRef<OctTab>(tab)
  const tradeRef = useRef<TradeState>(trade)
  const priceRef = useRef(priceInput)

  useEffect(() => {
    symbolRef.current = symbol
  }, [symbol])
  useEffect(() => {
    expiryRef.current = expiry
  }, [expiry])
  useEffect(() => {
    tabRef.current = tab
  }, [tab])
  useEffect(() => {
    tradeRef.current = trade
  }, [trade])
  useEffect(() => {
    priceRef.current = priceInput
  }, [priceInput])

  const fetchChain = useCallback(async (sym: string, exp: string): Promise<any | null> => {
    const d = await api('/optionchain?symbol=' + encodeURIComponent(sym) + (exp ? '&expiry=' + encodeURIComponent(exp) : ''))
    if (!d || !d.Status) return null
    if (!mountedRef.current) return d
    const prevTrade = tradeRef.current
    const nextTrade = ensureTrade(d, prevTrade)
    setData(d)
    setExpiry(d.expiry || exp || '')
    setUpdatedAt(nowTimeStr())
    const strikeChanged = nextTrade.strike !== prevTrade.strike
    // Legacy octTick() refreshed the Trade-tab reference price from the latest CE/PE
    // LTP on every chain refresh (~12s), so the ticket never submits a stale premium.
    const row = findStrike(d, nextTrade.strike)
    const leg = row ? (nextTrade.option_type === 'CE' ? row.ce : row.pe) : null
    const px = fmtRaw(leg && leg.ltp != null ? leg.ltp : 0)
    if (priceRef.current !== px) {
      priceRef.current = px
      setPriceInput(px)
    }
    if (
      strikeChanged ||
      nextTrade.option_type !== prevTrade.option_type ||
      nextTrade.side !== prevTrade.side ||
      nextTrade.lots !== prevTrade.lots
    ) {
      tradeRef.current = nextTrade
      setTrade(nextTrade)
    }
    return d
  }, [])

  const loadPositions = useCallback(async () => {
    const [p, o] = await Promise.all([api('/positions'), api('/orders')])
    if (!mountedRef.current) return
    if (p && p.Status) {
      setPositions(p.Data || [])
      setPosSummary(p.summary || {})
    }
    if (o && o.Status) setOrders(o.Data || [])
    setUpdatedAt(nowTimeStr())
  }, [])

  // Initial chain load
  useEffect(() => {
    mountedRef.current = true
    ;(async () => {
      await fetchChain(symbolRef.current, expiryRef.current)
      if (mountedRef.current) setLoading(false)
    })()
    return () => {
      mountedRef.current = false
    }
  }, [fetchChain])

  // 12s auto-refresh while mounted
  useEffect(() => {
    const id = window.setInterval(() => {
      if (busyRef.current) return
      busyRef.current = true
      const run = async () => {
        try {
          if (tabRef.current === 'positions') await loadPositions()
          else await fetchChain(symbolRef.current, expiryRef.current)
        } finally {
          busyRef.current = false
        }
      }
      void run()
    }, OCT_POLL_MS)
    return () => window.clearInterval(id)
  }, [fetchChain, loadPositions])

  const syncPriceFromLeg = (nextTrade: TradeState, d: any) => {
    const leg = legOf(d, nextTrade)
    const px = fmtRaw(leg && leg.ltp != null ? leg.ltp : 0)
    priceRef.current = px
    setPriceInput(px)
  }

  const updateTrade = (patch: Partial<TradeState>, resetPrice: boolean) => {
    const next: TradeState = { ...tradeRef.current, ...patch }
    tradeRef.current = next
    setTrade(next)
    if (resetPrice) syncPriceFromLeg(next, data)
  }

  const chooseSymbol = async (sym: string) => {
    if (sym === symbol && data) return
    setSymbol(sym)
    symbolRef.current = sym
    setExpiry('')
    expiryRef.current = ''
    const cleared: TradeState = { ...tradeRef.current, strike: null }
    tradeRef.current = cleared
    setTrade(cleared)
    priceRef.current = ''
    setPriceInput('')
    await fetchChain(sym, '')
    if (tabRef.current === 'positions') await loadPositions()
  }

  const chooseExpiry = async (exp: string) => {
    setExpiry(exp)
    expiryRef.current = exp
    const cleared: TradeState = { ...tradeRef.current, strike: null }
    tradeRef.current = cleared
    setTrade(cleared)
    priceRef.current = ''
    setPriceInput('')
    await fetchChain(symbolRef.current, exp)
  }

  const chooseTab = async (t: string) => {
    const next: OctTab = t === 'trade' ? 'trade' : t === 'positions' ? 'positions' : 'chain'
    setTab(next)
    tabRef.current = next
    if (next === 'positions') await loadPositions()
  }

  const openTrade = (opt: OptionType, strike: number) => {
    const next: TradeState = { ...tradeRef.current, option_type: opt, strike }
    tradeRef.current = next
    setTrade(next)
    syncPriceFromLeg(next, data)
    setTab('trade')
    tabRef.current = 'trade'
  }

  const reload = async () => {
    if (tabRef.current === 'positions') {
      await loadPositions()
      toast('Positions refreshed', 'success')
      return
    }
    const d = await fetchChain(symbolRef.current, expiryRef.current)
    if (d) {
      toast(
        d.source === 'NSE' ? 'Live NSE option chain refreshed' : 'Simulated fallback refreshed (NSE unavailable)',
        d.source === 'NSE' ? 'success' : 'warn',
      )
    }
  }

  const placeTrade = async () => {
    if (!data || placing) return
    const tr = tradeRef.current
    if (!findStrike(data, tr.strike)) {
      toast('Select a valid strike', 'warn')
      return
    }
    const px = Number(priceRef.current || 0) || Number((legOf(data, tr) || {}).ltp || 0)
    if (!(px > 0)) {
      toast('Premium must be greater than 0', 'warn')
      return
    }
    setPlacing(true)
    const res = await api('/optionchain/trade', 'POST', {
      symbol,
      expiry: data.expiry || expiry,
      strike: tr.strike,
      option_type: tr.option_type,
      side: tr.side,
      lots: tr.lots,
      lot_size: data.lot_size,
      price: px,
      target_points: tr.target_points,
      sl_points: tr.sl_points,
    })
    if (!mountedRef.current) return
    setPlacing(false)
    if (res && res.Status) {
      toast(res.message || 'Order placed', 'success')
      setTab('positions')
      tabRef.current = 'positions'
      await loadPositions()
    } else {
      toast((res && res.message) || 'Order failed', 'error')
    }
  }

  const closePos = (id: unknown) => {
    confirmDialog(
      'Square off position?',
      'Close this open position at the current market price / live option premium?',
      async () => {
        const d = await api('/positions/close', 'POST', { id })
        if (d && d.Status) {
          toast(d.message || 'Position closed', 'success')
          await loadPositions()
        } else toast((d && d.message) || 'Failed to close position', 'error')
      },
      'Square Off',
    )
  }

  const openPositions = useMemo(() => positions.filter((p) => p.status === 'OPEN'), [positions])
  const closedPositions = useMemo(() => positions.filter((p) => p.status === 'CLOSED').slice(0, 10), [positions])
  const openCount = openPositions.length

  if (loading && !data) {
    return (
      <>
        <PageHeader
          title="Option Chain Terminal"
          crumb="Option Chain"
          sub="Live NSE option chain with real CE/PE LTP, OI, volume & IV — place manual option trades and manage open positions"
        />
        <div className="flex items-center justify-center gap-2 rounded-[14px] border border-line bg-card p-10 text-xs text-muted shadow-card">
          <RefreshCw className="size-4 animate-spin-slow" /> Loading option chain…
        </div>
      </>
    )
  }

  if (!data) {
    return (
      <>
        <PageHeader
          title="Option Chain Terminal"
          crumb="Option Chain"
          sub="Live NSE option chain with real CE/PE LTP, OI, volume & IV — place manual option trades and manage open positions"
          actions={
            <Button variant="outline" size="sm" onClick={() => void reload()}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          }
        />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          Unable to load the option chain right now. Please refresh.
        </div>
      </>
    )
  }

  const tr = trade
  const row = findStrike(data, tr.strike)
  const leg = row ? (tr.option_type === 'CE' ? row.ce : row.pe) || {} : null
  const lot = Number(data.lot_size || 1)
  const lots = Math.max(1, Number(tr.lots || 1))
  const qty = lots * lot
  const px = Number(priceInput || (leg && leg.ltp) || 0)
  const activeExpiry = expiry || data.expiry || ''
  const expiries: string[] = data.expiries || []
  const sm = posSummary || {}

  return (
    <>
      <PageHeader
        title="Option Chain Terminal"
        crumb="Option Chain"
        sub="Live NSE option chain with real CE/PE LTP, OI, volume & IV — place manual option trades and manage open positions"
        actions={
          <>
            <SourceBadge d={data} />
            <Button variant="outline" size="sm" onClick={() => void reload()}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          </>
        }
      />

      {/* Symbol / expiry selector + live spot card */}
      <div className="mb-4 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PillTabs
            className="mb-0"
            value={symbol}
            onChange={(k) => void chooseSymbol(k)}
            items={OCT_SYMBOLS.map((x) => ({ key: x, label: x }))}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11.5px] font-bold text-muted">EXPIRY</span>
            {expiries.length ? (
              expiries.map((e) => {
                const active = e === activeExpiry
                return (
                  <button
                    key={e}
                    type="button"
                    onClick={() => void chooseExpiry(e)}
                    className={cn(
                      'inline-flex cursor-pointer items-center rounded-full border border-line bg-card px-2.5 py-1 text-[11px] font-semibold text-ink2 transition-all hover:border-teal/35 hover:text-teal-d',
                      active && 'brand-gradient border-transparent text-white shadow-[0_3px_10px_rgba(13,148,136,.25)] hover:text-white',
                    )}
                  >
                    {e}
                  </button>
                )
              })
            ) : (
              <span className="text-[11.5px] text-muted">Nearest</span>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3.5 rounded-[14px] bg-linear-to-br from-[#07111f] via-[#0d2b4a] to-[#0b4a63] px-[18px] py-4 text-white">
          <div className="min-w-0">
            <div className="text-[11px] font-extrabold uppercase tracking-[1.2px] text-sky-300">
              {data.symbol} · {data.label || ''} · SPOT
            </div>
            <div className="mt-0.5 text-[30px] font-extrabold leading-tight tracking-[-.4px]">{fmtNum(data.spot)}</div>
            <div className="mt-1">
              <SpotChange d={data} />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11.5px] text-slate-300">
              <SourceBadge d={data} />
              {data.feed_timestamp && <span>NSE feed {data.feed_timestamp}</span>}
              {data.fetched_at && <span>· fetched {String(data.fetched_at).slice(11)}</span>}
            </div>
          </div>
          <div className="text-left text-[11.5px] leading-[1.7] text-slate-300 sm:text-right">
            <div>
              Expiry: <b className="text-white">{data.expiry || '—'}</b> · Lot size: <b className="text-white">{Number(data.lot_size || 0)}</b> ·
              Strike step: <b className="text-white">{Number(data.step || 0)}</b>
            </div>
            <div>Auto-refresh every {OCT_POLL_MS / 1000}s{updatedAt ? ` · updated ${updatedAt}` : ''}</div>
            <div>Source: {data.data_source || ''}</div>
          </div>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <PillTabs
          className="mb-0"
          value={tab}
          onChange={(k) => void chooseTab(k)}
          items={[
            {
              key: 'chain',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="size-3.5" /> Option Chain
                </span>
              ),
            },
            {
              key: 'trade',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Zap className="size-3.5" /> Trade
                </span>
              ),
            },
            {
              key: 'positions',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <FolderOpen className="size-3.5" /> Open Position{openCount ? ` (${openCount})` : ''}
                </span>
              ),
            },
          ]}
        />
        <span className="text-[11.5px] text-muted">
          Manual trade control · <b className="text-ink2">StrategyTradeControl</b> · LIVE when routing enabled, otherwise Paper
        </span>
      </div>

      {tab === 'chain' && (
        <>
          {data.message && (
            <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>{data.message}</span>
            </div>
          )}
          <TableWrap>
            <Table className="min-w-[980px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH className="bg-indigo-50 text-right text-indigo-800 dark:bg-indigo-400/10 dark:text-indigo-200">CALL OI</TH>
                  <TH className="bg-indigo-50 text-right text-indigo-800 dark:bg-indigo-400/10 dark:text-indigo-200">CALL CHG%</TH>
                  <TH className="bg-indigo-50 text-right text-indigo-800 dark:bg-indigo-400/10 dark:text-indigo-200">
                    CALL LTP <small className="text-[9.5px] font-semibold normal-case tracking-normal opacity-75">· click to trade</small>
                  </TH>
                  <TH className="bg-indigo-50 text-right text-indigo-800 dark:bg-indigo-400/10 dark:text-indigo-200">CALL VOL</TH>
                  <TH className="bg-indigo-50 text-right text-indigo-800 dark:bg-indigo-400/10 dark:text-indigo-200">CALL IV</TH>
                  <TH className="bg-soft text-center">STRIKE</TH>
                  <TH className="bg-emerald-50 text-right text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-200">PUT IV</TH>
                  <TH className="bg-emerald-50 text-right text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-200">PUT VOL</TH>
                  <TH className="bg-emerald-50 text-right text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-200">
                    PUT LTP <small className="text-[9.5px] font-semibold normal-case tracking-normal opacity-75">· click to trade</small>
                  </TH>
                  <TH className="bg-emerald-50 text-right text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-200">PUT CHG%</TH>
                  <TH className="bg-emerald-50 text-left text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-200">PUT OI</TH>
                </TR>
              </THead>
              <TBody>
                {(data.strikes || []).length === 0 ? (
                  <TR className="hover:bg-transparent">
                    <TD colSpan={11}>
                      <div className="py-8 text-center">
                        <div className="text-[13.5px] font-bold text-ink2">No strikes available</div>
                      </div>
                    </TD>
                  </TR>
                ) : (
                  (data.strikes || []).map((s: any) => {
                    const ce = s.ce || {}
                    const pe = s.pe || {}
                    const chgCell = (c: unknown) => (
                      <span className={Number(c) >= 0 ? 'text-green' : 'text-red'}>
                        {Number(c || 0) >= 0 ? '+' : ''}
                        {Number(c || 0).toFixed(2)}%
                      </span>
                    )
                    const strike = Number(s.strike)
                    return (
                      <TR key={strike} className={cn(s.atm && 'bg-teal/[.06] hover:bg-teal/10')}>
                        <TD className={cn('whitespace-nowrap text-right tabular-nums', ce.itm && 'bg-amber-500/[.07] dark:bg-amber-400/10')}>
                          {ocFmtOI(ce.oi)}
                        </TD>
                        <TD className="whitespace-nowrap text-right tabular-nums">{chgCell(ce.chg_pct)}</TD>
                        <TD className="whitespace-nowrap text-right tabular-nums">
                          <button
                            type="button"
                            onClick={() => openTrade('CE', strike)}
                            title="Click to trade this CALL"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-bold text-ink transition-colors hover:bg-teal/15 hover:text-teal-d"
                          >
                            {fmtNum(ce.ltp)}
                            <Plus className="size-3 text-teal" strokeWidth={3} />
                          </button>
                        </TD>
                        <TD className="whitespace-nowrap text-right tabular-nums">{ocFmtVol(ce.vol)}</TD>
                        <TD className="whitespace-nowrap text-right text-[11.5px] tabular-nums text-muted">
                          {ce.iv != null ? Number(ce.iv).toFixed(1) : '—'}
                        </TD>
                        <TD
                          className={cn(
                            'whitespace-nowrap text-center font-extrabold',
                            s.atm ? 'bg-teal/15 text-teal-d' : 'bg-soft text-ink',
                          )}
                        >
                          {s.atm && (
                            <Badge variant="teal" className="mb-0.5">
                              ATM
                            </Badge>
                          )}
                          <div>{strike.toLocaleString('en-IN')}</div>
                        </TD>
                        <TD className="whitespace-nowrap text-right text-[11.5px] tabular-nums text-muted">
                          {pe.iv != null ? Number(pe.iv).toFixed(1) : '—'}
                        </TD>
                        <TD className="whitespace-nowrap text-right tabular-nums">{ocFmtVol(pe.vol)}</TD>
                        <TD className="whitespace-nowrap text-right tabular-nums">
                          <button
                            type="button"
                            onClick={() => openTrade('PE', strike)}
                            title="Click to trade this PUT"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-bold text-ink transition-colors hover:bg-teal/15 hover:text-teal-d"
                          >
                            {fmtNum(pe.ltp)}
                            <Plus className="size-3 text-teal" strokeWidth={3} />
                          </button>
                        </TD>
                        <TD className="whitespace-nowrap text-right tabular-nums">{chgCell(pe.chg_pct)}</TD>
                        <TD className={cn('whitespace-nowrap text-left tabular-nums', pe.itm && 'bg-amber-500/[.07] dark:bg-amber-400/10')}>
                          {ocFmtOI(pe.oi)}
                        </TD>
                      </TR>
                    )
                  })
                )}
              </TBody>
            </Table>
          </TableWrap>
          <div className="mt-2 text-[11.5px] text-muted">
            {data.source === 'NSE'
              ? 'Real NSE option chain (option-chain-v3) — CE/PE last price, open interest, volume, IV & change are fetched live with a 12s cache. Strikes shown: 13 around ATM.'
              : 'NSE feed unavailable — simulated ladder around the live spot is shown for continuity and clearly badged.'}
          </div>
        </>
      )}

      {tab === 'trade' && (
        <>
          {data.message && (
            <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>{data.message}</span>
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>
                  <Zap className="size-4 text-teal" /> Manual Option Order
                  <span className="text-[11.5px] font-medium text-muted">StrategyTradeControl</span>
                </CardTitle>
              </CardHeader>

              <div className="mb-2.5">
                <div className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-[.5px] text-ink2">Underlying / Expiry</div>
                <div className="flex flex-wrap items-center gap-2">
                  <TagChip>{symbol}</TagChip>
                  <span className="inline-flex items-center rounded-full border border-line bg-soft px-2.5 py-[3px] text-[10.8px] font-bold text-muted">
                    {data.expiry || '—'}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-line bg-soft px-2.5 py-[3px] text-[10.8px] font-bold text-muted">
                    Lot size {Number(data.lot_size || 0)}
                  </span>
                </div>
              </div>

              <div className="mb-2.5">
                <div className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-[.5px] text-ink2">Side</div>
                <PillTabs
                  className="mb-0"
                  value={tr.side}
                  onChange={(k) => updateTrade({ side: k === 'SELL' ? 'SELL' : 'BUY' }, true)}
                  items={[
                    { key: 'BUY', label: 'BUY' },
                    { key: 'SELL', label: 'SELL' },
                  ]}
                />
              </div>

              <div className="mb-2.5">
                <div className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-[.5px] text-ink2">Option Type</div>
                <PillTabs
                  className="mb-0"
                  value={tr.option_type}
                  onChange={(k) => updateTrade({ option_type: k === 'PE' ? 'PE' : 'CE' }, true)}
                  items={[
                    { key: 'CE', label: 'CALL (CE)' },
                    { key: 'PE', label: 'PUT (PE)' },
                  ]}
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                <Field label="Strike" required className="md:col-span-2">
                  <NativeSelect
                    value={tr.strike != null ? String(tr.strike) : ''}
                    onChange={(e) => updateTrade({ strike: Number(e.target.value) }, true)}
                  >
                    {(data.strikes || []).map((x: any) => (
                      <option key={x.strike} value={Number(x.strike)}>
                        {Number(x.strike).toLocaleString('en-IN')} · CE {fmtNum(x.ce && x.ce.ltp)} / PE {fmtNum(x.pe && x.pe.ltp)}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="Lots" required>
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    value={tr.lots}
                    onChange={(e) => updateTrade({ lots: Math.max(1, Math.min(100, Math.floor(Number(e.target.value)) || 1)) }, false)}
                  />
                </Field>
                <Field label="Order Type">
                  <NativeSelect disabled value="MARKET" onChange={() => undefined}>
                    <option value="MARKET">MARKET</option>
                  </NativeSelect>
                </Field>
                <Field label="Reference Price (₹)">
                  <Input
                    type="number"
                    step="0.05"
                    min="0"
                    value={priceInput}
                    onChange={(e) => {
                      priceRef.current = e.target.value
                      setPriceInput(e.target.value)
                    }}
                  />
                </Field>
                <Field label="Target (premium pts, optional)">
                  <Input
                    type="number"
                    min="0"
                    step="0.05"
                    value={tr.target_points}
                    onChange={(e) => updateTrade({ target_points: Math.max(0, Number(e.target.value) || 0) }, false)}
                  />
                </Field>
                <Field label="Stop Loss (premium pts, optional)">
                  <Input
                    type="number"
                    min="0"
                    step="0.05"
                    value={tr.sl_points}
                    onChange={(e) => updateTrade({ sl_points: Math.max(0, Number(e.target.value) || 0) }, false)}
                  />
                </Field>
              </div>

              <div className="my-2.5 text-[11.5px] leading-relaxed text-muted">
                Orders route through the broker adapters when <b className="text-ink2">Live Order Routing</b> is ON, your{' '}
                <b className="text-ink2">Live Trading</b> is ON and a broker is connected — otherwise a paper fill is recorded. Every
                order writes to Orders, Trade Response (broker JSON) and Open Positions (square off any time).
              </div>

              <Button
                variant="teal"
                className="w-full py-2.5 text-[13px]"
                onClick={() => void placeTrade()}
                disabled={placing || !row}
              >
                {placing ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Placing order…
                  </>
                ) : (
                  <>
                    <Zap className="size-4" /> Place {tr.side} Order — {symbol} {tr.option_type}
                  </>
                )}
              </Button>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Live Quote &amp; Order Value</CardTitle>
              </CardHeader>
              <QuoteCard d={data} tr={tr} px={px} />
              <div className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
                • Click any <b className="text-ink2">CALL LTP</b> or <b className="text-ink2">PUT LTP</b> in the Option Chain tab to jump
                straight into a trade for that strike.
                <br />• Positions are marked with the latest real option premium from the NSE chain and can be squared off from{' '}
                <b className="text-ink2">Open Position</b> or <b className="text-ink2">Positions &amp; Orders</b>.
                <br />• Paper mode is always available outside market hours for testing.
              </div>
            </Card>
          </div>
        </>
      )}

      {tab === 'positions' && (
        <>
          <KpiGrid>
            <KpiCard label="Open Positions" value={sm.open_count || openCount} sub="Managed manually or by engine" tone="blue" />
            <KpiCard
              label="Unrealised P&L"
              value={fmtMoney(sm.unrealised_pnl || 0)}
              sub="Marked at live premium / price"
              tone={Number(sm.unrealised_pnl || 0) >= 0 ? 'green' : 'red'}
            />
            <KpiCard
              label="Realised Today"
              value={fmtMoney(sm.realised_today || 0)}
              sub={`${sm.closed_today || 0} closed today`}
              tone={Number(sm.realised_today || 0) >= 0 ? 'green' : 'red'}
            />
            <KpiCard label="Orders" value={orders.length} sub="Latest entry & exit orders" tone="teal" />
          </KpiGrid>

          <Panel
            className="mb-4"
            title="Open Positions"
            right="Live P&L uses real option premiums when available · Square Off closes at market"
          >
            {openPositions.length ? (
              <Table className="min-w-[1020px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>STRATEGY</TH>
                    <TH>CONTRACT</TH>
                    <TH>TYPE</TH>
                    <TH className="text-right">QTY</TH>
                    <TH className="text-right">ENTRY</TH>
                    <TH className="text-right">LTP</TH>
                    <TH className="text-right">LIVE P&amp;L</TH>
                    <TH>MODE</TH>
                    <TH>OPENED</TH>
                    <TH>ACTION</TH>
                  </TR>
                </THead>
                <TBody>
                  {openPositions.map((p) => {
                    const nj = p.notes_json || {}
                    return (
                      <TR key={p.id}>
                        <TD>
                          <b className="text-ink">{p.strategy_name}</b>
                          <div className="text-[11.5px] text-muted">
                            {p.strategy_family}
                            {nj.manual ? ' · manual' : ''}
                          </div>
                        </TD>
                        <TD>
                          <b className="text-ink">{contractOf(p)}</b>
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
                    )
                  })}
                </TBody>
              </Table>
            ) : (
              <EmptyState
                icon={<Package />}
                title="No open positions"
                sub="Click a CALL/PUT LTP in the Option Chain tab or use the Trade tab to place a manual option order."
              />
            )}
          </Panel>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel title="Recent Orders" sub={`latest ${Math.min(15, orders.length)}`} scrollClassName="max-h-[420px]">
              {orders.length ? (
                <Table className="min-w-[820px]">
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>TIME</TH>
                      <TH>CONTRACT / ORDER</TH>
                      <TH>SIDE</TH>
                      <TH className="text-right">QTY</TH>
                      <TH className="text-right">PRICE</TH>
                      <TH>MODE</TH>
                      <TH>STATUS</TH>
                      <TH>RESPONSE</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {orders.slice(0, 15).map((o) => (
                      <TR key={o.id}>
                        <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(o.created_at)}</TD>
                        <TD>
                          <b className="text-ink">{o.trading_symbol || o.symbol}</b>
                          <div className="text-[11.5px] text-muted">
                            {o.broker_name || ''} {o.broker_order_id || ''}
                          </div>
                        </TD>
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
                        <TD className="text-[11.5px] text-muted">{String(o.message || '').slice(0, 90)}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              ) : (
                <EmptyState icon={<Receipt />} title="No orders yet" />
              )}
            </Panel>

            <Panel
              title="Recently Closed"
              scrollClassName="max-h-[420px]"
              right={
                <Link to={historyPath} className="text-[11.5px] font-bold text-cyan hover:underline">
                  Trade History →
                </Link>
              }
            >
              {closedPositions.length ? (
                <Table className="min-w-[900px]">
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>CONTRACT</TH>
                      <TH>STRATEGY</TH>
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
                    {closedPositions.map((p) => (
                      <TR key={p.id}>
                        <TD>
                          <b className="text-ink">{contractOf(p)}</b>
                        </TD>
                        <TD>{p.strategy_name}</TD>
                        <TD>
                          <Badge variant={p.trade_type === 'BUY' ? 'green' : 'red'}>{p.trade_type}</Badge>
                        </TD>
                        <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(p.qty, 0)}</TD>
                        <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(p.entry_price, 2)}</TD>
                        <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(p.exit_price, 2)}</TD>
                        <TD className={cn('whitespace-nowrap text-right font-bold tabular-nums', pnlCls(p.pnl))}>{fmtMoney(p.pnl)}</TD>
                        <TD>
                          <Badge variant="gray">{String(p.exit_reason || '—').replace('_', ' ')}</Badge>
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
          </div>
        </>
      )}
    </>
  )
}
