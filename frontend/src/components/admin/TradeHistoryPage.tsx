import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  RotateCcw,
  ScrollText,
} from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/stores/ui'
import {
  cn,
  csvEscape,
  downloadTextFile,
  fmtMoney,
  fmtNum,
  istTodayStr,
  pnlCls,
  shortDT,
  type Role,
} from '@/lib/utils'
import { exportPng, exportReportFile } from '@/lib/export'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, TagChip } from '@/components/shared/Primitives'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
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
  { key: 'contract', label: 'CONTRACT' },
  { key: 'strategy', label: 'STRATEGY' },
  { key: 'tag', label: 'TAG' },
  { key: 'segment', label: 'SEGMENT' },
  { key: 'user', label: 'USER', roles: ['admin', 'superadmin', 'subadmin'] },
  { key: 'type', label: 'TYPE' },
  { key: 'lots', label: 'LOTS', numeric: true },
  { key: 'etime', label: 'ENTRY TIME' },
  { key: 'eprice', label: 'ENTRY', numeric: true },
  { key: 'xtime', label: 'EXIT TIME' },
  { key: 'xprice', label: 'EXIT', numeric: true },
  { key: 'live', label: 'LIVE PRICE', numeric: true },
  { key: 'pnl', label: 'P&L', numeric: true },
  { key: 'pnlpct', label: 'P&L %', numeric: true },
  { key: 'mode', label: 'MODE / SOURCE' },
]

const TH_CSV_COLS = [
  'Contract',
  'Underlying',
  'Segment',
  'Lots',
  'LotSize',
  'Strategy',
  'StrategyTag',
  'Index',
  'DataSource',
  'Date',
  'User',
  'Family',
  'Type',
  'EntryTime',
  'Entry',
  'ExitTime',
  'Exit',
  'LivePrice',
  'LivePnL',
  'PnL',
  'PnLPct',
  'ExitReason',
  'TradeExecution',
]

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

interface ThFacets {
  tags: string[]
  lots: (string | number)[]
  sources: string[]
  indexes: string[]
  segments: string[]
}

const EMPTY_FACETS: ThFacets = { tags: [], lots: [], sources: [], indexes: [], segments: [] }

function keyVal(r: any, key: string): string | number {
  switch (key) {
    case 'contract':
      return String(r.Contract || '')
    case 'strategy':
      return String(r.Strategy || '')
    case 'tag':
      return String(r.StrategyTag || '')
    case 'segment':
      return String(r.Segment || '')
    case 'user':
      return String(r.Username || '').toLowerCase()
    case 'type':
      return String(r.TradeType || '')
    case 'lots':
      return Number(r.Lots || 0)
    case 'etime':
      return String(r.ETime || '')
    case 'eprice':
      return Number(r.EPrice || 0)
    case 'xtime':
      return String(r.ExitTime || '')
    case 'xprice':
      return Number(r.ExitPrice || 0)
    case 'live':
      return Number(r.LivePrice || 0)
    case 'pnl':
      return Number(r.PnL || 0)
    case 'pnlpct':
      return Number(r.PnLPct || 0)
    case 'mode':
      return String(r.TradeMode || '')
    default:
      return ''
  }
}

function filterRows(raw: any[], f: ThFilters, sortKey: string | null, sortDir: string): any[] {
  let rows = (raw || []).slice()
  if (f.segment && f.segment !== 'ALL') rows = rows.filter((r) => r.Segment === f.segment)
  if (f.tag !== 'All') rows = rows.filter((r) => r.StrategyTag === f.tag)
  if (f.lot !== 'All') rows = rows.filter((r) => Math.abs(Number(r.Lots || 0) - Number(f.lot)) < 1e-6)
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

function pageWindow(page: number, pages: number): number[] {
  let lo = Math.max(1, page - 2)
  let hi = Math.min(pages, page + 2)
  if (lo > 1) hi = Math.min(pages, hi + (3 - (page - lo)))
  if (hi < pages) lo = Math.max(1, lo - (3 - (hi - page)))
  const nums: number[] = []
  for (let p = Math.max(1, lo); p <= Math.min(pages, hi); p++) nums.push(p)
  return nums
}

function thCsvRow(r: any): unknown[] {
  return [
    r.Contract,
    r.Underlying || r.Symbol,
    r.Segment,
    r.Lots,
    r.LotSize,
    r.Strategy,
    r.StrategyTag,
    r.IndexName,
    r.DataSource,
    String(r.ETime || '').slice(0, 10),
    r.Username,
    r.MainStrategy,
    r.TradeType,
    r.ETime,
    r.EPrice,
    r.ExitTime,
    r.ExitPrice,
    r.LivePrice,
    r.LivePnL,
    r.PnL,
    r.PnLPct,
    r.ExitReason,
    r.TradeExecution,
  ]
}

function segBadgeVariant(seg: unknown): BadgeVariant {
  const s = String(seg || '')
  if (s.endsWith('_Option')) return 'indigo'
  if (s === 'Cash') return 'teal'
  return 'blue'
}

function modalIsOpen(): boolean {
  return !!document.querySelector('[data-slot="dialog-content"]')
}

export function TradeHistoryPage() {
  const role = ((useAuthStore((s) => s.user)?.role || 'user') as Role)
  const canSeeUsers = role !== 'user'
  const canFilterUsers = role === 'admin' || role === 'superadmin'

  const [users, setUsers] = useState<[string, string][]>([])
  const [raw, setRaw] = useState<any[]>([])
  const [facets, setFacets] = useState<ThFacets>(EMPTY_FACETS)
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
  const [userDraft, setUserDraft] = useState('AllUser')
  const [applied, setApplied] = useState<AppliedParams>({ from: DEFAULT_FROM, to: today, user: 'AllUser' })

  const [sortKey, setSortKey] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<'' | 'asc' | 'desc'>('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(100)
  const [hideOverview, setHideOverview] = useState(false)
  const [liveStamp, setLiveStamp] = useState('')

  const busyRef = useRef(false)
  const rawRef = useRef<any[]>([])
  const appliedRef = useRef(applied)
  appliedRef.current = applied
  const tableRef = useRef<HTMLDivElement | null>(null)

  const loadData = useCallback(
    async (params: AppliedParams, opts: { silent?: boolean } = {}): Promise<{ ok: boolean; rows: any[] }> => {
      if (busyRef.current) return { ok: false, rows: [] }
      busyRef.current = true
      try {
        const d = await api<any>('/Tradehistory', 'POST', {
          MainStrategy: 'All',
          Username: ['admin', 'superadmin'].includes(role) ? params.user || 'AllUser' : 'Admin',
          From_date: String(params.from || '').replace(/-/g, '.'),
          To_date: String(params.to || '').replace(/-/g, '.'),
        })
        if (!d || !d.Status) {
          if (!opts.silent) toast((d && d.message) || 'Failed to load trade history', 'error')
          return { ok: false, rows: [] }
        }
        const rows = d.data || []
        rawRef.current = rows
        setRaw(rows)
        setFacets((prev) => d.facets || prev)
        setLiveStamp(new Date().toLocaleTimeString('en-IN', { hour12: false }))
        return { ok: true, rows }
      } finally {
        busyRef.current = false
        if (!opts.silent) setLoaded(true)
      }
    },
    [role],
  )

  const loadDataRef = useRef(loadData)
  loadDataRef.current = loadData

  // Initial load: clients (for admin/superadmin user filter), trade data, and the 6s live refresh.
  useEffect(() => {
    let cancelled = false
    let timer: number | undefined

    if (canFilterUsers) {
      ;(async () => {
        const c = await api<any>('/clients')
        if (cancelled) return
        const list = ((c && c.Data) || []).map((x: any) => [x.username, `${x.name} (@${x.username})`] as [string, string])
        setUsers(list)
      })()
    }

    loadDataRef.current(appliedRef.current, { silent: false })

    timer = window.setInterval(() => {
      if (!localStorage.getItem('ap_token')) return
      if (modalIsOpen()) return
      if ((rawRef.current || []).length > 2500) return
      loadDataRef.current(appliedRef.current, { silent: true })
    }, 6000)

    return () => {
      cancelled = true
      if (timer !== undefined) window.clearInterval(timer)
    }
  }, [canFilterUsers])

  // Facet defaults: clear a selection that no longer exists in the fresh facet list.
  useEffect(() => {
    const f = facets || EMPTY_FACETS
    setTag((cur) => (cur !== 'All' && !(f.tags || []).includes(cur) ? 'All' : cur))
    setLot((cur) => (cur !== 'All' && !(f.lots || []).map(String).includes(String(cur)) ? 'All' : cur))
    setSource((cur) => (cur !== 'All' && !(f.sources || []).includes(cur) ? 'All' : cur))
    setIndex((cur) => (cur !== 'All' && !(f.indexes || []).includes(cur) ? 'All' : cur))
    setSegment((cur) => (cur !== 'ALL' && !(TH_SEGS as readonly string[]).includes(cur) ? 'ALL' : cur))
  }, [facets])

  const indexOptions = useMemo(() => {
    const fac = facets.indexes || []
    const ordered = TH_INDEX_PRIORITY.filter((x) => fac.includes(x))
    fac.forEach((x) => {
      if (!ordered.includes(x)) ordered.push(x)
    })
    return ordered
  }, [facets])

  const filters: ThFilters = useMemo(
    () => ({ segment, tag, lot, source, index, mode }),
    [segment, tag, lot, source, index, mode],
  )

  const segCounts = useMemo(() => {
    const rows = filterRows(raw, { ...filters, segment: 'ALL' }, null, '')
    const c: Record<string, number> = { ALL: rows.length }
    TH_SEGS.forEach((s) => {
      c[s] = 0
    })
    rows.forEach((r) => {
      c[r.Segment] = (c[r.Segment] || 0) + 1
    })
    return c
  }, [raw, filters])

  const filteredRows = useMemo(() => filterRows(raw, filters, sortKey, sortDir), [raw, filters, sortKey, sortDir])

  const stats = useMemo(() => {
    const total = filteredRows.length
    let pnl = 0
    let livePnl = 0
    let wins = 0
    let losses = 0
    let lotsSum = 0
    let liveN = 0
    let best = total ? -Infinity : 0
    let worst = total ? Infinity : 0
    for (const r of filteredRows) {
      const p = Number(r.PnL || 0)
      pnl += p
      livePnl += Number(r.LivePnL || 0)
      lotsSum += Number(r.Lots || 0)
      if (p > 0) wins++
      if (p < 0) losses++
      if (p > best) best = p
      if (p < worst) worst = p
      if (r.TradeMode === 'Live') liveN++
    }
    return { total, pnl, livePnl, wins, losses, best, worst, lotsSum, liveN, mockN: total - liveN }
  }, [filteredRows])

  const totalPages = Math.max(1, Math.ceil(stats.total / Math.max(20, pageSize)))
  const safePage = Math.max(1, Math.min(totalPages, page))
  const pageRows = filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize)

  useEffect(() => {
    if (page !== safePage) setPage(safePage)
  }, [page, safePage])

  const visibleCols = useMemo(() => TH_COLS.filter((c) => !c.roles || c.roles.includes(role)), [role])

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

  async function handleGenerate() {
    const next: AppliedParams = {
      from: fromInput || applied.from,
      to: toInput || applied.to,
      user: canFilterUsers ? userDraft || 'AllUser' : 'AllUser',
    }
    setFromInput(next.from)
    setToInput(next.to)
    setApplied(next)
    setPage(1)
    const res = await loadData(next, { silent: false })
    if (res.ok) {
      const count = filterRows(res.rows, filters, sortKey, sortDir).length
      toast(`${count} trade${count === 1 ? '' : 's'} loaded`, 'success')
    }
  }

  async function handleReset() {
    const def: AppliedParams = { from: DEFAULT_FROM, to: today, user: 'AllUser' }
    setSegment('ALL')
    setTag('All')
    setLot('All')
    setSource('All')
    setIndex('All')
    setMode('All')
    setUserDraft('AllUser')
    setFromInput(DEFAULT_FROM)
    setToInput(today)
    setSortKey(null)
    setSortDir('')
    setPage(1)
    setApplied(def)
    const res = await loadData(def, { silent: false })
    if (res.ok) {
      const count = filterRows(res.rows, { segment: 'ALL', tag: 'All', lot: 'All', source: 'All', index: 'All', mode: 'All' }, null, '').length
      toast(`${count} trade${count === 1 ? '' : 's'} loaded`, 'success')
    }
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
    if (['admin', 'superadmin'].includes(role) && applied.user && applied.user !== 'AllUser') body.username = applied.user
    if (segment !== 'ALL') body.segment = segment
    if (tag !== 'All') body.strategy_tag = tag
    if (lot !== 'All') body.lot = lot
    if (source !== 'All') body.data_source = source
    if (index !== 'All') body.index = index
    if (mode !== 'All') body.trade_mode = mode
    return body
  }

  function handleExportCsv() {
    const rows = filteredRows
    if (!rows.length) {
      toast('No trades match the current filters', 'warn')
      return
    }
    const csv = [TH_CSV_COLS.map(csvEscape).join(','), ...rows.map((r) => thCsvRow(r).map(csvEscape).join(','))].join('\n')
    const segLabel = segment === 'ALL' ? 'All' : segment
    downloadTextFile(`TradeHistory_${segLabel}_${applied.to}.csv`, csv, 'text/csv;charset=utf-8')
    toast(`CSV exported (${rows.length} rows)`, 'success')
  }

  async function handleExportFile(fmt: 'pdf' | 'xlsx') {
    const rows = filteredRows
    if (!rows.length) {
      toast('No trades match the current filters', 'warn')
      return
    }
    const segLabel = segment === 'ALL' ? 'All' : segment
    const body = { ...currentFiltersBody(), format: fmt }
    await exportReportFile(body, `TradeHistory_${segLabel}_${applied.to}.${fmt}`)
  }

  function handleScreenshot() {
    const rows = filteredRows
    if (!rows.length) {
      toast('No trades match the current filters', 'warn')
      return
    }
    const pnl = rows.reduce((a, r) => a + Number(r.PnL || 0), 0)
    const lp = rows.reduce((a, r) => a + Number(r.LivePnL || 0), 0)
    const wins = rows.filter((r) => Number(r.PnL) > 0).length
    const title = 'Trade History — ' + (segment === 'ALL' ? 'All Segments' : segment)
    const bits = [
      `${applied.from} → ${applied.to}`,
      `${rows.length} trades`,
      `Realised Rs ${fmtNum(pnl)}`,
      `Live MTM Rs ${fmtNum(lp)}`,
      `Win ${Math.round((wins / rows.length) * 100)}%`,
    ]
    if (tag !== 'All') bits.push('Tag ' + tag)
    if (lot !== 'All') bits.push('Lot ' + lot)
    if (source !== 'All') bits.push('Source ' + source)
    if (index !== 'All') bits.push('Index ' + index)
    if (mode !== 'All') bits.push('Mode ' + mode)
    const cols = [
      '#',
      'Contract',
      'Segment',
      'Lots',
      'Strategy',
      'Tag',
      'Type',
      'Entry Time',
      'Entry',
      'Exit Time',
      'Exit',
      'Live Price',
      'Live PnL',
      'PnL',
      'PnL %',
      'Mode',
      'Source',
    ]
    const showUser = canSeeUsers
    if (showUser) cols.splice(3, 0, 'User')
    const lines = ['## P/L Overview', bits.join('   |   '), '', cols.join(' | '), '-'.repeat(126)]
    rows.slice(0, 320).forEach((r, i) => {
      const row: unknown[] = [
        i + 1,
        r.Contract,
        r.Segment,
        r.Lots,
        r.Strategy,
        r.StrategyTag,
        r.TradeType,
        String(r.ETime || '').slice(0, 16),
        fmtNum(r.EPrice),
        String(r.ExitTime || '').slice(5, 16),
        fmtNum(r.ExitPrice),
        fmtNum(r.LivePrice),
        fmtNum(r.LivePnL),
        fmtNum(r.PnL),
        Number(r.PnLPct || 0).toFixed(2) + '%',
        r.TradeMode,
        r.DataSource,
      ]
      if (showUser) row.splice(3, 0, '@' + r.Username)
      lines.push(row.join(' | '))
    })
    if (rows.length > 320) lines.push(`... ${rows.length - 320} more rows — use PDF/Excel export for the complete list`)
    const segLabel = segment === 'ALL' ? 'All' : segment
    exportPng(title, bits.slice(0, 4).join(' · '), lines, `TradeHistory_${segLabel}_${applied.to}.png`)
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
          title="Trade History"
          crumb="Trade History"
          sub="Advanced trade book — real option / future / cash contracts, lots, live price, P&L overview, sortable columns and filters"
        />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          Loading trade history…
        </div>
      </>
    )
  }

  const segItems = [
    { key: 'ALL', label: 'All Segments', count: segCounts.ALL || 0 },
    ...TH_SEGS.map((sg) => ({ key: sg, label: sg, count: segCounts[sg] || 0 })),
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
  const userOptions: [string, string][] = [['AllUser', 'All User'], ...users]

  const sortedCol = sortKey && sortDir ? TH_COLS.find((c) => c.key === sortKey) : null
  const pagerNums = pageWindow(safePage, totalPages)

  return (
    <>
      <PageHeader
        title="Trade History"
        crumb="Trade History"
        sub="Advanced trade book — real option / future / cash contracts, lots, live price, P&L overview, sortable columns and filters"
        actions={headerActions}
      />

      <div className="mb-3 rounded-[14px] border border-line bg-card px-3.5 py-3 shadow-card">
        <div className="grid grid-cols-2 items-end gap-2.5 md:grid-cols-4 xl:grid-cols-8">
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
          {canFilterUsers && (
            <Field label="User">
              <NativeSelect value={userDraft} onChange={(e) => setUserDraft(e.target.value)}>
                {userOptions.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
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
            Live Price column marks contracts to market · auto-refresh 6s ·{' '}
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
              Trade Book{' '}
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
          <Table className={canSeeUsers ? 'min-w-[1780px]' : 'min-w-[1660px]'}>
            <THead>
              <TR className="hover:bg-transparent">
                <TH className="sticky top-0 z-[2]">#</TH>
                {visibleCols.map((c) => {
                  const active = sortKey === c.key && !!sortDir
                  return (
                    <TH
                      key={c.key}
                      onClick={() => handleSort(c.key)}
                      title={`Sort by ${c.label} — ascending / descending / reset`}
                      className={cn(
                        'sticky top-0 z-[2] cursor-pointer select-none hover:bg-line/70 hover:text-teal-d',
                        c.numeric && 'text-right',
                        active && 'text-teal-d',
                      )}
                    >
                      <span className={cn('inline-flex items-center gap-1', c.numeric && 'justify-end')}>
                        {c.label}
                        {active ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="size-2.5 text-teal" />
                          ) : (
                            <ArrowDown className="size-2.5 text-teal" />
                          )
                        ) : (
                          <ArrowUpDown className="size-2.5 opacity-40" />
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
                      title="No trades match these filters"
                      sub="Try another segment tab, clear a filter or click Reset Filters."
                    />
                  </td>
                </tr>
              ) : (
                pageRows.map((r, i) => {
                  const globalIndex = (safePage - 1) * pageSize + i + 1
                  const live = Number(r.LivePrice)
                  const entry = Number(r.EPrice)
                  const liveCls = live > entry ? 'text-green' : live < entry ? 'text-red' : ''
                  const lotSub = Number(r.LotSize || 1) > 1 ? `× ${fmtNum(r.LotSize, 0)}` : 'unit'
                  const livePnl = Number(r.LivePnL || 0)
                  return (
                    <TR key={r.id ?? globalIndex} className="align-middle">
                      <TD className="text-muted">{globalIndex}</TD>
                      <TD>
                        <b className="font-mono text-[11.8px] font-extrabold text-ink">{r.Contract || r.Symbol}</b>
                        {r.IsTest ? (
                          <Badge variant="indigo" className="ml-1 px-1.5 py-0 text-[9px]">
                            TEST
                          </Badge>
                        ) : null}
                        <div className="text-[11px] text-muted">
                          {r.Underlying || r.Symbol || ''} · {r.Exchange || ''}
                          {r.ExitReason ? ' · ' + r.ExitReason : ''}
                        </div>
                      </TD>
                      <TD>
                        <b className="text-ink">{r.Strategy}</b>
                        <div className="text-[11px] text-muted">
                          {r.MainStrategy || ''}
                          {r.GroupN ? ' · ' + r.GroupN : ''}
                        </div>
                      </TD>
                      <TD>
                        <TagChip>{r.StrategyTag || '—'}</TagChip>
                      </TD>
                      <TD>
                        <Badge variant={segBadgeVariant(r.Segment)}>{r.Segment || '—'}</Badge>
                      </TD>
                      {canSeeUsers && (
                        <TD>
                          <b className="text-ink">@{r.Username}</b>
                        </TD>
                      )}
                      <TD>
                        <Badge variant={r.TradeType === 'BUY' ? 'green' : 'red'}>{r.TradeType}</Badge>
                      </TD>
                      <TD className="text-right">
                        <b className="text-ink">{fmtNum(r.Lots, 0)}</b>
                        <div className="text-[11px] text-muted">{lotSub}</div>
                      </TD>
                      <TD className="whitespace-nowrap text-[11.5px]">{shortDT(r.ETime)}</TD>
                      <TD className="text-right tabular-nums">{fmtNum(r.EPrice)}</TD>
                      <TD className="whitespace-nowrap text-[11.5px]">{shortDT(r.ExitTime)}</TD>
                      <TD className="text-right tabular-nums">{fmtNum(r.ExitPrice)}</TD>
                      <TD className="text-right tabular-nums">
                        <b className={liveCls}>{fmtNum(r.LivePrice)}</b>
                        <div className={cn('text-[11px]', pnlCls(livePnl))}>
                          {livePnl >= 0 ? '+' : ''}
                          {fmtMoney(livePnl)}
                        </div>
                      </TD>
                      <TD className={cn('text-right tabular-nums', pnlCls(r.PnL))}>
                        <b>{fmtMoney(r.PnL)}</b>
                      </TD>
                      <TD className={cn('text-right tabular-nums', pnlCls(r.PnLPct))}>
                        {Number(r.PnLPct) >= 0 ? '+' : ''}
                        {Number(r.PnLPct || 0).toFixed(2)}%
                      </TD>
                      <TD>
                        <Badge variant={r.TradeMode === 'Live' ? 'green' : 'amber'}>{r.TradeMode}</Badge>
                        <div className="text-[11px] text-muted">{r.DataSource || '—'}</div>
                      </TD>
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
            {raw.length > 2500 ? ' · live auto-refresh paused for large result' : ''}
          </span>
        </div>
      </div>
    </>
  )
}
