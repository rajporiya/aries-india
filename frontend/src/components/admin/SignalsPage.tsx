import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Plus,
  RefreshCw,
  RotateCcw,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/stores/ui'
import {
  addDaysStr,
  cn,
  fmtNum,
  istNow,
  istTodayStr,
  shortDT,
  type Role,
} from '@/lib/utils'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { FormGrid, KpiCard, KpiGrid, TagChip } from '@/components/shared/Primitives'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { PillTabs } from '@/components/ui/tabs'

const SIG_INDEX_LIST = [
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
  'ICICIBANK',
  'SBIN',
  'CRUDEOIL',
  'GOLD',
]

const SIG_TAG_LIST = [
  'Breakout',
  'Momentum',
  'Trend Following',
  'Reversal',
  'Option Flow',
  'Scalping Pro',
  'PivotAI',
  'MomentumWave',
  'SupertrendSwing',
  'Scalpsniper',
  'CrossWaveStrategy',
  'SUPEREMA',
  'ARIESOPTION(Stock)',
  'MCXTrendForce',
  'EMAX',
  'BankNiftyScalper',
  'Scalping-Synex',
  'Priceactionscalping',
  'StockPulse',
  'TRENDINGSCALP',
  'TradeReactor',
  'StrikeZoneAI',
  'BNOPTIONHUNTER',
  'Thewheel',
  'ADIndex',
  'ABPHOENIX',
  'Alphasignal',
  'brahmashtra',
  'ARIESPLUS',
  'AREISMARVO',
  'ARIESFBO',
  'ARIESRETESTPRO',
]

const SIG_STATUS_TABS = [
  ['All', 'All'],
  ['Close', 'Close'],
  ['Not Executed', 'Not Executed'],
] as const

const SIG_PAGE_SIZES = [25, 50, 100]
const DEFAULT_FROM = '2026-12-01'

interface SigFilters {
  status: string
  segment: string
  tag: string
  source: string
  index: string
  mode: string
  from: string
  to: string
}

interface SigFacets {
  segments: string[]
  tags: string[]
  sources: string[]
  indexes: string[]
  modes: string[]
}

interface SigSummary {
  all?: number
  close?: number
  not_executed?: number
  matching?: number
  charting_trades?: number
}

interface SignalFormState {
  index_name: string
  segment: string
  strategy_tag: string
  ttype: string
  entry_time: string
  status: string
  entry_price: string
  sl: string
  target: string
  optiontype: string
  expirydate: string
  data_source: string
  trade_mode: string
  lots: string
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function istDateTimeLocal(): string {
  const d = istNow()
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`
}

function defaultSignalForm(): SignalFormState {
  return {
    index_name: 'NIFTY',
    segment: 'NFO',
    strategy_tag: 'Breakout',
    ttype: 'BUY',
    entry_time: istDateTimeLocal(),
    status: 'Not Executed',
    entry_price: '25550',
    sl: '25470',
    target: '25650',
    optiontype: 'CE',
    expirydate: addDaysStr(istTodayStr(), 7),
    data_source: 'Option Chain',
    trade_mode: 'Live',
    lots: '',
  }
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

function segBadgeVariant(seg: unknown): BadgeVariant {
  if (seg === 'Cash') return 'teal'
  if (seg === 'BFO') return 'indigo'
  if (seg === 'MCX') return 'amber'
  return 'blue'
}

function StatSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: [string, string][]
}) {
  return (
    <Field label={label}>
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </NativeSelect>
    </Field>
  )
}

export function SignalsPage() {
  const role = ((useAuthStore((s) => s.user)?.role || 'user') as Role)
  const canManage = ['admin', 'superadmin'].includes(role)
  const today = istTodayStr()

  const [loaded, setLoaded] = useState(false)
  const [rows, setRows] = useState<any[]>([])
  const [facets, setFacets] = useState<SigFacets>({ segments: [], tags: [], sources: [], indexes: [], modes: [] })
  const [summary, setSummary] = useState<SigSummary>({})
  const [total, setTotal] = useState(0)
  const [pages, setPages] = useState(1)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)
  const [filters, setFilters] = useState<SigFilters>({
    status: 'All',
    segment: 'All',
    tag: 'All',
    source: 'All',
    index: 'All',
    mode: 'All',
    from: DEFAULT_FROM,
    to: today,
  })

  const [genOpen, setGenOpen] = useState(false)
  const [genCount, setGenCount] = useState('25')
  const [generating, setGenerating] = useState(false)

  const [signalOpen, setSignalOpen] = useState(false)
  const [signalForm, setSignalForm] = useState<SignalFormState>(defaultSignalForm)
  const [saving, setSaving] = useState(false)

  const busyRef = useRef(false)
  const filtersRef = useRef(filters)
  filtersRef.current = filters
  const pageRef = useRef(page)
  pageRef.current = page
  const pageSizeRef = useRef(pageSize)
  pageSizeRef.current = pageSize
  const facetsRef = useRef(facets)
  facetsRef.current = facets
  const cardRef = useRef<HTMLDivElement | null>(null)

  const loadWith = useCallback(async (f: SigFilters, pg: number, ps: number, showToast = false) => {
    if (busyRef.current) return
    busyRef.current = true
    try {
      const d = await api<any>('/AdminChartingPlatformData1', 'POST', {
        Status: f.status === 'All' ? 'All' : f.status,
        Segment: f.segment === 'All' ? 'All' : f.segment,
        StrategyTag: f.tag === 'All' ? 'All' : f.tag,
        DataSource: f.source === 'All' ? 'All' : f.source,
        Index: f.index === 'All' ? 'All' : f.index,
        TradeMode: f.mode === 'All' ? 'All' : f.mode,
        From_date: String(f.from || '').replace(/-/g, '.'),
        To_date: String(f.to || '').replace(/-/g, '.'),
        page: pg,
        page_size: ps,
      })
      if (!d || !d.Status) {
        toast((d && d.message) || 'Failed to load signals', 'error')
        return
      }
      const nextRows: any[] = d.Admin || d.Data || []
      const nextFacets: SigFacets = d.facets || facetsRef.current
      const totalOut = Number(d.total || 0)
      const pagesOut = Math.max(1, Number(d.pages || 1))
      const pageOut = Math.max(1, Number(d.page || pg))

      setRows(nextRows)
      setFacets(nextFacets)
      facetsRef.current = nextFacets
      setSummary(d.summary || {})
      setTotal(totalOut)
      setPages(pagesOut)
      setPage(pageOut)
      pageRef.current = pageOut
      setPageSize(ps)
      pageSizeRef.current = ps

      // If a selected facet disappeared in fresh data, fall back to All.
      const nextF = { ...f }
      let changed = false
      if (nextF.segment !== 'All' && !(nextFacets.segments || []).includes(nextF.segment)) {
        nextF.segment = 'All'
        changed = true
      }
      if (nextF.tag !== 'All' && !(nextFacets.tags || []).includes(nextF.tag)) {
        nextF.tag = 'All'
        changed = true
      }
      if (nextF.source !== 'All' && !(nextFacets.sources || []).includes(nextF.source)) {
        nextF.source = 'All'
        changed = true
      }
      if (nextF.index !== 'All' && !(nextFacets.indexes || []).includes(nextF.index)) {
        nextF.index = 'All'
        changed = true
      }
      if (changed) {
        setFilters(nextF)
        filtersRef.current = nextF
      }
      if (showToast) toast(`${totalOut} signal${totalOut === 1 ? '' : 's'} loaded`, 'success')
    } finally {
      busyRef.current = false
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    loadWith(filtersRef.current, 1, pageSizeRef.current, false)
  }, [loadWith])

  function applyFilters(patch: Partial<SigFilters>) {
    const next = { ...filtersRef.current, ...patch }
    setFilters(next)
    filtersRef.current = next
    setPage(1)
    pageRef.current = 1
    loadWith(next, 1, pageSizeRef.current, false)
  }

  function resetFilters() {
    const next: SigFilters = {
      status: 'All',
      segment: 'All',
      tag: 'All',
      source: 'All',
      index: 'All',
      mode: 'All',
      from: DEFAULT_FROM,
      to: today,
    }
    setFilters(next)
    filtersRef.current = next
    setPage(1)
    pageRef.current = 1
    loadWith(next, 1, pageSizeRef.current, true)
  }

  function reloadPageOne(statusOverride?: string) {
    const next = statusOverride ? { ...filtersRef.current, status: statusOverride } : filtersRef.current
    setFilters(next)
    filtersRef.current = next
    setPage(1)
    pageRef.current = 1
    loadWith(next, 1, pageSizeRef.current, false)
  }

  function goToPage(p: number) {
    const np = Math.max(1, Math.min(pages, Number(p) || 1))
    if (np === pageRef.current) return
    setPage(np)
    pageRef.current = np
    loadWith(filtersRef.current, np, pageSizeRef.current, false)
    cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function changePageSize(v: string) {
    const ps = Number(v) || 50
    setPageSize(ps)
    pageSizeRef.current = ps
    setPage(1)
    pageRef.current = 1
    loadWith(filtersRef.current, 1, ps, false)
  }

  function refresh() {
    loadWith(filtersRef.current, pageRef.current, pageSizeRef.current, false)
  }

  function openGenerate() {
    setGenCount('25')
    setGenOpen(true)
  }

  async function runGenerate() {
    const count = Math.max(1, Math.min(500, parseInt(genCount, 10) || 25))
    setGenerating(true)
    try {
      const d = await api<any>('/signals/generate', 'POST', { count })
      if (d && d.Status) {
        toast(d.message || `Generated ${d.generated} ChartingPlatform trades`, 'success')
        setGenOpen(false)
        reloadPageOne('All')
      } else {
        toast((d && d.message) || 'Failed to generate trades', 'error')
      }
    } finally {
      setGenerating(false)
    }
  }

  function openSignalModal() {
    setSignalForm(defaultSignalForm())
    setSignalOpen(true)
  }

  function setSignalField<K extends keyof SignalFormState>(key: K, value: SignalFormState[K]) {
    setSignalForm((f) => ({ ...f, [key]: value }))
  }

  async function saveSignal() {
    const f = signalForm
    const body = { ...f, tsymbol: f.index_name, symbol: f.index_name }
    setSaving(true)
    try {
      const d = await api<any>('/signals', 'POST', body)
      if (d && d.Status) {
        toast(d.message || 'Signal added', 'success')
        setSignalOpen(false)
        reloadPageOne()
      } else {
        toast((d && d.message) || 'Failed to add signal', 'error')
      }
    } finally {
      setSaving(false)
    }
  }

  const sm = summary || {}
  const statusCounts: Record<string, number> = {
    All: Number(sm.all || 0),
    Close: Number(sm.close || 0),
    'Not Executed': Number(sm.not_executed || 0),
  }

  const safePage = Math.max(1, Math.min(pages, page))
  const safePageSize = Number(pageSize || 50)
  const start = total ? (safePage - 1) * safePageSize + 1 : 0
  const end = Math.min(total, safePage * safePageSize)
  const pagerNums = pageWindow(safePage, pages)

  const filterBits = [`${total} signal${total === 1 ? '' : 's'}`]
  if (filters.status !== 'All') filterBits.push('Status: ' + filters.status)
  if (filters.segment !== 'All') filterBits.push('Segment: ' + filters.segment)
  if (filters.tag !== 'All') filterBits.push('Tag: ' + filters.tag)
  if (filters.source !== 'All') filterBits.push('Source: ' + filters.source)
  if (filters.index !== 'All') filterBits.push('Index: ' + filters.index)
  if (filters.mode !== 'All') filterBits.push('Mode: ' + filters.mode)

  const fac = facets || { segments: [], tags: [], sources: [], indexes: [], modes: [] }
  const segmentOptions: [string, string][] = [
    ['All', 'All Segments'],
    ...(fac.segments && fac.segments.length ? fac.segments : ['NFO', 'Cash', 'BFO', 'MCX']).map((x) => [x, x] as [string, string]),
  ]
  const tagOptions: [string, string][] = [
    ['All', 'All Strategy Tags'],
    ...(fac.tags && fac.tags.length ? fac.tags : SIG_TAG_LIST).map((x) => [x, x] as [string, string]),
  ]
  const sourceOptions: [string, string][] = [
    ['All', 'All Data Sources'],
    ...(fac.sources && fac.sources.length ? fac.sources : ['Option Chain', 'MT4']).map((x) => [x, x] as [string, string]),
  ]
  const indexOptions: [string, string][] = [
    ['All', 'All Indices'],
    ...(fac.indexes && fac.indexes.length ? fac.indexes : SIG_INDEX_LIST).map((x) => [x, x] as [string, string]),
  ]
  const modeOptions: [string, string][] = [
    ['All', 'All Trade Modes'],
    ['Live', 'Live'],
    ['Mock', 'Mock'],
  ]

  const statusTabItems = SIG_STATUS_TABS.map(([val, lab]) => ({
    key: val,
    label: lab,
    count: statusCounts[val] || 0,
  }))

  if (!loaded) {
    return (
      <>
        <PageHeader
          title="Signals"
          crumb="Signals"
          sub="Real ChartingPlatform signal feed — status tabs, segment / tag / data source / index / trade mode filters, pagination & auto-generated ChartingPlatform trades"
        />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          Loading signals…
        </div>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title="Signals"
        crumb="Signals"
        sub="Real ChartingPlatform signal feed — status tabs, segment / tag / data source / index / trade mode filters, pagination & auto-generated ChartingPlatform trades"
        actions={
          <>
            {canManage && (
              <>
                <Button variant="teal" size="sm" onClick={openGenerate}>
                  <Zap className="size-3.5" /> Generate Trades from Signals
                </Button>
                <Button variant="primary" size="sm" onClick={openSignalModal}>
                  <Plus className="size-3.5" /> Add Signal
                </Button>
              </>
            )}
            <Button variant="outline" size="sm" onClick={refresh}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          </>
        }
      />

      <PillTabs items={statusTabItems} value={filters.status} onChange={(k) => applyFilters({ status: k })} />

      <KpiGrid>
        <KpiCard
          tone="blue"
          label="All Signals"
          value={Number(sm.all || 0).toLocaleString('en-IN')}
          sub={`${filters.from} → ${filters.to} current date range`}
        />
        <KpiCard
          tone="green"
          label="Close Signals"
          value={Number(sm.close || 0).toLocaleString('en-IN')}
          sub="Closed · linked to auto-generated trades"
        />
        <KpiCard
          tone="amber"
          label="Not Executed"
          value={Number(sm.not_executed || 0).toLocaleString('en-IN')}
          sub="Pending signals waiting to execute"
        />
        <KpiCard
          tone="teal"
          label="ChartingPlatform Trades"
          value={Number(sm.charting_trades || 0).toLocaleString('en-IN')}
          sub="Total auto-generated from this feed"
        />
      </KpiGrid>

      <div className="mb-3 rounded-[14px] border border-line bg-card px-3.5 py-3 shadow-card">
        <div className="grid grid-cols-2 items-end gap-2.5 md:grid-cols-4 xl:grid-cols-8">
          <StatSelect label="Segment" value={filters.segment} onChange={(v) => applyFilters({ segment: v })} options={segmentOptions} />
          <StatSelect label="Strategy Tag" value={filters.tag} onChange={(v) => applyFilters({ tag: v })} options={tagOptions} />
          <StatSelect label="Data Source" value={filters.source} onChange={(v) => applyFilters({ source: v })} options={sourceOptions} />
          <StatSelect label="Index" value={filters.index} onChange={(v) => applyFilters({ index: v })} options={indexOptions} />
          <StatSelect label="Trade Mode" value={filters.mode} onChange={(v) => applyFilters({ mode: v })} options={modeOptions} />
          <Field label="From Date">
            <Input type="date" value={filters.from} onChange={(e) => applyFilters({ from: e.target.value })} />
          </Field>
          <Field label="To Date">
            <Input type="date" value={filters.to} onChange={(e) => applyFilters({ to: e.target.value })} />
          </Field>
          <Button variant="outline" size="sm" className="w-full" onClick={resetFilters}>
            <RotateCcw className="size-3.5" /> Reset Filters
          </Button>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11.5px] text-muted">{filterBits.join(' · ')}</span>
          <span className="text-[11.5px] text-muted">
            Closed signals auto-generate a ChartingPlatform trade · Use <b className="font-bold text-ink2">Generate Trades from Signals</b> to
            execute pending Not Executed signals
          </span>
        </div>
      </div>

      <div ref={cardRef} className="overflow-hidden rounded-xl border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line2 px-4 py-3">
          <b className="text-[13px] font-extrabold text-ink">
            Signal Feed{' '}
            <span className="text-[11.5px] font-medium text-muted">
              ({total.toLocaleString('en-IN')} matching · status {filters.status === 'All' ? 'All' : filters.status})
            </span>
          </b>
          <span className="text-[11.5px] text-muted">
            {filters.status === 'Not Executed'
              ? 'Pending signals have no linked trade yet'
              : 'Trade # column links auto-generated ChartingPlatform trades'}
          </span>
        </div>

        <TableWrap className="thin-scrollbar max-h-[700px] rounded-none border-0 shadow-none">
          <Table className="min-w-[1780px]">
            <THead>
              <TR className="hover:bg-transparent">
                {[
                  { label: '#', num: false },
                  { label: 'CONTRACT / SYMBOL', num: false },
                  { label: 'ENTRY TIME', num: false },
                  { label: 'SEGMENT', num: false },
                  { label: 'STRATEGY TAG', num: false },
                  { label: 'INDEX', num: false },
                  { label: 'TYPE', num: false },
                  { label: 'ENTRY PRICE', num: true },
                  { label: 'STATUS', num: false },
                  { label: 'SL', num: true },
                  { label: 'TARGET', num: true },
                  { label: 'LTP / PRICE', num: true },
                  { label: 'USER', num: false },
                  { label: 'EXIT TIME', num: false },
                  { label: 'EXPIRY', num: false },
                  { label: 'DATA SOURCE', num: false },
                  { label: 'TRADE MODE', num: false },
                  { label: 'TRADE', num: false },
                ].map((c) => (
                  <TH key={c.label} className={cn('sticky top-0 z-[2]', c.num && 'text-right')}>
                    {c.label}
                  </TH>
                ))}
              </TR>
            </THead>
            <TBody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={18}>
                    <EmptyState
                      icon={<Zap />}
                      title="No Records Found"
                      sub="No signals match the selected status, segment, dates and filters."
                    />
                  </td>
                </tr>
              ) : (
                rows.map((r, i) => {
                  const contract = r.Contract || r.TSymbol || '—'
                  const statusVariant: BadgeVariant = r.Status === 'Close' ? 'green' : 'amber'
                  return (
                    <TR key={r.id ?? i} className="align-middle">
                      <TD className="text-muted">{(safePage - 1) * safePageSize + i + 1}</TD>
                      <TD>
                        <b className="font-mono text-[11.8px] font-extrabold text-ink">{contract}</b>
                        {r.Optiontype ? (
                          <Badge variant={r.Optiontype === 'CE' ? 'green' : 'red'} className="ml-1 px-1.5 py-0 text-[9px]">
                            {r.Optiontype}
                          </Badge>
                        ) : null}
                        <div className="text-[11px] text-muted">
                          {r.TSymbol || r.IndexName || ''}
                          {r.Lots ? ` · ${fmtNum(r.Lots, 0)} lots` : ''}
                        </div>
                      </TD>
                      <TD className="whitespace-nowrap text-[11.5px]">{shortDT(r.EntryTime)}</TD>
                      <TD>
                        <Badge variant={segBadgeVariant(r.Segment)}>{r.Segment || '—'}</Badge>
                      </TD>
                      <TD>
                        <TagChip>{r.StrategyTag || '—'}</TagChip>
                      </TD>
                      <TD>
                        <b className="text-ink">{r.IndexName || r.TSymbol || '—'}</b>
                      </TD>
                      <TD>
                        <Badge variant={r.TType === 'BUY' ? 'green' : 'red'}>
                          {r.TType === 'BUY' ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
                          {r.TType}
                        </Badge>
                      </TD>
                      <TD className="text-right tabular-nums">{fmtNum(r.EntryPrice)}</TD>
                      <TD>
                        <Badge variant={statusVariant}>{r.Status}</Badge>
                      </TD>
                      <TD className="text-right tabular-nums">{fmtNum(r.Sl)}</TD>
                      <TD className="text-right tabular-nums">{fmtNum(r.Target)}</TD>
                      <TD className="text-right tabular-nums">
                        <b className="text-ink">{fmtNum(r.Price)}</b>
                      </TD>
                      <TD>
                        <b className="text-ink">@{r.Username || '—'}</b>
                      </TD>
                      <TD className="whitespace-nowrap text-[11.5px]">{r.Exittime ? shortDT(r.Exittime) : '—'}</TD>
                      <TD className="whitespace-nowrap text-[11.5px]">{r.Expirydate || '—'}</TD>
                      <TD>
                        <Badge variant={r.DataSource === 'Option Chain' ? 'indigo' : 'gray'}>{r.DataSource || '—'}</Badge>
                      </TD>
                      <TD>
                        <Badge variant={r.TradeMode === 'Live' ? 'green' : 'amber'}>{r.TradeMode || '—'}</Badge>
                      </TD>
                      <TD>
                        {r.TradeID ? (
                          <Badge variant="teal" title="ChartingPlatform trade auto-generated from this signal">
                            Trade #{r.TradeID}
                          </Badge>
                        ) : r.Status === 'Not Executed' ? (
                          <span className="text-[11.5px] text-muted">Pending</span>
                        ) : (
                          <span className="text-[11.5px] text-muted">—</span>
                        )}
                      </TD>
                    </TR>
                  )
                })
              )}
            </TBody>
          </Table>
        </TableWrap>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line2 px-3.5 py-2.5">
          <span className="text-[11.5px] text-muted">
            Showing{' '}
            <b className="text-ink2">
              {start}–{end}
            </b>{' '}
            of <b className="text-ink2">{total.toLocaleString('en-IN')}</b> signals · Page <b className="text-ink2">{safePage}</b> of{' '}
            <b className="text-ink2">{pages}</b>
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
            <Button variant="outline" size="xs" disabled={safePage >= pages} onClick={() => goToPage(safePage + 1)}>
              Next <ChevronRight className="size-3" />
            </Button>
            <Button variant="outline" size="xs" disabled={safePage >= pages} onClick={() => goToPage(pages)}>
              Last <ChevronsRight className="size-3" />
            </Button>
            <NativeSelect
              className="ml-1.5 h-auto w-auto py-1 pr-6 pl-2 text-[11.5px]"
              value={String(safePageSize)}
              onChange={(e) => changePageSize(e.target.value)}
            >
              {SIG_PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n} / page
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
      </div>

      {/* Generate ChartingPlatform trades from pending signals */}
      <Modal
        open={genOpen}
        onClose={() => {
          if (!generating) setGenOpen(false)
        }}
        size="sm"
        title={
          <span className="inline-flex items-center gap-2">
            <Zap className="size-4 text-teal-d" /> Generate Charting Trades from Signals
          </span>
        }
        footer={
          <>
            <Button variant="outline" size="sm" disabled={generating} onClick={() => setGenOpen(false)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={generating} onClick={runGenerate}>
              <Zap className="size-3.5" /> {generating ? 'Generating…' : 'Generate Trades'}
            </Button>
          </>
        }
      >
        <div className="mb-2.5 rounded-[10px] border border-teal/25 bg-teal/8 px-3 py-2.5 text-[12.5px] font-medium leading-relaxed text-ink2">
          Pending <b>Not Executed</b> signals: <b>{Number(sm.not_executed || 0).toLocaleString('en-IN')}</b> · ChartingPlatform trades:{' '}
          <b>{Number(sm.charting_trades || 0).toLocaleString('en-IN')}</b>
        </div>
        <Field label="How many trades to auto-generate?">
          <Input type="number" min={1} max={500} value={genCount} onChange={(e) => setGenCount(e.target.value)} />
        </Field>
        <div className="mt-2 text-[11.5px] leading-relaxed text-muted">
          Executes up to <b>N</b> pending Not Executed signals into closed <b>ChartingPlatform</b> trades (linked via signal ID, with
          contract, lots, entry/exit, P&amp;L, target/SL and exit reason). If fewer pending signals exist, fresh feed signals are created to
          fulfill the count. Max 500 per run.
        </div>
      </Modal>

      {/* Add Signal */}
      <Modal
        open={signalOpen}
        onClose={() => {
          if (!saving) setSignalOpen(false)
        }}
        size="lg"
        title={
          <span className="inline-flex items-center gap-2">
            <Zap className="size-4 text-teal-d" /> Add Signal
          </span>
        }
        footer={
          <>
            <Button variant="outline" size="sm" disabled={saving} onClick={() => setSignalOpen(false)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={saving} onClick={saveSignal}>
              {saving ? 'Adding…' : 'Add Signal'}
            </Button>
          </>
        }
      >
        <FormGrid>
          <Field label="Index / Symbol" required>
            <NativeSelect value={signalForm.index_name} onChange={(e) => setSignalField('index_name', e.target.value)}>
              {SIG_INDEX_LIST.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Segment">
            <NativeSelect value={signalForm.segment} onChange={(e) => setSignalField('segment', e.target.value)}>
              {['NFO', 'BFO', 'MCX', 'Cash'].map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Strategy Tag">
            <NativeSelect value={signalForm.strategy_tag} onChange={(e) => setSignalField('strategy_tag', e.target.value)}>
              {SIG_TAG_LIST.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Type">
            <NativeSelect value={signalForm.ttype} onChange={(e) => setSignalField('ttype', e.target.value)}>
              {['BUY', 'SELL'].map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Entry Time">
            <Input type="datetime-local" value={signalForm.entry_time} onChange={(e) => setSignalField('entry_time', e.target.value)} />
          </Field>
          <Field label="Status">
            <NativeSelect value={signalForm.status} onChange={(e) => setSignalField('status', e.target.value)}>
              {['Not Executed', 'Close'].map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Entry Price">
            <Input type="number" step="0.05" value={signalForm.entry_price} onChange={(e) => setSignalField('entry_price', e.target.value)} />
          </Field>
          <Field label="Stop Loss">
            <Input type="number" step="0.05" value={signalForm.sl} onChange={(e) => setSignalField('sl', e.target.value)} />
          </Field>
          <Field label="Target">
            <Input type="number" step="0.05" value={signalForm.target} onChange={(e) => setSignalField('target', e.target.value)} />
          </Field>
          <Field label="Option Type">
            <NativeSelect value={signalForm.optiontype} onChange={(e) => setSignalField('optiontype', e.target.value)}>
              <option value="">— Future / Cash</option>
              <option value="CE">CE</option>
              <option value="PE">PE</option>
            </NativeSelect>
          </Field>
          <Field label="Expiry Date">
            <Input type="date" value={signalForm.expirydate} onChange={(e) => setSignalField('expirydate', e.target.value)} />
          </Field>
          <Field label="Data Source">
            <NativeSelect value={signalForm.data_source} onChange={(e) => setSignalField('data_source', e.target.value)}>
              {['Option Chain', 'MT4'].map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Trade Mode">
            <NativeSelect value={signalForm.trade_mode} onChange={(e) => setSignalField('trade_mode', e.target.value)}>
              {['Live', 'Mock'].map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Lots (blank = auto lot size)">
            <Input type="number" min={1} placeholder="auto" value={signalForm.lots} onChange={(e) => setSignalField('lots', e.target.value)} />
          </Field>
          <div className="text-[11.5px] leading-snug text-muted md:col-span-2">
            Status <b className="text-ink2">Close</b> immediately auto-generates a linked ChartingPlatform trade.{' '}
            <b className="text-ink2">Not Executed</b> stays pending until executed from “Generate Trades from Signals”.
          </div>
        </FormGrid>
      </Modal>
    </>
  )
}
