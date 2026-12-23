import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bell,
  ChevronsUpDown,
  LayoutGrid,
  List,
  Play,
  RefreshCw,
  Square,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtNum, istNow } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { useMarketStore, wsAlive } from '@/stores/market'
import { PageHeader } from '@/components/shared/PageHeader'
import { SearchInput } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { PillTabs } from '@/components/ui/tabs'

/* ==========================================================================
   Live NSE Market — all indices dashboard (official NSE data via backend)
   2s polling, tick flash animations, IST clock, demo tick preview
   ========================================================================== */

const MKT_HERO_NAMES = ['NIFTY 50', 'NIFTY BANK', 'NIFTY FINANCIAL SERVICES', 'NIFTY MIDCAP SELECT', 'INDIA VIX']
const MKT_HERO_SHORT: Record<string, string> = {
  'NIFTY 50': 'NIFTY 50',
  'NIFTY BANK': 'BANK NIFTY',
  'NIFTY FINANCIAL SERVICES': 'FIN NIFTY',
  'NIFTY MIDCAP SELECT': 'MIDCAP SELECT',
  'INDIA VIX': 'INDIA VIX',
}
const MKT_CAT_LABELS: Record<string, string> = {
  ALL: 'All Indices',
  'INDICES ELIGIBLE IN DERIVATIVES': 'Derivatives',
  'BROAD MARKET INDICES': 'Broad Market',
  'SECTORAL INDICES': 'Sectoral',
  'THEMATIC INDICES': 'Thematic',
  'STRATEGY INDICES': 'Strategy',
  'FIXED INCOME INDICES': 'Fixed Income',
  SIMULATED: 'Simulated',
}
const MKT_POLL_MS = 2000

interface IndexRow {
  symbol: string
  short?: string
  index_symbol?: string
  category?: string
  price?: number | null
  change?: number | null
  change_pct?: number | null
  open?: number | null
  high?: number | null
  low?: number | null
  prev_close?: number | null
  pe?: number | null
  advances?: number | null
  declines?: number | null
  per_change_30d?: number | null
  per_change_365d?: number | null
  [key: string]: any
}

type FlashDir = 'up' | 'down'

interface MktState {
  data: any | null
  prev: Record<string, number>
  flash: Record<string, FlashDir>
  flashSeq: number
  sim: boolean
  simPrices: Record<string, number> | null
  lastTick: string
  lastRefresh: string
}

const MKT_COLS: Array<{ key: string; label: string; num: boolean }> = [
  { key: 'symbol', label: 'INDEX', num: false },
  { key: 'category', label: 'CATEGORY', num: false },
  { key: 'price', label: 'LAST', num: true },
  { key: 'change', label: 'CHANGE', num: true },
  { key: 'change_pct', label: 'CHG %', num: true },
  { key: 'open', label: 'OPEN', num: true },
  { key: 'high', label: 'HIGH', num: true },
  { key: 'low', label: 'LOW', num: true },
  { key: 'prev_close', label: 'PREV CLOSE', num: true },
  { key: 'per_change_30d', label: '30D %', num: true },
  { key: 'per_change_365d', label: '1Y %', num: true },
  { key: 'pe', label: 'P/E', num: true },
  { key: 'adv', label: 'ADV / DEC', num: true },
]

function mktNum(v: unknown, d = 2): string {
  return v == null ? '—' : fmtNum(v, d)
}

function mktCatLabel(c: string): string {
  return MKT_CAT_LABELS[c] || c || 'Other'
}

/** IST wall-clock time string HH:MM:SS. */
function istTimeStr(): string {
  const d = istNow()
  return [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()].map((n) => String(n).padStart(2, '0')).join(':')
}

/** NSE trading hours: Mon–Fri 09:15 – 15:30 IST. */
function isMarketOpenNow(): boolean {
  const d = istNow()
  const day = d.getUTCDay()
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes()
  return day >= 1 && day <= 5 && mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30
}

function mktViewIndices(m: MktState): IndexRow[] {
  const base: IndexRow[] = (m.data && m.data.indices) || []
  if (!m.sim) return base
  const sp = m.simPrices || {}
  return base.map((x) => {
    if (x.price == null) return x
    const p = sp[x.symbol] != null ? sp[x.symbol] : x.price
    const prevClose = x.prev_close != null ? x.prev_close : x.price - (x.change || 0)
    const chg = +(p - prevClose).toFixed(2)
    const pct = prevClose ? +((chg / prevClose) * 100).toFixed(2) : 0
    return { ...x, price: +p.toFixed(2), change: chg, change_pct: pct }
  })
}

function mktSimTick(m: MktState): Record<string, number> {
  const base: IndexRow[] = (m.data && m.data.indices) || []
  const out: Record<string, number> = { ...(m.simPrices || {}) }
  base.forEach((x) => {
    if (x.price == null) return
    const cur = out[x.symbol] != null ? out[x.symbol] : x.price
    const isVix = x.symbol === 'INDIA VIX'
    const vol = isVix ? 0.0018 : x.price >= 10000 ? 0.00028 : 0.00055
    const shock = (Math.random() - 0.5) * 2 * vol
    const pull = ((x.price - cur) / x.price) * 0.35
    let next = cur * (1 + shock + pull)
    const diff = (next - x.price) / x.price
    const cap = isVix ? 0.012 : 0.004
    if (Math.abs(diff) > cap) next = x.price * (1 + Math.sign(diff) * cap)
    if (Math.abs(next - cur) < 1e-9) next = cur + (Math.random() < 0.5 ? -1 : 1) * (isVix ? 0.01 : 0.05)
    out[x.symbol] = +next.toFixed(2)
  })
  return out
}

function applySnapshot(m: MktState): MktState {
  const before = m.prev || {}
  const view = mktViewIndices(m)
  const flash: Record<string, FlashDir> = {}
  view.forEach((x) => {
    const old = before[x.symbol]
    if (old != null && x.price != null && Math.abs(x.price - old) > 1e-9) {
      flash[x.symbol] = x.price > old ? 'up' : 'down'
    }
  })
  const prev: Record<string, number> = {}
  view.forEach((x) => {
    if (x.price != null) prev[x.symbol] = x.price
  })
  const anyFlash = Object.keys(flash).length > 0
  return {
    ...m,
    prev,
    flash,
    flashSeq: m.flashSeq + (anyFlash ? 1 : 0),
    lastTick: anyFlash ? istTimeStr() : m.lastTick,
  }
}

function mktSortVal(x: IndexRow, key: string): string | number | null {
  if (key === 'symbol') return String(x.symbol || '').toLowerCase()
  if (key === 'category') return mktCatLabel(x.category || '').toLowerCase()
  if (key === 'adv') {
    if (x.advances == null && x.declines == null) return null
    return Number(x.advances || 0) - Number(x.declines || 0)
  }
  const v = x[key]
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return null
  return Number(v)
}

function flashCls(fl?: FlashDir): string {
  return fl === 'up' ? 'animate-flash-up' : fl === 'down' ? 'animate-flash-down' : ''
}

function SortIcon({ state }: { state: '' | 'asc' | 'desc' }) {
  if (state === 'asc') return <ArrowUp className="size-3 shrink-0 text-teal" />
  if (state === 'desc') return <ArrowDown className="size-3 shrink-0 text-teal" />
  return <ChevronsUpDown className="size-3 shrink-0 text-muted/70" />
}

function TickerArrow({ dir }: { dir: FlashDir }) {
  return dir === 'up' ? (
    <ArrowUp className="ml-1 inline size-3.5 align-middle text-green" strokeWidth={3} />
  ) : (
    <ArrowDown className="ml-1 inline size-3.5 align-middle text-red" strokeWidth={3} />
  )
}

function LiveBadge({ m, d }: { m: MktState; d: any }) {
  if (m.sim) {
    return (
      <Badge variant="amber" className="gap-1.5">
        <Play className="size-3" /> DEMO TICKS · NSE ANCHORED
      </Badge>
    )
  }
  if (d && d.source === 'NSE' && d.live) {
    return (
      <Badge variant="green" className="gap-1.5">
        <span className="inline-block size-2 rounded-full bg-emerald-500 animate-live-dot" />
        LIVE · NSE{d.fast_feed && d.fast_feed.active ? ' + FAST' : ''}
      </Badge>
    )
  }
  if (d && d.source === 'NSE') {
    return <Badge variant="amber">CACHED · NSE</Badge>
  }
  return <Badge variant="red">SIMULATED FALLBACK</Badge>
}

function HeroCard({ x, fl, seq }: { x: IndexRow; fl?: FlashDir; seq: number }) {
  const up = Number(x.change_pct) >= 0
  const nm = MKT_HERO_SHORT[x.symbol] || x.short || x.symbol
  const fcl = flashCls(fl)
  return (
    <div className="relative min-w-0 overflow-hidden rounded-[14px] border border-line bg-card px-3.5 py-[13px] shadow-card">
      <div className={cn('absolute inset-x-0 top-0 h-[3px]', up ? 'bg-emerald-500' : 'bg-red-500')} />
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-extrabold uppercase tracking-[.5px] text-ink2">{nm}</span>
        <Badge variant={up ? 'green' : 'red'} className="shrink-0 gap-0.5">
          {up ? <ArrowUp className="size-2.5" strokeWidth={3} /> : <ArrowDown className="size-2.5" strokeWidth={3} />}
          {Number(x.change_pct ?? 0).toFixed(2)}%
        </Badge>
      </div>
      <div key={`px-${x.symbol}-${seq}`} className={cn('-ml-1.5 mt-1.5 inline-block rounded-lg px-1.5 text-[24px] font-extrabold leading-tight tracking-[-.4px] text-ink', fcl)}>
        {fmtNum(x.price, 2)}
        {fl && <TickerArrow dir={fl} />}
      </div>
      <div key={`chg-${x.symbol}-${seq}`} className={cn('-ml-1.5 mt-0.5 inline-block rounded-md px-1.5 text-[11.5px] font-bold', up ? 'text-green' : 'text-red', fcl)}>
        {x.change != null ? (Number(x.change) >= 0 ? '+' : '') + fmtNum(x.change, 2) : '—'}{' '}
        <span className="font-medium text-muted">prev {mktNum(x.prev_close)}</span>
      </div>
      <div className="mt-[9px] flex justify-between gap-1.5 border-t border-dashed border-line pt-2 text-[11px] font-bold text-ink2">
        {(
          [
            ['Open', x.open],
            ['High', x.high],
            ['Low', x.low],
          ] as Array<[string, unknown]>
        ).map(([label, val]) => (
          <span key={label} className="flex flex-col gap-px">
            <i className="text-[9.5px] font-bold uppercase not-italic tracking-[.4px] text-muted">{label}</i>
            {mktNum(val)}
          </span>
        ))}
      </div>
    </div>
  )
}

export function LiveMarketPage() {
  const initialRef = useRef<MktState>({
    data: null,
    prev: {},
    flash: {},
    flashSeq: 0,
    sim: false,
    simPrices: null,
    lastTick: '',
    lastRefresh: '',
  })
  const [m, setM] = useState<MktState>(initialRef.current)
  const mRef = useRef<MktState>(initialRef.current)
  const mountedRef = useRef(true)
  const busyRef = useRef(false)
  const flashTimer = useRef<number | null>(null)

  const [tab, setTab] = useState<'cards' | 'table'>('cards')
  const [cat, setCat] = useState('ALL')
  const [search, setSearch] = useState('')
  const [sortKey, setSortKey] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<'' | 'asc' | 'desc'>('')
  const [clock, setClock] = useState<string>(() => istTimeStr())

  const wsStatus = useMarketStore((s) => s.wsStatus)
  const wsLastMsg = useMarketStore((s) => s.wsLastMsg)
  const wsTs = useMarketStore((s) => s.wsTs)
  const wsCount = useMarketStore((s) => s.wsCount)
  const wsPrices = useMarketStore((s) => s.prices)

  const commit = useCallback((next: MktState) => {
    mRef.current = next
    setM(next)
  }, [])

  const scheduleFlashClear = useCallback(() => {
    if (flashTimer.current) window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => {
      flashTimer.current = null
      const cur = mRef.current
      if (Object.keys(cur.flash).length) commit({ ...cur, flash: {} })
    }, 1100)
  }, [commit])

  const load = useCallback(
    async (silent: boolean): Promise<any | null> => {
      if (busyRef.current) return null
      busyRef.current = true
      let d: any = null
      try {
        d = await api('/livemarket')
      } finally {
        busyRef.current = false
      }
      if (!mountedRef.current) return d
      if (!d || !d.Status) return d

      const cur = mRef.current
      let next: MktState = { ...cur, data: d, lastRefresh: istTimeStr() }
      if (next.sim) next = { ...next, simPrices: mktSimTick(next) }
      else next = { ...next, simPrices: null }

      let flashed = false
      if (silent) {
        next = applySnapshot(next)
        flashed = true
      } else if (next.sim) {
        next = applySnapshot(next)
        flashed = true
      } else {
        const prevMap: Record<string, number> = {}
        mktViewIndices(next).forEach((x) => {
          if (x.price != null) prevMap[x.symbol] = x.price
        })
        next = { ...next, prev: prevMap, flash: {} }
      }
      commit(next)
      if (flashed) scheduleFlashClear()
      return d
    },
    [commit, scheduleFlashClear],
  )

  // Initial load + 2s polling + 1s IST clock.
  useEffect(() => {
    mountedRef.current = true
    void load(false)
    const pollId = window.setInterval(() => {
      // The 1s WebSocket stream is primary; REST polling is only the fallback.
      if (!wsAlive()) void load(true)
    }, MKT_POLL_MS)
    const clockId = window.setInterval(() => setClock(istTimeStr()), 1000)
    return () => {
      mountedRef.current = false
      window.clearInterval(pollId)
      window.clearInterval(clockId)
      if (flashTimer.current) {
        window.clearTimeout(flashTimer.current)
        flashTimer.current = null
      }
    }
  }, [load])

  // Merge the ~1s WebSocket quote stream into the indices table/cards (legacy wsApplyMarket).
  useEffect(() => {
    if (!wsPrices.length) return
    const cur = mRef.current
    if (!cur.data || cur.sim) return
    const live: Record<string, any> = {}
    wsPrices.forEach((p) => {
      live[p.symbol] = p
    })
    let changed = false
    const indices = ((cur.data.indices || []) as IndexRow[]).map((x) => {
      const q = live[x.symbol]
      if (!q || q.price == null) return x
      changed = true
      return {
        ...x,
        price: q.price,
        change: q.change != null ? q.change : x.change,
        change_pct: q.change_pct != null ? q.change_pct : x.change_pct,
        open: q.open != null ? q.open : x.open,
        high: q.high != null ? q.high : x.high,
        low: q.low != null ? q.low : x.low,
        prev_close: q.prev_close != null ? q.prev_close : x.prev_close,
      }
    })
    if (!changed) return
    const next = applySnapshot({
      ...cur,
      data: {
        ...cur.data,
        indices,
        ws_stream: { ts: wsTs, count: wsPrices.length, market_open: cur.data.market_open },
      },
      lastRefresh: wsTs || istTimeStr(),
    })
    commit(next)
    scheduleFlashClear()
  }, [wsPrices, wsTs, commit, scheduleFlashClear])

  const toggleSim = () => {
    const cur = mRef.current
    const sim = !cur.sim
    let next: MktState = { ...cur, sim, simPrices: sim ? mktSimTick({ ...cur, sim, simPrices: null }) : null }
    next = applySnapshot(next)
    commit(next)
    scheduleFlashClear()
    toast(
      sim ? 'Demo ticks ON — preview live digit changes around real NSE prices' : 'Demo ticks OFF — pure live NSE data',
      sim ? 'warn' : 'success',
    )
  }

  const reload = async () => {
    const cur = mRef.current
    if (cur.sim) {
      let next: MktState = { ...cur, simPrices: mktSimTick(cur) }
      next = applySnapshot(next)
      commit(next)
      scheduleFlashClear()
      toast('Demo tick generated', 'warn')
      return
    }
    const d = await load(false)
    toast(
      d && d.source === 'NSE' ? 'Live NSE data refreshed' : 'Refreshed (NSE feed unavailable)',
      d && d.source === 'NSE' ? 'success' : 'warn',
    )
  }

  const sortBy = (key: string) => {
    if (sortKey !== key) {
      setSortKey(key)
      setSortDir('asc')
    } else if (sortDir === 'asc') {
      setSortDir('desc')
    } else {
      setSortKey(null)
      setSortDir('')
    }
  }

  const view = useMemo(() => mktViewIndices(m), [m])
  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    ;((m.data && m.data.indices) || []).forEach((x: IndexRow) => {
      const k = x.category || 'OTHER'
      c[k] = (c[k] || 0) + 1
    })
    return c
  }, [m.data])
  const cats = useMemo(() => ['ALL', ...Object.keys(counts)], [counts])
  const activeCat = cats.includes(cat) ? cat : 'ALL'

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim()
    let rows = view.filter(
      (x) =>
        (activeCat === 'ALL' || x.category === activeCat) &&
        (!q || `${x.symbol} ${x.index_symbol || ''} ${x.category || ''}`.toLowerCase().includes(q)),
    )
    if (sortKey && sortDir) {
      const key = sortKey
      const dir = sortDir === 'desc' ? -1 : 1
      rows = rows.slice().sort((a, b) => {
        const va = mktSortVal(a, key)
        const vb = mktSortVal(b, key)
        if (va == null && vb == null) return 0
        if (va == null) return 1
        if (vb == null) return -1
        if (typeof va === 'string' || typeof vb === 'string') return String(va).localeCompare(String(vb)) * dir
        return (va - vb) * dir
      })
    }
    return rows
  }, [view, activeCat, search, sortKey, sortDir])

  if (!m.data) {
    return (
      <>
        <PageHeader
          title="Live Market"
          sub="Official NSE live market data — NIFTY 50 and all NSE indices with advances / declines"
          actions={<Badge variant="teal">NSE Feed</Badge>}
        />
        <div className="flex items-center justify-center gap-2 rounded-[14px] border border-line bg-card p-10 text-xs text-muted shadow-card">
          <RefreshCw className="size-4 animate-spin-slow" /> Loading live market data…
        </div>
      </>
    )
  }

  const d = m.data || {}
  const ms: any[] = Array.isArray(d.market_state) ? d.market_state : []
  const adv = Number(d.advances || 0)
  const dec = Number(d.declines || 0)
  const unch = Number(d.unchanged || 0)
  const totalBreadth = adv + dec + unch || 1
  const marketOpen = isMarketOpenNow()
  const wsAliveNow = wsStatus === 'open' && Date.now() - wsLastMsg < 6000
  const liveSrc =
    d.source === 'NSE' ? 'NSE (nseindia.com)' + (wsAliveNow ? ' + WebSocket stream (1s)' : '') : 'Simulated fallback (NSE unreachable)'
  const totalIndices = (d.indices || []).length

  const heroOrder: IndexRow[] = []
  const used = new Set<string>()
  const byName: Record<string, IndexRow> = {}
  view.forEach((x) => {
    byName[x.symbol] = x
  })
  MKT_HERO_NAMES.forEach((n) => {
    if (byName[n]) {
      heroOrder.push(byName[n])
      used.add(n)
    }
  })
  view.forEach((x) => {
    if (!used.has(x.symbol)) heroOrder.push(x)
  })

  const totalForCount =
    activeCat === 'ALL' ? d.all_count || totalIndices : (d.indices || []).filter((x: IndexRow) => x.category === activeCat).length
  const sortCol = sortKey ? MKT_COLS.find((c) => c.key === sortKey) : null
  const sortTxt = sortCol && sortDir ? ` · sorted by ${sortCol.label} ${sortDir === 'desc' ? '↓ descending' : '↑ ascending'}` : ''

  return (
    <>
      <PageHeader
        title="Live Market"
        sub="Official NSE live market data — NIFTY 50 and all NSE indices with advances / declines"
        actions={
          <>
            <LiveBadge m={m} d={d} />
            <Badge
              variant={wsAliveNow ? 'green' : wsStatus === 'connecting' ? 'amber' : 'gray'}
              className="gap-1.5"
              title={
                wsAliveNow
                  ? `Streaming quotes over WebSocket (${wsCount || 0} indices, updated ${wsTs || ''} IST)`
                  : 'WebSocket stream not connected — REST polling every 2s is used instead'
              }
            >
              {wsAliveNow ? (
                <>
                  <span className="inline-block size-2 rounded-full bg-emerald-500 animate-live-dot" /> WS STREAM · 1s
                </>
              ) : wsStatus === 'connecting' ? (
                <>
                  <Wifi className="size-3" /> WS connecting…
                </>
              ) : (
                <>
                  <WifiOff className="size-3" /> WS offline (REST fallback)
                </>
              )}
            </Badge>
            <Badge variant="indigo" className="gap-1" title="Official NSE quotes streamed over WebSocket every 1s">
              <Zap className="size-3" /> 1s WS STREAM
            </Badge>
            <Button variant="outline" size="sm" onClick={() => void reload()}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          </>
        }
      />

      {/* Mode bar */}
      {m.sim ? (
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-indigo-800 dark:border-indigo-400/25 dark:bg-indigo-400/10 dark:text-indigo-200">
          <span className="flex items-start gap-2">
            <Play className="mt-0.5 size-4 shrink-0" />
            <span>
              <b>Demo tick preview is ON</b> — digits are nudged around real NSE prices every {MKT_POLL_MS / 1000}s so you can see
              live changes. Turn off for pure NSE data.
            </span>
          </span>
          <Button variant="outline" size="sm" onClick={toggleSim}>
            <Square className="size-3" /> Stop Demo Ticks
          </Button>
        </div>
      ) : !marketOpen ? (
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
          <span className="flex items-start gap-2">
            <Bell className="mt-0.5 size-4 shrink-0" />
            <span>
              <b>NSE market is closed</b> (trading hours 09:15 – 15:30 IST, Mon–Fri) — closing prices stay frozen until the next
              session. Live digits flash automatically when the market opens.
            </span>
          </span>
          <Button variant="teal" size="sm" onClick={toggleSim}>
            <Play className="size-3" /> Preview live ticks (demo)
          </Button>
        </div>
      ) : (
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200">
          <span className="flex items-start gap-2">
            <span className="mt-1 inline-block size-2 shrink-0 rounded-full bg-emerald-500 animate-live-dot" />
            <span>
              <b>Market is open — live NSE feed ON</b> · NIFTY 50, BANK NIFTY, FIN NIFTY, INDIA VIX &amp; major indices refresh
              every {MKT_POLL_MS / 1000}s straight from nseindia.com; changed digits flash{' '}
              <span className="font-bold text-green">green</span> / <span className="font-bold text-red">red</span>.
            </span>
          </span>
          <Button variant="outline" size="sm" onClick={toggleSim}>
            <Play className="size-3" /> Preview demo ticks
          </Button>
        </div>
      )}

      {/* Breadth card */}
      <div className="mb-4 rounded-[14px] border border-line border-l-4 border-l-teal bg-card px-[18px] py-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11.5px] font-extrabold uppercase tracking-[.6px] text-muted">NSE Market Breadth</div>
            <div className="mt-1.5 flex flex-wrap items-center gap-4">
              <div>
                <span className="text-[21px] font-extrabold text-green">{adv.toLocaleString('en-IN')}</span>{' '}
                <span className="text-[11.5px] text-muted">Advances</span>
              </div>
              <div>
                <span className="text-[21px] font-extrabold text-red">{dec.toLocaleString('en-IN')}</span>{' '}
                <span className="text-[11.5px] text-muted">Declines</span>
              </div>
              <div>
                <span className="text-[21px] font-extrabold text-ink">{unch.toLocaleString('en-IN')}</span>{' '}
                <span className="text-[11.5px] text-muted">Unchanged</span>
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11.5px] text-muted">NSE Feed Time</div>
            <div className="text-sm font-extrabold text-ink">{d.timestamp || '—'}</div>
            <div className="mt-0.5 text-[11.5px] text-ink2">
              IST Clock: <b className="font-mono">{clock} IST</b>
            </div>
            <div className="text-[11.5px] text-muted">
              Last refresh {m.lastRefresh || clock} · every {MKT_POLL_MS / 1000}s
              {m.lastTick ? ` · last tick ${m.lastTick}` : ''}
            </div>
            <div className="text-[11.5px] text-muted">Source: {liveSrc}</div>
          </div>
        </div>
        <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-line">
          <span className="bg-linear-to-r from-emerald-500 to-emerald-400" style={{ width: `${((adv / totalBreadth) * 100).toFixed(1)}%` }} />
          <span className="bg-slate-300 dark:bg-slate-600" style={{ width: `${((unch / totalBreadth) * 100).toFixed(1)}%` }} />
          <span className="bg-linear-to-r from-red-400 to-red-500" style={{ width: `${((dec / totalBreadth) * 100).toFixed(1)}%` }} />
        </div>
        {ms.filter((x) => x && x.market).length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {ms
              .filter((x) => x && x.market)
              .map((x, i) => {
                const open = String(x.marketStatus || '').toLowerCase() === 'open'
                return (
                  <Badge key={`${x.market}-${i}`} variant={open ? 'green' : 'gray'}>
                    {x.market}: {x.marketStatus || '—'}
                  </Badge>
                )
              })}
          </div>
        )}
        {d.message && (
          <div className="mt-2 flex items-center gap-1.5 text-[11.5px] font-semibold text-amber">
            <AlertTriangle className="size-3.5 shrink-0" /> {d.message}
          </div>
        )}
      </div>

      {/* View tabs */}
      <PillTabs
        className="mb-3.5 gap-2"
        size="lg"
        value={tab}
        onChange={(k) => setTab(k === 'table' ? 'table' : 'cards')}
        items={[
          {
            key: 'cards',
            label: (
              <span className="inline-flex items-center gap-1.5">
                <LayoutGrid className="size-3.5" /> Cards View
                <span className="ml-0.5 text-[10.5px] opacity-80">{totalIndices}</span>
              </span>
            ),
          },
          {
            key: 'table',
            label: (
              <span className="inline-flex items-center gap-1.5">
                <List className="size-3.5" /> Table View
                <span className="ml-0.5 text-[10.5px] opacity-80">{totalIndices}</span>
              </span>
            ),
          },
        ]}
      />

      {tab === 'cards' ? (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
          {heroOrder.map((x) => (
            <HeroCard key={x.symbol} x={x} fl={m.flash[x.symbol]} seq={m.flashSeq} />
          ))}
          {heroOrder.length === 0 && (
            <div className="col-span-full rounded-[14px] border border-line bg-card p-9 text-center text-xs text-muted shadow-card">
              No indices available right now
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="mb-4 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {cats.map((c) => {
                  const active = activeCat === c
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCat(c)}
                      className={cn(
                        'inline-flex cursor-pointer items-center rounded-full border border-line bg-card px-[13px] py-1.5 text-xs font-semibold text-ink2 transition-all hover:border-teal/35 hover:text-teal-d',
                        active && 'brand-gradient border-transparent text-white shadow-[0_3px_10px_rgba(13,148,136,.25)] hover:text-white',
                      )}
                    >
                      {mktCatLabel(c)}
                      <span className="ml-1 text-[10.5px] opacity-80">{c === 'ALL' ? d.all_count || totalIndices : counts[c]}</span>
                    </button>
                  )
                })}
              </div>
              <SearchInput value={search} onChange={setSearch} placeholder="Search index…" className="max-w-[220px]" />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
              <ChevronsUpDown className="size-3.5 shrink-0" />
              <span>
                Click any column heading to sort — 1st click <b className="text-ink2">ascending ↑</b>, 2nd click{' '}
                <b className="text-ink2">descending ↓</b>, 3rd click resets. Sorting stays live while prices tick.
              </span>
            </div>
          </div>

          <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
              <div>
                <b className="text-[12.5px] text-ink">All NSE Indices</b>{' '}
                <span className="text-[11.5px] text-muted">
                  · showing {filtered.length} of {totalForCount} {totalForCount === 1 ? 'index' : 'indices'}
                  {sortTxt}
                </span>
              </div>
              <span className="text-[11.5px] text-muted">
                Auto-refresh every {MKT_POLL_MS / 1000}s · changed digits flash green/red · Source: official NSE feed (nseindia.com)
              </span>
            </div>
            <div className="max-h-[660px] overflow-auto">
              <Table className="min-w-[1180px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH className="sticky top-0 z-[2]">#</TH>
                    {MKT_COLS.map((c) => {
                      const active = sortKey === c.key ? sortDir : ''
                      return (
                        <TH key={c.key} className={cn('sticky top-0 z-[2] p-0', c.num && 'text-right')}>
                          <button
                            type="button"
                            onClick={() => sortBy(c.key)}
                            title={`Sort by ${c.label} — ascending / descending`}
                            className={cn(
                              'flex w-full cursor-pointer items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-left text-[10.5px] font-extrabold uppercase tracking-[.6px] transition-colors hover:bg-teal/5 hover:text-teal-d',
                              c.num && 'justify-end text-right',
                              active && 'bg-teal/5 text-teal-d',
                            )}
                          >
                            {c.label}
                            <SortIcon state={active} />
                          </button>
                        </TH>
                      )
                    })}
                  </TR>
                </THead>
                <TBody>
                  {filtered.length === 0 ? (
                    <TR className="hover:bg-transparent">
                      <TD colSpan={14}>
                        <div className="py-8 text-center">
                          <div className="text-[13.5px] font-bold text-ink2">No indices match this filter</div>
                        </div>
                      </TD>
                    </TR>
                  ) : (
                    filtered.map((x, i) => {
                      const up = Number(x.change_pct) >= 0
                      const cls = up ? 'text-green' : 'text-red'
                      const fl = m.flash[x.symbol]
                      const fcl = flashCls(fl)
                      const p30 =
                        x.per_change_30d != null ? (
                          <span className={Number(x.per_change_30d) >= 0 ? 'text-green' : 'text-red'}>
                            {Number(x.per_change_30d) >= 0 ? '+' : ''}
                            {Number(x.per_change_30d).toFixed(2)}%
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )
                      const p1y =
                        x.per_change_365d != null ? (
                          <span className={Number(x.per_change_365d) >= 0 ? 'text-green' : 'text-red'}>
                            {Number(x.per_change_365d) >= 0 ? '+' : ''}
                            {Number(x.per_change_365d).toFixed(2)}%
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )
                      const advDec =
                        x.advances != null && x.declines != null ? (
                          <>
                            <span className="text-green">{x.advances}</span> / <span className="text-red">{x.declines}</span>
                          </>
                        ) : (
                          <span className="text-muted">—</span>
                        )
                      return (
                        <TR key={x.symbol}>
                          <TD className="text-muted">{i + 1}</TD>
                          <TD>
                            <b className="text-ink">{x.symbol}</b>
                            {x.index_symbol && x.index_symbol !== x.symbol && (
                              <div className="text-[11.5px] text-muted">{x.index_symbol}</div>
                            )}
                          </TD>
                          <TD>
                            <span className="inline-flex items-center rounded-full border border-line bg-soft px-2 py-[2px] text-[10px] font-bold text-ink2">
                              {mktCatLabel(x.category || '')}
                            </span>
                          </TD>
                          <TD className="whitespace-nowrap text-right tabular-nums">
                            <b key={`p-${x.symbol}-${m.flashSeq}`} className={cn('rounded px-1', fcl, 'text-ink')}>
                              {mktNum(x.price)}
                            </b>
                            {fl && <TickerArrow dir={fl} />}
                          </TD>
                          <TD className={cn('whitespace-nowrap text-right tabular-nums', cls)}>
                            <span key={`c-${x.symbol}-${m.flashSeq}`} className={cn('rounded px-1', fcl)}>
                              {x.change != null ? (Number(x.change) >= 0 ? '+' : '') + fmtNum(x.change, 2) : '—'}
                            </span>
                          </TD>
                          <TD className={cn('whitespace-nowrap text-right tabular-nums', cls)}>
                            <span key={`pc-${x.symbol}-${m.flashSeq}`} className={cn('rounded px-1', fcl)}>
                              {x.change_pct != null ? (Number(x.change_pct) >= 0 ? '+' : '') + Number(x.change_pct).toFixed(2) + '%' : '—'}
                            </span>
                          </TD>
                          <TD className="whitespace-nowrap text-right tabular-nums">{mktNum(x.open)}</TD>
                          <TD className="whitespace-nowrap text-right tabular-nums">{mktNum(x.high)}</TD>
                          <TD className="whitespace-nowrap text-right tabular-nums">{mktNum(x.low)}</TD>
                          <TD className="whitespace-nowrap text-right tabular-nums">{mktNum(x.prev_close)}</TD>
                          <TD className="whitespace-nowrap text-right tabular-nums">{p30}</TD>
                          <TD className="whitespace-nowrap text-right tabular-nums">{p1y}</TD>
                          <TD className="whitespace-nowrap text-right tabular-nums">{x.pe ? fmtNum(x.pe, 2) : '—'}</TD>
                          <TD className="whitespace-nowrap text-right tabular-nums">{advDec}</TD>
                        </TR>
                      )
                    })
                  )}
                </TBody>
              </Table>
            </div>
          </div>
        </>
      )}
    </>
  )
}
