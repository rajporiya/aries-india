import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Camera,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Inbox,
  Loader2,
  LogOut,
  RotateCcw,
  ScrollText,
} from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { confirmDialog, toast } from '@/stores/ui'
import {
  cn,
  csvEscape,
  downloadTextFile,
  fmtMoney,
  fmtNum,
  istTodayStr,
  pnlCls,
  type Role,
} from '@/lib/utils'
import { exportPng, exportReportFile } from '@/lib/export'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { PillTabs } from '@/components/ui/tabs'

const TH_SEGS = ['NSE_Option', 'BSE_Option', 'MCX_Option', 'MCX_Future', 'NSE_Future', 'BSE_Future', 'Cash'] as const

const TH_INDEX_PRIORITY = [
  'NIFTY',
  'BANKNIFTY',
  'SENSEX',
  'BANKEX',
  'FINNIFTY',
  'MIDCPNIFTY',
  'RELIANCE',
  'HDFCBANK',
  'TCS',
  'INFY',
  'CRUDEOIL',
  'GOLD',
  'SILVER',
]

interface ThCol {
  key: string
  label: string
  numeric?: boolean
  roles?: Role[]
}

const TH_COLS: ThCol[] = [
  { key: 'symbol', label: 'Symbol' },
  { key: 'etime', label: 'Entry Time' },
  { key: 'xtime', label: 'Exit Time' },
  { key: 'tag', label: 'Strategy Tag' },
  { key: 'qty', label: 'Quantity', numeric: true },
  { key: 'eprice', label: 'Entry Price', numeric: true },
  { key: 'xprice', label: 'Exit Price', numeric: true },
  { key: 'live', label: 'Live Price', numeric: true },
  { key: 'pnl', label: 'PnL', numeric: true },
  { key: 'type', label: 'Trade Type' },
  { key: 'trade', label: 'Trade' },
  { key: 'target', label: 'Target', numeric: true },
  { key: 'sl', label: 'Stoploss', numeric: true },
]

/** Plain number, max 2 decimals, trailing zeros removed, no thousands separators (e.g. 349.25, -1761.5, 0). */
function fmtPlain(n: unknown, maxDecimals = 2): string {
  const v = Number(n)
  if (!Number.isFinite(v)) return '0'
  return String(Number(v.toFixed(maxDecimals)))
}

/** Format date-time as 2026.12.24 14:44:08 (dots in date, full seconds). */
function fmtDotDT(s: unknown): string {
  if (!s) return '-'
  return String(s).replace('T', ' ').replace(/-/g, '.').slice(0, 19)
}

function isTradeOpen(r: any): boolean {
  return !r.ExitTime || r.ExitPrice === null || r.ExitPrice === undefined || r.ExitPrice === ''
}

function tradeStatusLabel(r: any): 'Open' | 'Close' {
  return isTradeOpen(r) ? 'Open' : 'Close'
}

/** Target shown as an absolute price level (entry ± target points), matching the trade book screenshot. */
function targetPriceOf(r: any): number {
  if (isTradeOpen(r)) return 0
  const entry = Number(r.EPrice || 0)
  const raw = Number(r.Target || 0)
  if (!(entry > 0) || !(raw > 0)) return 0
  // Legacy/simulated rows already store an absolute level; bot/engine rows store point offsets.
  if (raw > entry * 0.5) return Number(raw.toFixed(2))
  const isBuy = String(r.TradeType || '').toUpperCase() === 'BUY'
  return Number(Math.max(0, isBuy ? entry + raw : entry - raw).toFixed(2))
}

/** Stoploss shown as an absolute price level (entry ± stoploss points). */
function slPriceOf(r: any): number {
  if (isTradeOpen(r)) return 0
  const entry = Number(r.EPrice || 0)
  const raw = Number(r.SL ?? r.StopLoss ?? r.Stoploss ?? 0)
  if (!(entry > 0) || !(raw > 0)) return 0
  if (raw > entry * 0.5) return Number(raw.toFixed(2))
  const isBuy = String(r.TradeType || '').toUpperCase() === 'BUY'
  return Number(Math.max(0, isBuy ? entry - raw : entry + raw).toFixed(2))
}

/** Live option/contract price from the backend; "-" only when no price is available. */
function livePriceOf(r: any): string {
  const live = Number(r.LivePrice || 0)
  return live > 0 ? fmtPlain(live) : '-'
}

interface TradeCellOpts {
  /** User-only: open trades get an Exit button that closes at the live market price. */
  canExitOpen?: boolean
  exitingKey?: string | null
  onExit?: (r: any) => void
}

/** Render one trade-book cell using the exact column headings from the reference trade history. */
function renderTradeCell(r: any, key: string, rowNo: number, opts?: TradeCellOpts) {
  switch (key) {
    case 'sno':
      return <TD className="text-[14px] font-semibold text-ink tabular-nums">{rowNo}</TD>
    case 'symbol':
      return (
        <TD>
          <b className="whitespace-nowrap text-[14.5px] font-extrabold text-ink">{r.Contract || r.Symbol || '—'}</b>
        </TD>
      )
    case 'user':
      return (
        <TD>
          <b className="text-[14px] text-ink">@{r.Username}</b>
        </TD>
      )
    case 'etime':
      return <TD className="whitespace-nowrap text-[13.5px] font-semibold text-ink2 tabular-nums">{fmtDotDT(r.ETime)}</TD>
    case 'xtime':
      return <TD className="whitespace-nowrap text-[13.5px] font-semibold text-ink2 tabular-nums">{fmtDotDT(r.ExitTime)}</TD>
    case 'tag':
      return (
        <TD>
          <b className="whitespace-nowrap text-[14px] text-ink">{r.StrategyTag || '—'}</b>
        </TD>
      )
    case 'qty':
      return <TD className="text-right text-[14px] font-bold text-ink tabular-nums">{fmtPlain(r.Quantity ?? r.Lots ?? 0)}</TD>
    case 'eprice':
      return <TD className="text-right text-[14px] font-semibold text-ink2 tabular-nums">{fmtPlain(r.EPrice)}</TD>
    case 'xprice': {
      const open = isTradeOpen(r)
      const canExit = open && !!opts?.canExitOpen
      if (canExit) {
        const rowKey = String(r.id ?? r.PositionId ?? '')
        const busy = opts?.exitingKey != null && opts.exitingKey === rowKey
        return (
          <TD className="text-right">
            <Button
              variant="dangerSoft"
              size="xs"
              disabled={busy}
              title="Exit this trade at the current live market price"
              onClick={() => opts?.onExit?.(r)}
            >
              {busy ? <Loader2 className="size-3 animate-spin" /> : <LogOut className="size-3" />}
              {busy ? 'Exiting…' : 'Exit'}
            </Button>
          </TD>
        )
      }
      return (
        <TD className="text-right text-[14px] font-semibold text-ink2 tabular-nums">
          {open ? '-' : fmtPlain(r.ExitPrice)}
        </TD>
      )
    }
    case 'live':
      return <TD className="text-right text-[14px] font-semibold text-ink2 tabular-nums">{livePriceOf(r)}</TD>
    case 'pnl':
      return (
        <TD className={cn('text-right text-[14px] font-bold tabular-nums', pnlCls(r.PnL))}>
          {fmtPlain(r.PnL)}
        </TD>
      )
    case 'type':
      return (
        <TD>
          <b className={cn('text-[14px]', String(r.TradeType || '').toUpperCase() === 'BUY' ? 'text-green' : 'text-red')}>
            {r.TradeType || '—'}
          </b>
        </TD>
      )
    case 'trade':
      return (
        <TD>
          <b className="text-[14px] text-ink">{tradeStatusLabel(r)}</b>
        </TD>
      )
    case 'target':
      return <TD className="text-right text-[14px] font-bold text-ink tabular-nums">{fmtPlain(targetPriceOf(r))}</TD>
    case 'sl':
      return <TD className="text-right text-[14px] font-bold text-ink tabular-nums">{fmtPlain(slPriceOf(r))}</TD>
    default:
      return <TD>—</TD>
  }
}

/** Raw cell value used for CSV / screenshot exports. */
function tradeCell(r: any, key: string, index = 0): string | number {
  switch (key) {
    case 'sno':
      return index
    case 'symbol':
      return String(r.Contract || r.Symbol || '')
    case 'user':
      return String(r.Username || '')
    case 'etime':
      return fmtDotDT(r.ETime)
    case 'xtime':
      return fmtDotDT(r.ExitTime)
    case 'tag':
      return String(r.StrategyTag || '')
    case 'qty':
      return Number(r.Quantity ?? r.Lots ?? 0)
    case 'eprice':
      return Number(r.EPrice || 0)
    case 'xprice':
      return isTradeOpen(r) ? Number(r.LivePrice || r.ExitPrice || 0) : Number(r.ExitPrice || 0)
    case 'live':
      return livePriceOf(r)
    case 'pnl':
      return Number(r.PnL || 0)
    case 'type':
      return String(r.TradeType || '')
    case 'trade':
      return tradeStatusLabel(r)
    case 'target':
      return targetPriceOf(r)
    case 'sl':
      return slPriceOf(r)
    default:
      return ''
  }
}

const PAGE_SIZES = [50, 100, 250, 500]
const DEFAULT_FROM = '2026-12-01'

interface ThFilters {
  segment: string
  tag: string
  lot: string
  source: string
  index: string
  mode: string
}

interface AppliedParams {
  from: string
  to: string
  user: string
}

interface ClientLotSetting {
  username: string
  name?: string
  lot: number
}

interface ThFacets {
  tags: string[]
  lots: (string | number)[]
  sources: string[]
  indexes: string[]
  segments: string[]
}

const EMPTY_FACETS: ThFacets = { tags: [], lots: [], sources: [], indexes: [], segments: [] }

function lotsCountOf(r: any): number {
  if (r && r.LotsCount != null) return Number(r.LotsCount) || 0
  const ls = Number((r && r.LotSize) || 1) || 1
  const q = Number((r && r.Lots) || 0)
  return ls > 0 ? q / ls : q
}

function keyVal(r: any, key: string): string | number {
  switch (key) {
    case 'symbol':
      return String(r.Contract || r.Symbol || '')
    case 'user':
      return String(r.Username || '').toLowerCase()
    case 'etime':
      return String(r.ETime || '')
    case 'xtime':
      return String(r.ExitTime || '')
    case 'tag':
      return String(r.StrategyTag || '')
    case 'qty':
      return Number(r.Quantity ?? r.Lots ?? 0)
    case 'eprice':
      return Number(r.EPrice || 0)
    case 'xprice':
      return Number(r.ExitPrice || 0)
    case 'live':
      return Number(r.LivePrice || 0)
    case 'pnl':
      return Number(r.PnL || 0)
    case 'type':
      return String(r.TradeType || '')
    case 'trade':
      return tradeStatusLabel(r)
    case 'target':
      return targetPriceOf(r)
    case 'sl':
      return slPriceOf(r)
    default:
      return ''
  }
}

function filterRows(raw: any[], f: ThFilters, sortKey: string | null, sortDir: string): any[] {
  let rows = (raw || []).slice()
  if (f.segment && f.segment !== 'ALL') rows = rows.filter((r) => r.Segment === f.segment)
  if (f.tag !== 'All') rows = rows.filter((r) => r.StrategyTag === f.tag)
  if (f.lot !== 'All') rows = rows.filter((r) => Math.abs(lotsCountOf(r) - Number(f.lot)) < 1e-6)
  if (f.source !== 'All') rows = rows.filter((r) => r.DataSource === f.source)
  if (f.index !== 'All') rows = rows.filter((r) => r.IndexName === f.index)
  if (f.mode !== 'All') rows = rows.filter((r) => r.TradeMode === f.mode)
  if (sortKey && sortDir) {
    const dir = sortDir === 'desc' ? -1 : 1
    rows = rows.slice().sort((a, b) => {
      const va = keyVal(a, sortKey)
      const vb = keyVal(b, sortKey)
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir
      return String(va).localeCompare(String(vb)) * dir
    })
  }
  return rows
}

interface TradeViewQuery {
  segment: string
  tag: string
  lot: string
  source: string
  index: string
  mode: string
  sortKey: string | null
  sortDir: string
  page: number
  pageSize: number
}

function buildTradeQuery(
  params: AppliedParams,
  view: TradeViewQuery,
  commodityOnly: boolean,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    MainStrategy: 'All',
    Username: 'AllUser',
    From_date: String(params.from || '').replace(/-/g, '.'),
    To_date: String(params.to || '').replace(/-/g, '.'),
    CommodityOnly: commodityOnly ? 1 : 0,
    ExcludeCommodity: commodityOnly ? 0 : 1,
    page: view.page,
    page_size: view.pageSize,
  }
  if (view.segment && view.segment !== 'ALL') body.Segment = view.segment
  if (view.tag && view.tag !== 'All') body.StrategyTag = view.tag
  if (view.lot && view.lot !== 'All') body.Lot = view.lot
  if (view.source && view.source !== 'All') body.DataSource = view.source
  if (view.index && view.index !== 'All') body.Index = view.index
  if (view.mode && view.mode !== 'All') body.TradeMode = view.mode
  if (view.sortKey && view.sortDir) {
    body.sort = view.sortKey
    body.dir = view.sortDir
  }
  return { ...body, ...extra }
}

function pageWindow(page: number, pages: number): number[] {
  let lo = Math.max(1, page - 2)
  let hi = Math.min(pages, page + 2)
  if (lo > 1) hi = Math.min(pages, hi + (3 - (page - lo)))
  if (hi < pages) lo = Math.max(1, lo - (3 - (hi - page)))
  const nums: number[] = []
  for (let p = Math.max(1, lo); p <= Math.min(pages, hi); p++) nums.push(p)
  return nums
}

function modalIsOpen(): boolean {
  return !!document.querySelector('[data-slot="dialog-content"]')
}

export function TradeHistoryPage({ commodityOnly = false }: { commodityOnly?: boolean } = {}) {
  const role = ((useAuthStore((s) => s.user)?.role || 'user') as Role)
  const pageSegs = commodityOnly ? (['MCX_Option', 'MCX_Future'] as const) : TH_SEGS
  const pageTitle = commodityOnly ? 'Commodity Trade History' : 'Trade History'
  const pageSub = commodityOnly
    ? 'MCX India commodity trade book — real MCX futures / options, lots, live price, P&L overview and filters'
    : 'Advanced trade book — real option / future / cash contracts, lots, live price, P&L overview, sortable columns and filters'

  const [raw, setRaw] = useState<any[]>([])
  const [facets, setFacets] = useState<ThFacets>(EMPTY_FACETS)
  const [lotSettings, setLotSettings] = useState<ClientLotSetting[]>([])
  const [pooledLot, setPooledLot] = useState<number | null>(null)
  const [viewerLot, setViewerLot] = useState(1)
  const [stats, setStats] = useState({
    total: 0, pnl: 0, livePnl: 0, wins: 0, losses: 0, best: 0, worst: 0, lotsSum: 0, liveN: 0, mockN: 0,
  })
  const [segCounts, setSegCounts] = useState<Record<string, number>>({ ALL: 0 })
  const [serverTotalPages, setServerTotalPages] = useState(1)
  const [loaded, setLoaded] = useState(false)

  const [segment, setSegment] = useState('ALL')
  const [tag, setTag] = useState('All')
  const [lot, setLot] = useState('All')
  const [source, setSource] = useState('All')
  const [index, setIndex] = useState('All')
  const [mode, setMode] = useState('All')

  const today = useMemo(() => istTodayStr(), [])
  const [fromInput, setFromInput] = useState(DEFAULT_FROM)
  const [toInput, setToInput] = useState(today)
  const [applied, setApplied] = useState<AppliedParams>({ from: DEFAULT_FROM, to: today, user: 'AllUser' })

  const [sortKey, setSortKey] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<'' | 'asc' | 'desc'>('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(100)
  const [hideOverview, setHideOverview] = useState(false)
  const [liveStamp, setLiveStamp] = useState('')
  const [exitingKey, setExitingKey] = useState<string | null>(null)

  const busyRef = useRef(false)
  const rawRef = useRef<any[]>([])
  const totalRef = useRef(0)
  const appliedRef = useRef(applied)
  appliedRef.current = applied
  const viewRef = useRef<TradeViewQuery>({
    segment: 'ALL', tag: 'All', lot: 'All', source: 'All', index: 'All', mode: 'All',
    sortKey: null, sortDir: '', page: 1, pageSize: 100,
  })
  viewRef.current = { segment, tag, lot, source, index, mode, sortKey, sortDir, page, pageSize }
  const tableRef = useRef<HTMLDivElement | null>(null)

  const loadData = useCallback(
    async (params: AppliedParams, opts: { silent?: boolean } = {}): Promise<{ ok: boolean; rows: any[] }> => {
      if (busyRef.current) return { ok: false, rows: [] }
      busyRef.current = true
      try {
        const view = viewRef.current
        const body = buildTradeQuery(params, view, commodityOnly)
        const d = await api<any>('/Tradehistory', 'POST', body)
        if (!d || !d.Status) {
          if (!opts.silent) toast((d && d.message) || 'Failed to load trade history', 'error')
          return { ok: false, rows: [] }
        }
        const rows = Array.isArray(d.data) ? d.data : []
        rawRef.current = rows
        totalRef.current = Number(d.total ?? rows.length) || 0
        setRaw(rows)
        setFacets((prev) => d.facets || prev)
        setStats((prev) => ({ ...prev, ...(d.summary || {}) }))
        setSegCounts(d.segment_counts || { ALL: Number(d.total ?? rows.length) || 0 })
        setServerTotalPages(Math.max(1, Number(d.total_pages || 1)))
        const responsePage = Number(d.page || view.page)
        if (responsePage !== view.page) setPage(responsePage)
        setLotSettings(Array.isArray(d.client_lots) ? d.client_lots : [])
        setPooledLot(d.client_lot === null || d.client_lot === undefined ? null : Number(d.client_lot))
        setViewerLot(Math.max(1, Math.round(Number(d.viewer_lot || 1))))
        setLiveStamp(new Date().toLocaleTimeString('en-IN', { hour12: false }))
        return { ok: true, rows }
      } finally {
        busyRef.current = false
        if (!opts.silent) setLoaded(true)
      }
    },
    [commodityOnly],
  )

  const loadDataRef = useRef(loadData)
  loadDataRef.current = loadData

  // Reload server-side page whenever filters, sorting, page, size or date change.
  const queryKey = [
    applied.from, applied.to, commodityOnly, segment, tag, lot, source, index, mode,
    sortKey || '', sortDir, page, pageSize,
  ].join('|')
  useEffect(() => {
    loadDataRef.current(appliedRef.current, { silent: false })
  }, [queryKey])

  // 15s silent refresh of the current page only.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!localStorage.getItem('ap_token')) return
      if (modalIsOpen()) return
      if (totalRef.current > 2500) return
      loadDataRef.current(appliedRef.current, { silent: true })
    }, 15000)
    return () => window.clearInterval(timer)
  }, [])

  // Facet defaults: clear a selection that no longer exists in the fresh facet list.
  useEffect(() => {
    const f = facets || EMPTY_FACETS
    setTag((cur) => (cur !== 'All' && !(f.tags || []).includes(cur) ? 'All' : cur))
    setLot((cur) => (cur !== 'All' && !(f.lots || []).map(String).includes(String(cur)) ? 'All' : cur))
    setSource((cur) => (cur !== 'All' && !(f.sources || []).includes(cur) ? 'All' : cur))
    setIndex((cur) => (cur !== 'All' && !(f.indexes || []).includes(cur) ? 'All' : cur))
    setSegment((cur) => (cur !== 'ALL' && !(pageSegs as readonly string[]).includes(cur) ? 'ALL' : cur))
  }, [facets])

  const indexOptions = useMemo(() => {
    const fac = facets.indexes || []
    const ordered = TH_INDEX_PRIORITY.filter((x) => fac.includes(x))
    fac.forEach((x) => {
      if (!ordered.includes(x)) ordered.push(x)
    })
    return ordered
  }, [facets])

  const totalPages = Math.max(1, serverTotalPages)
  const safePage = Math.max(1, Math.min(totalPages, page))
  const pageRows = raw

  const visibleCols = useMemo(() => TH_COLS.filter((c) => !c.roles || c.roles.includes(role)), [role])

  const lotBadges = useMemo(() => {
    if (role === 'user') {
      return [{ key: 'self', label: `Lot: ${lotSettings[0]?.lot ?? viewerLot}`, sub: 'Your setting' }]
    }
    if (!lotSettings.length) {
      return [{ key: 'viewer', label: `Lot: ${viewerLot}`, sub: 'Admin setting' }]
    }
    if (pooledLot !== null) {
      return [{ key: 'all', label: `Lot: ${pooledLot}`, sub: 'All clients' }]
    }
    return [
      { key: 'mixed', label: 'Lot: Mixed', sub: 'Per client' },
      ...lotSettings.map((x) => ({ key: x.username, label: `${x.username}: Lot ${x.lot}`, sub: '' })),
    ]
  }, [role, lotSettings, pooledLot, viewerLot])

  const filterInfo = useMemo(() => {
    const bits = [`${stats.total} trade${stats.total === 1 ? '' : 's'}`]
    if (segment !== 'ALL') bits.push(segment)
    if (tag !== 'All') bits.push('Tag: ' + tag)
    if (lot !== 'All') bits.push('Lot: ' + lot)
    if (source !== 'All') bits.push('Source: ' + source)
    if (index !== 'All') bits.push('Index: ' + index)
    if (mode !== 'All') bits.push('Mode: ' + mode)
    return bits.join(' · ')
  }, [stats.total, segment, tag, lot, source, index, mode])

  const activeBits = useMemo(() => {
    const bits: string[] = []
    if (segment !== 'ALL') bits.push(segment)
    if (tag !== 'All') bits.push('Tag: ' + tag)
    if (lot !== 'All') bits.push('Lot: ' + lot)
    if (source !== 'All') bits.push('Source: ' + source)
    if (index !== 'All') bits.push('Index: ' + index)
    if (mode !== 'All') bits.push('Mode: ' + mode)
    return bits
  }, [segment, tag, lot, source, index, mode])

  function handleGenerate() {
    const next: AppliedParams = {
      from: fromInput || applied.from,
      to: toInput || applied.to,
      user: 'AllUser',
    }
    setFromInput(next.from)
    setToInput(next.to)
    setApplied(next)
    setPage(1)
    toast('Trade history filters applied', 'success')
  }

  function handleReset() {
    const def: AppliedParams = { from: DEFAULT_FROM, to: today, user: 'AllUser' }
    setSegment('ALL')
    setTag('All')
    setLot('All')
    setSource('All')
    setIndex('All')
    setMode('All')
    setFromInput(DEFAULT_FROM)
    setToInput(today)
    setSortKey(null)
    setSortDir('')
    setPage(1)
    setApplied(def)
  }

  function handleExitTrade(r: any) {
    if (role !== 'user') return
    const pid = r?.PositionId
    if (pid === null || pid === undefined || pid === '') {
      toast('Open position not found for this trade', 'error')
      return
    }
    const rowKey = String(r.id ?? pid)
    const label = r.Contract || r.Symbol || 'this position'
    confirmDialog(
      'Exit trade at live market price?',
      `Exit ${label} (${r.TradeType || ''} qty ${fmtPlain(r.Quantity ?? 0)}) at the current live market price?`,
      async () => {
        setExitingKey(rowKey)
        try {
          const d = await api<any>('/positions/close', 'POST', { id: pid })
          if (d && d.Status) {
            toast(d.message || 'Trade exited at live market price', 'success')
            let res = await loadDataRef.current(appliedRef.current, { silent: true })
            if (!res.ok) {
              await new Promise((resolve) => setTimeout(resolve, 350))
              res = await loadDataRef.current(appliedRef.current, { silent: true })
            }
          } else {
            toast((d && d.message) || 'Failed to exit trade', 'error')
          }
        } finally {
          setExitingKey(null)
        }
      },
      'Exit Trade',
    )
  }

  function handleSort(key: string) {
    if (sortKey !== key) {
      setSortKey(key)
      setSortDir('asc')
    } else if (sortDir === 'asc') {
      setSortDir('desc')
    } else {
      setSortKey(null)
      setSortDir('')
    }
    setPage(1)
  }

  function goToPage(p: number) {
    setPage(Math.max(1, Math.min(totalPages, p)))
    tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function currentFiltersBody() {
    const body: Record<string, unknown> = {
      type: 'trades',
      family: 'All',
      from: applied.from,
      to: applied.to,
    }
    if (commodityOnly) body.commodity_only = 1
    else body.exclude_commodity = 1
    if (segment !== 'ALL') body.segment = segment
    if (tag !== 'All') body.strategy_tag = tag
    if (lot !== 'All') body.lot = lot
    if (source !== 'All') body.data_source = source
    if (index !== 'All') body.index = index
    if (mode !== 'All') body.trade_mode = mode
    return body
  }

  async function fetchViewRows(pageOverride: number, pageSizeOverride: number): Promise<Record<string, any>[]> {
    const d = await api<any>(
      '/Tradehistory',
      'POST',
      buildTradeQuery(applied, {
        segment, tag, lot, source, index, mode, sortKey, sortDir,
        page: pageOverride, pageSize: pageSizeOverride,
      }, commodityOnly),
    )
    if (!d || !d.Status) {
      toast((d && d.message) || 'Failed to load trade history', 'error')
      return []
    }
    return (Array.isArray(d.data) ? d.data : []) as Record<string, any>[]
  }

  async function handleExportCsv() {
    if (!stats.total) {
      toast('No trades match the current filters', 'warn')
      return
    }
    const rows = await fetchViewRows(1, Math.max(1, Math.min(50000, stats.total)))
    if (!rows.length) {
      toast('No trades match the current filters', 'warn')
      return
    }
    const cols = ['S.No', ...visibleCols.map((c) => c.label)]
    const csv = [
      cols.map(csvEscape).join(','),
      ...rows.map((r: Record<string, any>, i: number) => ['sno', ...visibleCols.map((c) => c.key)].map((k, idx) => (k === 'sno' ? i + 1 : tradeCell(r, k, i + 1))).map(csvEscape).join(',')),
    ].join('\n')
    const segLabel = segment === 'ALL' ? 'All' : segment
    downloadTextFile(`${commodityOnly ? 'CommodityTradeHistory' : 'TradeHistory'}_${segLabel}_${applied.to}.csv`, csv, 'text/csv;charset=utf-8')
    toast(`CSV exported (${rows.length} rows)`, 'success')
  }

  async function handleExportFile(fmt: 'pdf' | 'xlsx') {
    if (!stats.total) {
      toast('No trades match the current filters', 'warn')
      return
    }
    const segLabel = segment === 'ALL' ? 'All' : segment
    const body = { ...currentFiltersBody(), format: fmt }
    await exportReportFile(body, `${commodityOnly ? 'CommodityTradeHistory' : 'TradeHistory'}_${segLabel}_${applied.to}.${fmt}`)
  }

  async function handleScreenshot() {
    if (!stats.total) {
      toast('No trades match the current filters', 'warn')
      return
    }
    const title = (commodityOnly ? 'Commodity Trade History — ' : 'Trade History — ') + (segment === 'ALL' ? (commodityOnly ? 'All MCX' : 'All Segments') : segment)
    const bits = [
      `${applied.from} → ${applied.to}`,
      `${stats.total} trades`,
      `Realised Rs ${fmtNum(stats.pnl)}`,
      `Live MTM Rs ${fmtNum(stats.livePnl)}`,
      `Win ${stats.total ? Math.round((stats.wins / stats.total) * 100) : 0}%`,
    ]
    if (tag !== 'All') bits.push('Tag ' + tag)
    if (lot !== 'All') bits.push('Lot ' + lot)
    if (source !== 'All') bits.push('Source ' + source)
    if (index !== 'All') bits.push('Index ' + index)
    if (mode !== 'All') bits.push('Mode ' + mode)
    const cols = ['S.No', ...visibleCols.map((c) => c.label)]
    const lines = ['## P/L Overview', bits.join('   |   '), '', cols.join(' | '), '-'.repeat(126)]
    const limit = Math.min(320, stats.total)
    const rows = await fetchViewRows(1, limit)
    rows.slice(0, limit).forEach((r: Record<string, any>, i: number) => {
      const row: unknown[] = [
        i + 1,
        ...visibleCols.map((c) => {
          const v = tradeCell(r, c.key, i + 1)
          return typeof v === 'number' ? fmtPlain(v) : v
        }),
      ]
      lines.push(row.join(' | '))
    })
    if (stats.total > limit) lines.push(`... ${stats.total - limit} more rows — use PDF/Excel export for the complete list`)
    const segLabel = segment === 'ALL' ? 'All' : segment
    exportPng(title, bits.slice(0, 4).join(' · '), lines, `${commodityOnly ? 'CommodityTradeHistory' : 'TradeHistory'}_${segLabel}_${applied.to}.png`)
  }

  const headerActions = (
    <>
      <Button variant="outline" size="sm" onClick={() => setHideOverview((v) => !v)}>
        {hideOverview ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
        {hideOverview ? 'Show P/L Overview' : 'Hide P/L Overview'}
      </Button>
      <Button variant="outline" size="sm" onClick={handleScreenshot}>
        <Camera className="size-3.5" /> Take Screenshot
      </Button>
      <Button variant="outline" size="sm" onClick={handleExportCsv}>
        <Download className="size-3.5" /> CSV
      </Button>
      <Button variant="outline" size="sm" onClick={() => handleExportFile('pdf')}>
        <FileText className="size-3.5" /> PDF
      </Button>
      <Button variant="outline" size="sm" onClick={() => handleExportFile('xlsx')}>
        <FileSpreadsheet className="size-3.5" /> Excel
      </Button>
    </>
  )

  if (!loaded) {
    return (
      <>
        <PageHeader
          title={pageTitle}
          crumb={pageTitle}
          sub={pageSub}
        />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          Loading {commodityOnly ? 'commodity trade history' : 'trade history'}…
        </div>
      </>
    )
  }

  const segItems = [
    { key: 'ALL', label: commodityOnly ? 'All MCX' : 'All Segments', count: segCounts.ALL || 0 },
    ...pageSegs.map((sg) => ({ key: sg, label: sg, count: segCounts[sg] || 0 })),
  ]

  const tagOptions: [string, string][] = [
    ['All', 'All Strategy Tags'],
    ...(facets.tags || []).map((x) => [x, x] as [string, string]),
  ]
  const lotOptions: [string, string][] = [
    ['All', 'All Lots'],
    ...(facets.lots || []).map((x) => [String(x), String(x)] as [string, string]),
  ]
  const sourceOptions: [string, string][] = [
    ['All', 'All Data Sources'],
    ...(facets.sources || []).map((x) => [x, x] as [string, string]),
  ]
  const indexSelectOptions: [string, string][] = [
    ['All', 'All Indices'],
    ...indexOptions.map((x) => [x, x] as [string, string]),
  ]
  const modeOptions: [string, string][] = [
    ['All', 'All Modes'],
    ['Live', 'Live'],
    ['Mock', 'Mock'],
  ]
  const sortedCol = sortKey && sortDir ? TH_COLS.find((c) => c.key === sortKey) : null
  const pagerNums = pageWindow(safePage, totalPages)
  const cellOpts: TradeCellOpts = {
    canExitOpen: role === 'user',
    exitingKey,
    onExit: handleExitTrade,
  }

  return (
    <>
      <PageHeader
        title={pageTitle}
        crumb={pageTitle}
        sub={pageSub}
        actions={headerActions}
      />

      {/* Same Lot setting label as the client panel, also showing what admin set per client. */}
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-[12px] border border-line bg-card px-3.5 py-2.5 shadow-card">
        <span className="text-[10.5px] font-extrabold uppercase tracking-[.6px] text-muted">Client Lot Setting</span>
        {lotBadges.map((b) => (
          <span
            key={b.key}
            className="inline-flex items-center gap-1.5 rounded-full border border-blue/25 bg-blue/10 px-3 py-1.5 text-[11.5px] font-extrabold text-blue"
          >
            {b.label}
            {b.sub && <span className="text-[10.5px] font-semibold opacity-75">· {b.sub}</span>}
          </span>
        ))}
        <span className="ml-auto text-[11px] text-muted">
          Applied to new engine trades · historical rows keep their executed quantity
        </span>
      </div>

      <div className="mb-3 rounded-[14px] border border-line bg-card px-3.5 py-3 shadow-card">
        <div className="grid grid-cols-2 items-end gap-2.5 md:grid-cols-4 xl:grid-cols-7">
          <Field label="Strategy Tag">
            <NativeSelect
              value={tag}
              onChange={(e) => {
                setTag(e.target.value)
                setPage(1)
              }}
            >
              {tagOptions.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Lot">
            <NativeSelect
              value={lot}
              onChange={(e) => {
                setLot(e.target.value)
                setPage(1)
              }}
            >
              {lotOptions.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Data Source">
            <NativeSelect
              value={source}
              onChange={(e) => {
                setSource(e.target.value)
                setPage(1)
              }}
            >
              {sourceOptions.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Index">
            <NativeSelect
              value={index}
              onChange={(e) => {
                setIndex(e.target.value)
                setPage(1)
              }}
            >
              {indexSelectOptions.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Trade Mode">
            <NativeSelect
              value={mode}
              onChange={(e) => {
                setMode(e.target.value)
                setPage(1)
              }}
            >
              {modeOptions.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="From Date">
            <Input type="date" value={fromInput} onChange={(e) => setFromInput(e.target.value)} />
          </Field>
          <Field label="To Date">
            <Input type="date" value={toInput} onChange={(e) => setToInput(e.target.value)} />
          </Field>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={handleGenerate}>
              <ScrollText className="size-3.5" /> Generate History
            </Button>
            <Button variant="outline" size="sm" onClick={handleReset}>
              <RotateCcw className="size-3.5" /> Reset Filters
            </Button>
            <span className="text-[11.5px] text-muted">{filterInfo}</span>
          </div>
          <span className="text-[11.5px] text-muted">
            Live Price column marks contracts to market · auto-refresh 15s ·{' '}
            <b className="font-bold text-ink2">Live prices {liveStamp || '—'}</b>
          </span>
        </div>
      </div>

      <PillTabs
        items={segItems}
        value={segment}
        onChange={(k) => {
          setSegment(k)
          setPage(1)
        }}
      />

      {!hideOverview && (
        <KpiGrid>
          <KpiCard
            label="Total Trades"
            value={stats.total}
            tone="blue"
            sub={`${stats.mockN} Mock · ${stats.liveN} Live${segment !== 'ALL' ? ' · ' + segment : ''}`}
          />
          <KpiCard
            label="Realised P&L"
            value={fmtMoney(stats.pnl)}
            tone={stats.pnl >= 0 ? 'green' : 'red'}
            sub="Net closed P&L for filters"
          />
          <KpiCard
            label="Win Rate"
            value={`${stats.total ? Math.round((stats.wins / stats.total) * 100) : 0}%`}
            tone="teal"
            sub={`${stats.wins} wins · ${stats.losses} losses`}
          />
          <KpiCard
            label="Live P&L (MTM)"
            value={fmtMoney(stats.livePnl)}
            tone={stats.livePnl >= 0 ? 'green' : 'red'}
            sub="Marked to live prices"
          />
          <KpiCard label="Best Trade" value={fmtMoney(stats.best)} tone="amber" sub="Highest single P&L" />
          <KpiCard label="Worst Trade" value={fmtMoney(stats.worst)} tone="indigo" sub="Lowest single P&L" />
          <KpiCard label="Total Lots" value={fmtNum(stats.lotsSum, 0)} tone="blue" sub="Contracts across filtered rows" />
          <KpiCard
            label="Overview"
            value={hideOverview ? 'Hidden' : 'Visible'}
            sub={
              <button type="button" className="cursor-pointer font-bold text-cyan hover:underline" onClick={() => setHideOverview((v) => !v)}>
                {hideOverview ? 'Show P/L overview' : 'Hide P/L overview'}
              </button>
            }
          />
        </KpiGrid>
      )}

      {hideOverview && (
        <div className="mb-3 flex flex-wrap items-center gap-1 rounded-[10px] border border-blue/25 bg-blue/8 px-3 py-2 text-[12px] text-ink2">
          P/L overview hidden —{' '}
          <button type="button" className="cursor-pointer font-bold text-cyan hover:underline" onClick={() => setHideOverview(false)}>
            show P/L overview
          </button>
          <span>
            · {stats.total} trades · Net P&amp;L <b className={pnlCls(stats.pnl)}>{fmtMoney(stats.pnl)}</b>
          </span>
        </div>
      )}

      <div ref={tableRef} className="overflow-hidden rounded-xl border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line2 px-4 py-3">
          <div className="min-w-0">
            <b className="text-[13.5px] font-extrabold text-ink">
              {commodityOnly ? 'Commodity Trade Book' : 'Trade Book'}{' '}
              <span className="text-[11.5px] font-medium text-muted">
                ({stats.total} rows · {applied.from} → {applied.to}
                {activeBits.length ? ' · ' + activeBits.join(' · ') : ''})
              </span>
            </b>
            {sortedCol && sortDir ? (
              <div className="text-[11.5px] text-muted">
                Sorted by {sortedCol.label} {sortDir === 'desc' ? '↓ descending' : '↑ ascending'} · click again to toggle, third click
                resets
              </div>
            ) : (
              <div className="text-[11.5px] text-muted">
                Click any column heading to sort — 1st click ascending ↑, 2nd descending ↓, 3rd resets
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="xs" onClick={() => setHideOverview((v) => !v)}>
              {hideOverview ? <Eye className="size-3" /> : <EyeOff className="size-3" />}
              {hideOverview ? 'Show P/L Overview' : 'Hide P/L Overview'}
            </Button>
            <Button variant="outline" size="xs" onClick={handleExportCsv}>
              <Download className="size-3" /> CSV
            </Button>
            <Button variant="outline" size="xs" onClick={() => handleExportFile('pdf')}>
              <FileText className="size-3" /> PDF
            </Button>
            <Button variant="outline" size="xs" onClick={() => handleExportFile('xlsx')}>
              <FileSpreadsheet className="size-3" /> Excel
            </Button>
            <Button variant="outline" size="xs" onClick={handleScreenshot}>
              <Camera className="size-3" /> Screenshot
            </Button>
          </div>
        </div>

        <TableWrap className="thin-scrollbar max-h-[720px] rounded-none border-0 shadow-none">
          <Table className={cn('[&_td]:py-[11px] [&_th]:py-3', visibleCols.some((c) => c.key === 'user') ? 'min-w-[1820px]' : 'min-w-[1700px]')}>
            <THead>
              <TR className="hover:bg-transparent">
                <TH
                  className="sticky top-0 z-[2] select-none font-bold"
                  style={{ backgroundColor: '#08bcd4', color: '#ffffff', textTransform: 'none', letterSpacing: '0', fontSize: '14px' }}
                >
                  S.No
                </TH>
                {visibleCols.map((c) => {
                  const active = sortKey === c.key && !!sortDir
                  return (
                    <TH
                      key={c.key}
                      onClick={() => handleSort(c.key)}
                      title={`Sort by ${c.label} — ascending / descending / reset`}
                      className={cn('sticky top-0 z-[2] cursor-pointer select-none font-bold', c.numeric && 'text-right')}
                      style={{
                        backgroundColor: active ? '#069bb0' : '#08bcd4',
                        color: '#ffffff',
                        textTransform: 'none',
                        letterSpacing: '0',
                        fontSize: '14px',
                      }}
                    >
                      <span className={cn('inline-flex items-center gap-1', c.numeric && 'justify-end')}>
                        {c.label}
                        {active ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="size-2.5 text-white" />
                          ) : (
                            <ArrowDown className="size-2.5 text-white" />
                          )
                        ) : (
                          <ArrowUpDown className="size-2.5 text-white opacity-60" />
                        )}
                      </span>
                    </TH>
                  )
                })}
              </TR>
            </THead>
            <TBody>
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={visibleCols.length + 1}>
                    <EmptyState
                      icon={<Inbox />}
                      title={commodityOnly ? 'No commodity trades match these filters' : 'No trades match these filters'}
                      sub="Try another segment tab, clear a filter or click Reset Filters."
                    />
                  </td>
                </tr>
              ) : (
                pageRows.map((r, i) => {
                  const globalIndex = (safePage - 1) * pageSize + i + 1
                  return (
                    <TR key={r.id ?? globalIndex} className="align-middle">
                      {renderTradeCell(r, 'sno', globalIndex, cellOpts)}
                      {visibleCols.map((c) => (
                        <Fragment key={c.key}>{renderTradeCell(r, c.key, globalIndex, cellOpts)}</Fragment>
                      ))}
                    </TR>
                  )
                })
              )}
            </TBody>
          </Table>
        </TableWrap>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line2 px-4 py-2.5">
          <span className="text-[11.5px] text-muted">
            Showing{' '}
            <b className="text-ink2">
              {stats.total ? (safePage - 1) * pageSize + 1 : 0}–{Math.min(stats.total, safePage * pageSize)}
            </b>{' '}
            of <b className="text-ink2">{stats.total.toLocaleString('en-IN')}</b> trades · Page <b className="text-ink2">{safePage}</b> of{' '}
            <b className="text-ink2">{totalPages}</b>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="outline" size="xs" disabled={safePage <= 1} onClick={() => goToPage(1)}>
              <ChevronsLeft className="size-3" /> First
            </Button>
            <Button variant="outline" size="xs" disabled={safePage <= 1} onClick={() => goToPage(safePage - 1)}>
              <ChevronLeft className="size-3" /> Prev
            </Button>
            {pagerNums.map((p) => (
              <Button key={p} variant={p === safePage ? 'teal' : 'outline'} size="xs" onClick={() => goToPage(p)}>
                {p}
              </Button>
            ))}
            <Button variant="outline" size="xs" disabled={safePage >= totalPages} onClick={() => goToPage(safePage + 1)}>
              Next <ChevronRight className="size-3" />
            </Button>
            <Button variant="outline" size="xs" disabled={safePage >= totalPages} onClick={() => goToPage(totalPages)}>
              Last <ChevronsRight className="size-3" />
            </Button>
            <NativeSelect
              className="ml-1.5 h-auto w-auto py-1 pr-6 pl-2 text-[11.5px]"
              value={String(pageSize)}
              onChange={(e) => {
                setPageSize(Number(e.target.value) || 100)
                setPage(1)
              }}
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n} / page
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line2 px-4 py-2.5 text-[11.5px] text-muted">
          <span>
            <b className="text-ink2">{stats.total}</b> trades · Realised{' '}
            <b className={pnlCls(stats.pnl)}>{fmtMoney(stats.pnl)}</b> · Live MTM{' '}
            <b className={pnlCls(stats.livePnl)}>{fmtMoney(stats.livePnl)}</b> · Win rate{' '}
            <b className="text-ink2">{stats.total ? Math.round((stats.wins / stats.total) * 100) : 0}%</b>
          </span>
          <span>
            Real contracts: NIFTY/BANKNIFTY/SENSEX/BANKEX options, futures, MCX &amp; cash · lots, source &amp; tag from trade book
            {stats.total > 2500 ? ' · live auto-refresh paused for large result' : ''}
          </span>
        </div>
      </div>
    </>
  )
}
