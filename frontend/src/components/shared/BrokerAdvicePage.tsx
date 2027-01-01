import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Grid3X3,
  Loader2,
  RefreshCw,
  Search,
  Table2,
} from 'lucide-react'
import { api } from '@/lib/api'
import { cn, downloadTextFile } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { PageHeader, EmptyState } from '@/components/shared/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { NativeSelect } from '@/components/ui/input'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'

type Category = 'ALL' | 'BUY' | 'SELL' | 'HOLD'
type ViewMode = 'grid' | 'table'

interface Recommendation {
  date?: string
  time?: string
  broker?: string
  call?: string
  target?: number | null
  current_price?: number | null
  price_at_reco?: number | null
  upside?: number | null
  upside_status?: string
  change_at_reco?: number | null
}

interface StockAdvice {
  company_id: string
  symbol: string
  company_name: string
  logo?: string
  category?: string | null
  avg_target?: number | null
  avg_buy_upside?: number | null
  recommendations?: Recommendation[]
}

const CATEGORY_TABS: Category[] = ['ALL', 'BUY', 'SELL', 'HOLD']
const RECO_TABS: Category[] = ['ALL', 'BUY', 'HOLD', 'SELL']
const BROKER_ADVICE_POLL_MS = 15000

function callBucket(call?: string | null): Exclude<Category, 'ALL'> {
  const v = String(call || '').toUpperCase()
  if (v.includes('BUY')) return 'BUY'
  if (v.includes('SELL')) return 'SELL'
  return 'HOLD'
}

function recCounts(recs: Recommendation[]) {
  const out = { BUY: 0, HOLD: 0, SELL: 0 }
  recs.forEach((r) => {
    out[callBucket(r.call)] += 1
  })
  return out
}

function uniqueBrokers(recs: Recommendation[]) {
  return new Set(recs.map((r) => r.broker).filter(Boolean)).size
}

function sortedRecs(recs: Recommendation[] = []) {
  return [...recs].sort((a, b) => {
    const at = new Date(`${a.date || ''} ${a.time || ''}`).getTime()
    const bt = new Date(`${b.date || ''} ${b.time || ''}`).getTime()
    return bt - at
  })
}

function categoryColor(category?: string | null) {
  const c = String(category || '').toUpperCase()
  if (c === 'BUY' || c === 'STRONG BUY') return 'emerald'
  if (c === 'SELL' || c === 'STRONG SELL') return 'rose'
  if (c === 'HOLD' || c === 'ACCUMULATE') return 'amber'
  return 'slate'
}

function categoryClasses(category?: string | null) {
  const c = categoryColor(category)
  if (c === 'emerald') return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300'
  if (c === 'rose') return 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-400/25 dark:bg-rose-400/10 dark:text-rose-300'
  if (c === 'amber') return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-300'
  return 'border-line bg-soft text-muted'
}

function callTextClass(call?: string | null) {
  const cat = callBucket(call)
  if (cat === 'BUY') return 'text-emerald-600 dark:text-emerald-400'
  if (cat === 'SELL') return 'text-rose-600 dark:text-rose-400'
  return 'text-amber-600 dark:text-amber-400'
}

function callDotClass(call?: string | null) {
  const cat = callBucket(call)
  if (cat === 'BUY') return 'bg-emerald-500'
  if (cat === 'SELL') return 'bg-rose-500'
  return 'bg-amber-500'
}

function fmtPrice(value?: number | null) {
  if (value === null || value === undefined) return 'N/A'
  const n = Number(value)
  if (!Number.isFinite(n)) return 'N/A'
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}

function fmtUpside(value?: number | null) {
  if (value === null || value === undefined) return 'N/A'
  const n = Number(value)
  if (!Number.isFinite(n)) return 'N/A'
  return `${n}%`
}

function pnlClass(value?: number | null) {
  return Number(value) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
}

function fmtDate(value?: string) {
  if (!value) return 'N/A'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

function relativeDays(value?: string) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const days = Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000))
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 30) return `${days} days ago`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months} month${months > 1 ? 's' : ''} ago`
  const years = Math.floor(months / 12)
  return `${years} year${years > 1 ? 's' : ''} ago`
}

function companyLabel(slug?: string) {
  return String(slug || '').replace(/-/g, ' ')
}

function brokerInitials(name?: string) {
  return String(name || '--').slice(0, 2).toUpperCase()
}

function ConsensusLabel({ call, className }: { call?: string | null; className?: string }) {
  const cat = callBucket(call)
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[11.5px] font-extrabold uppercase tracking-[.5px]', callTextClass(call), className)}>
      <span className={cn('inline-block size-2 rounded-full', callDotClass(call))} />
      {call || 'N/A'}
    </span>
  )
}

function BrokerAvatar({ broker, size = 36 }: { broker?: string; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-blue text-white font-extrabold"
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.36) }}
    >
      {brokerInitials(broker)}
    </span>
  )
}

function StockLogo({
  stock,
  size = 48,
  onClick,
}: {
  stock: StockAdvice
  size?: number
  onClick?: () => void
}) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [stock.logo])
  const style = { width: size, height: size }
  const common = 'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-white p-[2px]'
  if (!stock.logo || failed) {
    return (
      <span className={cn(common, 'bg-blue/10 font-extrabold text-blue')} style={{ ...style, fontSize: size * 0.42 }}>
        {(stock.symbol || '?').slice(0, 1).toUpperCase()}
      </span>
    )
  }
  return (
    <button
      type="button"
      title="View logo"
      onClick={(e) => {
        e.stopPropagation()
        onClick?.()
      }}
      className={cn(common, 'cursor-pointer p-0.5 transition hover:ring-2 hover:ring-blue/25')}
      style={style}
    >
      <img
        src={stock.logo}
        alt={stock.symbol}
        className="size-full rounded-full object-contain"
        onError={() => setFailed(true)}
      />
    </button>
  )
}

function ConsensusBar({ recs }: { recs: Recommendation[] }) {
  const c = recCounts(recs)
  const total = recs.length || 1
  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-full bg-soft">
        {(['BUY', 'HOLD', 'SELL'] as const).map((k) =>
          c[k] ? (
            <div
              key={k}
              title={`${k}: ${c[k]}`}
              style={{ width: `${(c[k] / total) * 100}%` }}
              className={k === 'BUY' ? 'bg-emerald-500' : k === 'SELL' ? 'bg-rose-500' : 'bg-amber-500'}
            />
          ) : null,
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-muted">
        <span><b className="text-emerald-600 dark:text-emerald-400">{c.BUY}</b> Buy</span>
        <span><b className="text-amber-600 dark:text-amber-400">{c.HOLD}</b> Hold</span>
        <span><b className="text-rose-600 dark:text-rose-400">{c.SELL}</b> Sell</span>
      </div>
    </div>
  )
}

function MiniStat({
  label,
  value,
  valueClass,
}: {
  label: string
  value: string
  valueClass?: string
}) {
  return (
    <div className="flex-1 px-3 py-1.5 text-center">
      <div className="text-[10.5px] font-semibold uppercase tracking-[.4px] text-muted">{label}</div>
      <div className={cn('mt-0.5 text-[15px] font-extrabold text-ink', valueClass)}>{value}</div>
    </div>
  )
}

function Pagination({
  page,
  totalPages,
  setPage,
}: {
  page: number
  totalPages: number
  setPage: (fn: (p: number) => number) => void
}) {
  const shown = Math.max(1, Math.min(5, totalPages))
  const pages = Array.from({ length: shown }, (_, i) => {
    let p = i + 1
    if (page > 3 && totalPages > 5) p = page + 2 <= totalPages ? page - 3 + i : totalPages - 5 + i + 1
    return p
  })
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => setPage((p) => Math.max(1, p - 1))}
        className="inline-flex size-8 items-center justify-center rounded-md border border-line bg-card text-blue transition hover:bg-soft disabled:cursor-not-allowed disabled:opacity-35"
      >
        <ChevronLeft className="size-4" />
      </button>
      {pages.map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => setPage(() => p)}
          className={cn(
            'inline-flex h-8 min-w-9 items-center justify-center rounded-md border px-2 text-[12px] font-bold transition',
            p === page
              ? 'border-blue bg-blue text-white'
              : 'border-line bg-card text-blue hover:bg-soft',
          )}
        >
          {p}
        </button>
      ))}
      <button
        type="button"
        aria-label="Next page"
        disabled={page >= totalPages}
        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
        className="inline-flex size-8 items-center justify-center rounded-md border border-line bg-card text-blue transition hover:bg-soft disabled:cursor-not-allowed disabled:opacity-35"
      >
        <ChevronRight className="size-4" />
      </button>
    </div>
  )
}

export function BrokerAdvicePage() {
  const [items, setItems] = useState<StockAdvice[]>([])
  const [counts, setCounts] = useState<Record<Category, number>>({ ALL: 0, BUY: 0, SELL: 0, HOLD: 0 })
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [warning, setWarning] = useState('')
  const [dataUpdatedAt, setDataUpdatedAt] = useState('')
  const [lastCheckedAt, setLastCheckedAt] = useState('')
  const [updateNotice, setUpdateNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [source, setSource] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<Category>('BUY')
  const [view, setView] = useState<ViewMode>('grid')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(12)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [brokerQuery, setBrokerQuery] = useState('')
  const [brokerCat, setBrokerCat] = useState<Category>('ALL')
  const [brokerPage, setBrokerPage] = useState(1)
  const [brokerPageSize, setBrokerPageSize] = useState(10)
  const [logoPreview, setLogoPreview] = useState<{ src: string; alt: string } | null>(null)
  const requestSeq = useRef(0)
  const lastRevisionRef = useRef(0)

  const load = useCallback(
    async (manual = false, silent = false) => {
      const seq = ++requestSeq.current
      if (manual) setRefreshing(true)
      else if (!silent) setLoading(true)
      const qs = new URLSearchParams()
      if (search) qs.set('search', search)
      if (manual) qs.set('refresh', '1')
      const query = qs.toString()
      const d = await api<any>(`/broker-advice/cards${query ? `?${query}` : ''}`)
      if (seq !== requestSeq.current) return
      if (d && (d.Status || d.status)) {
        const list: StockAdvice[] = Array.isArray(d.data) ? d.data : []
        const c = d.counts || {}
        const prevRev = lastRevisionRef.current
        const nextRev = Number(d.revision || 0)
        const stamp = String(d.data_updated_at || d.fetched_at || '')
        setItems(list)
        setCounts({
          ALL: Number(c.ALL ?? list.length) || 0,
          BUY: Number(c.BUY ?? 0) || 0,
          SELL: Number(c.SELL ?? 0) || 0,
          HOLD: Number(c.HOLD ?? 0) || 0,
        })
        setDataUpdatedAt(stamp)
        setLastCheckedAt(String(d.last_checked_at || d.fetched_at || ''))
        setRevision(nextRev)
        if (nextRev > 0) {
          if (prevRev > 0 && nextRev > prevRev) {
            setUpdateNotice(`New stock data updated at ${stamp}`)
          }
          lastRevisionRef.current = nextRev
        }
        setSource(String(d.source || ''))
        setWarning(String(d.warning || ''))
        setError('')
        if (manual) {
          if (d.stale) toast('Showing cached Broker Advice data', 'warn')
          else if (prevRev > 0 && nextRev > prevRev) toast(`New stock data updated at ${stamp}`, 'success')
          else toast('Broker Advice checked — data is current', 'success')
        }
      } else {
        const msg = String((d && d.message) || 'Unable to load Broker Advice data')
        if (manual && !silent) toast(msg, 'error')
        setError(msg)
      }
      setLoading(false)
      setRefreshing(false)
    },
    [search],
  )

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim())
      setPage(1)
    }, 500)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  useEffect(() => {
    void load(false)
  }, [load])

  // Auto-update: backend checks upstream with ETag every ~60s and bumps revision
  // only when stock consensus data actually changed. This page polls the small
  // local status endpoint and silently reloads the list when revision increases.
  useEffect(() => {
    let cancelled = false
    const pollStatus = async () => {
      const st = await api<any>('/broker-advice/status')
      if (cancelled || !st || !(st.Status || st.status)) return
      const incoming = Number(st.revision || 0)
      const current = lastRevisionRef.current
      setLastCheckedAt(String(st.last_checked_at || ''))
      if (incoming > current) {
        await load(false, true)
        if (!cancelled) {
          const stamp = String(st.data_updated_at || st.fetched_at || '')
          if (stamp) setUpdateNotice(`New stock data updated at ${stamp}`)
        }
      } else {
        if (st.warning) setWarning(String(st.warning))
      }
    }
    const timer = window.setInterval(() => void pollStatus(), BROKER_ADVICE_POLL_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [load])

  useEffect(() => {
    if (selectedId && !items.some((x) => x.company_id === selectedId)) setSelectedId(null)
  }, [items, selectedId])

  const filtered = useMemo(() => {
    const list = items.filter((x) => category === 'ALL' || String(x.category || '').toUpperCase() === category)
    return list.sort((a, b) => {
      const ad = new Date(a.recommendations?.[0]?.date || 0).getTime()
      const bd = new Date(b.recommendations?.[0]?.date || 0).getTime()
      return bd - ad
    })
  }, [items, category])

  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  useEffect(() => {
    if (page > totalPages) setPage(totalPages)
  }, [page, totalPages])
  const start = (page - 1) * pageSize
  const pageRows = filtered.slice(start, start + pageSize)

  const selectedStock = useMemo(() => items.find((x) => x.company_id === selectedId) || null, [items, selectedId])
  const modalRecs = useMemo(() => sortedRecs(selectedStock?.recommendations || []), [selectedStock])
  const modalCounts = useMemo(() => recCounts(modalRecs), [modalRecs])
  const modalFiltered = useMemo(() => {
    const q = brokerQuery.trim().toLowerCase()
    return modalRecs.filter((r) => {
      const broker = String(r.broker || '').toLowerCase()
      const call = String(r.call || '').toLowerCase()
      const matchesSearch = !q || broker.includes(q) || call.includes(q)
      const matchesCat = brokerCat === 'ALL' || callBucket(r.call) === brokerCat
      return matchesSearch && matchesCat
    })
  }, [modalRecs, brokerQuery, brokerCat])
  const modalTotalPages = Math.max(1, Math.ceil(modalFiltered.length / brokerPageSize))
  useEffect(() => {
    if (brokerPage > modalTotalPages) setBrokerPage(modalTotalPages)
  }, [brokerPage, modalTotalPages])
  const modalStart = (brokerPage - 1) * brokerPageSize
  const modalRows = modalFiltered.slice(modalStart, modalStart + brokerPageSize)

  const openStock = (stock: StockAdvice) => {
    setSelectedId(stock.company_id)
    setBrokerQuery('')
    setBrokerCat('ALL')
    setBrokerPage(1)
  }

  const exportModalCsv = () => {
    if (!selectedStock) return
    const header = ['Date', 'Time', 'Broker', 'Call', 'LTP', 'Target Price', 'Price at Reco', 'Upside (%)', 'Change since Reco (%)']
    const rows = modalRecs.map((r) => [
      r.date || '',
      r.time || '',
      r.broker || '',
      r.call || '',
      r.current_price ?? '',
      r.target ?? '',
      r.price_at_reco ?? '',
      r.upside ?? '',
      r.change_at_reco ?? '',
    ])
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n')
    downloadTextFile(`recommendations_${selectedStock.symbol}.csv`, csv)
    toast('Recommendations exported', 'success')
  }

  const headerActions = (
    <>
      <Badge variant="blue" title={source || 'Trendlyne broker-consensus feed'}>Trendlyne feed</Badge>
      <Badge variant="green" title={`Auto-update ON · backend poll ${BROKER_ADVICE_POLL_MS / 1000}s · revision ${revision}`}>
        <span className="inline-block size-1.5 rounded-full bg-emerald-500" /> Auto-update ON
      </Badge>
      {dataUpdatedAt && (
        <span className="inline-flex rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300">
          New data updated: {dataUpdatedAt}
        </span>
      )}
      {lastCheckedAt && (
        <span className="inline text-[11px] text-muted" title={lastCheckedAt}>
          Last checked: {lastCheckedAt.slice(11, 19) || lastCheckedAt}
        </span>
      )}
      <Button variant="outline" size="sm" onClick={() => void load(true)} disabled={refreshing}>
        <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} /> Refresh
      </Button>
    </>
  )

  return (
    <>
      <PageHeader
        title="Broker Advice"
        crumb="Broker Advice"
        sub="Trendlyne broker consensus — analyst calls, targets and upside across the stock universe · updates automatically when upstream data changes"
        actions={headerActions}
      />

      {updateNotice && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[12px] font-bold text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200">
          <span className="flex items-center gap-2">
            <span className="inline-block size-2 rounded-full bg-emerald-500 animate-pulse" />
            {updateNotice}. The stock list has been refreshed automatically.
          </span>
          <button
            type="button"
            onClick={() => setUpdateNotice('')}
            className="cursor-pointer rounded-md border border-emerald-300 px-2 py-1 text-[10.5px] font-extrabold uppercase tracking-wide text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-400/30 dark:text-emerald-200 dark:hover:bg-emerald-400/15"
          >
            Dismiss
          </button>
        </div>
      )}

      {warning && (
        <div className="mb-3.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] font-semibold text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
          {warning}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-[14px] border border-line bg-card p-12 text-[12.5px] text-muted shadow-card">
          <Loader2 className="size-4 animate-spin" /> Loading Broker Advice…
        </div>
      ) : error && items.length === 0 ? (
        <div className="rounded-[14px] border border-line bg-card shadow-card">
          <EmptyState
            title="Unable to load Broker Advice"
            sub={error}
            action={<Button variant="teal" size="sm" onClick={() => void load(true)}><RefreshCw className="size-3.5" /> Try Again</Button>}
          />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-[14px] border border-line bg-card shadow-card">
          <EmptyState
            title="No recommendation data available"
            sub="The broker-consensus feed returned no stocks for this search."
          />
        </div>
      ) : (
        <>
          {/* Search + category pills + view switch */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-card p-3 shadow-card">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
              <div className="relative w-full max-w-[270px] flex-none">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      setSearch(searchInput.trim())
                      setPage(1)
                    }
                  }}
                  placeholder="Search by Symbol..."
                  className="h-[37px] w-full rounded-lg border border-field bg-fieldbg py-2 pl-9 pr-3 text-[12.5px] text-ink outline-none transition placeholder:text-muted/75 focus:border-teal focus:ring-[3px] focus:ring-teal/15"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {CATEGORY_TABS.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setCategory(cat)
                      setPage(1)
                    }}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-[12px] font-extrabold uppercase tracking-[.2px] transition',
                      category === cat
                        ? 'border-blue bg-blue/10 text-blue'
                        : 'border-line bg-card text-muted hover:border-blue/40 hover:text-ink2',
                    )}
                  >
                    {cat}
                    <span className="rounded-full bg-blue px-2 py-0.5 text-[10.5px] font-extrabold text-white">
                      {counts[cat]}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setView((v) => (v === 'grid' ? 'table' : 'grid'))
                setPage(1)
              }}
            >
              {view === 'grid' ? <Table2 className="size-3.5 text-blue" /> : <Grid3X3 className="size-3.5 text-blue" />}
              {view === 'grid' ? 'Table View' : 'Grid View'}
            </Button>
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-[14px] border border-line bg-card shadow-card">
              <EmptyState title={`No stocks found in ${category} category`} sub="Try another category or search symbol." />
            </div>
          ) : view === 'table' ? (
            <TableWrap className="border-line bg-card">
              <Table className="min-w-[1020px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>Company</TH>
                    <TH>Consensus</TH>
                    <TH>Latest Call</TH>
                    <TH className="text-right">Avg Target</TH>
                    <TH className="text-right">Avg Upside</TH>
                    <TH className="text-center">Action</TH>
                  </TR>
                </THead>
                <TBody>
                  {pageRows.map((stock) => {
                    const recs = sortedRecs(stock.recommendations || [])
                    const latest = recs[0]
                    const c = recCounts(recs)
                    const brokers = uniqueBrokers(recs)
                    return (
                      <TR key={stock.company_id}>
                        <TD>
                          <div className="flex items-center gap-3">
                            <StockLogo
                              stock={stock}
                              size={40}
                              onClick={() => stock.logo && setLogoPreview({ src: stock.logo, alt: companyLabel(stock.company_name) })}
                            />
                            <div className="min-w-0">
                              <div className="font-extrabold text-ink">{stock.symbol}</div>
                              <div className="max-w-[190px] truncate text-[11px] capitalize text-muted">{companyLabel(stock.company_name)}</div>
                            </div>
                          </div>
                        </TD>
                        <TD>
                          <div className="mb-1 flex items-center gap-2">
                            <ConsensusLabel call={stock.category} />
                            <span className="text-[11px] text-muted">{brokers} brokers</span>
                          </div>
                          <div className="text-[11px] text-muted">
                            <b className="text-emerald-600 dark:text-emerald-400">{c.BUY}</b> Buy ·{' '}
                            <b className="text-amber-600 dark:text-amber-400">{c.HOLD}</b> Hold ·{' '}
                            <b className="text-rose-600 dark:text-rose-400">{c.SELL}</b> Sell
                          </div>
                        </TD>
                        <TD>
                          {latest ? (
                            <div className="flex items-center gap-2">
                              <BrokerAvatar broker={latest.broker} size={32} />
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-semibold text-ink2">
                                  <span>{latest.broker}</span>
                                  <ConsensusLabel call={latest.call} className="text-[10.5px]" />
                                </div>
                                <div className="text-[11px] text-muted">
                                  {fmtDate(latest.date)} · {relativeDays(latest.date)}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <span className="text-muted">N/A</span>
                          )}
                        </TD>
                        <TD className="text-right font-extrabold text-ink">{fmtPrice(stock.avg_target)}</TD>
                        <TD className={cn('text-right font-extrabold', pnlClass(stock.avg_buy_upside))}>
                          {fmtUpside(stock.avg_buy_upside)}
                        </TD>
                        <TD className="text-center">
                          <Button variant="primary" size="sm" onClick={() => openStock(stock)}>
                            View {recs.length} Recos
                          </Button>
                        </TD>
                      </TR>
                    )
                  })}
                </TBody>
              </Table>
            </TableWrap>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {pageRows.map((stock) => {
                const recs = sortedRecs(stock.recommendations || [])
                const latest = recs[0]
                const brokers = uniqueBrokers(recs)
                return (
                  <article
                    key={stock.company_id}
                    className="flex h-full flex-col gap-3 rounded-2xl border border-line bg-card p-4 shadow-card transition hover:border-blue/35 hover:shadow-float"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <StockLogo
                          stock={stock}
                          size={48}
                          onClick={() => stock.logo && setLogoPreview({ src: stock.logo, alt: companyLabel(stock.company_name) })}
                        />
                        <div className="min-w-0">
                          <div className="text-[16px] font-extrabold text-ink">{stock.symbol}</div>
                          <div className="max-w-[170px] truncate text-[11.5px] capitalize text-muted" title={companyLabel(stock.company_name)}>
                            {companyLabel(stock.company_name)}
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-[10.5px] text-muted">Consensus</div>
                        <span className={cn('mt-1 inline-flex rounded-md border px-2 py-1 text-[10.5px] font-extrabold uppercase tracking-[.4px]', categoryClasses(stock.category))}>
                          {stock.category || 'N/A'}
                        </span>
                      </div>
                    </div>

                    <div>
                      <div className="mb-2 flex items-center justify-between text-[11.5px]">
                        <span className="text-muted">Broker consensus</span>
                        <span className="font-semibold text-ink2">{recs.length} calls · {brokers} brokers</span>
                      </div>
                      <ConsensusBar recs={recs} />
                    </div>

                    {latest && (
                      <div className="rounded-xl border border-dashed border-field px-3 py-2.5">
                        <div className="mb-2 text-[10.5px] font-semibold text-muted">Latest call</div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <BrokerAvatar broker={latest.broker} size={32} />
                            <div className="min-w-0">
                              <div className="truncate text-[12.3px] font-semibold text-ink2">{latest.broker}</div>
                              <div className="text-[10.5px] text-muted">
                                {fmtDate(latest.date)} · {relativeDays(latest.date)}
                              </div>
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <ConsensusLabel call={latest.call} />
                            {latest.target ? (
                              <div className="mt-1 text-[12px] font-extrabold text-ink">Target {fmtPrice(latest.target)}</div>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="flex rounded-xl bg-soft py-2.5">
                      <MiniStat label="Avg Target" value={fmtPrice(stock.avg_target)} />
                      <div className="my-1 w-px bg-line" />
                      <MiniStat label="Avg Upside" value={fmtUpside(stock.avg_buy_upside)} valueClass={pnlClass(stock.avg_buy_upside)} />
                    </div>

                    <Button variant="primary" className="mt-auto w-full rounded-xl py-2.5" onClick={() => openStock(stock)}>
                      <span>View all {recs.length} calls</span>
                      <ArrowRight className="size-3.5" />
                    </Button>
                  </article>
                )
              })}
            </div>
          )}

          {/* Pagination footer */}
          {filtered.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-card px-3 py-3 shadow-card">
              <div className="text-[12px] text-muted">
                Showing <b className="text-ink2">{total > 0 ? start + 1 : 0}</b> to{' '}
                <b className="text-ink2">{Math.min(start + pageSize, total)}</b> of <b className="text-ink2">{total}</b> entries
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Pagination page={page} totalPages={totalPages} setPage={setPage} />
                <div className="flex items-center gap-2">
                  <span className="whitespace-nowrap text-[12px] text-muted">Rows per page:</span>
                  <NativeSelect
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value))
                      setPage(1)
                    }}
                    className="h-8 w-[74px] rounded-lg bg-card text-[12px]"
                  >
                    {[6, 12, 24, 48].map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* All-calls modal */}
      <Modal
        open={!!selectedStock}
        onClose={() => setSelectedId(null)}
        size="xl"
        title={
          selectedStock ? (
            <span className="flex items-center gap-2.5">
              <StockLogo
                stock={selectedStock}
                size={40}
                onClick={() => selectedStock.logo && setLogoPreview({ src: selectedStock.logo, alt: companyLabel(selectedStock.company_name) })}
              />
              <span className="flex flex-col leading-tight">
                <span>{selectedStock.symbol}</span>
                <span className="text-[11px] font-medium capitalize text-muted">{companyLabel(selectedStock.company_name)}</span>
              </span>
            </span>
          ) : 'Broker Calls'
        }
        bodyClassName="p-0"
      >
        {selectedStock && (
          <>
            <div className="border-b border-line bg-soft/60 p-4">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="lg:col-span-5">
                  <div className="mb-2 flex items-center justify-between text-[12px]">
                    <span className="text-muted">Who recommended what</span>
                    <span className="font-semibold text-ink2">
                      {modalRecs.length} calls · {uniqueBrokers(modalRecs)} brokers
                    </span>
                  </div>
                  <ConsensusBar recs={modalRecs} />
                </div>
                <div className="lg:col-span-7">
                  <div className="flex flex-wrap rounded-xl border border-line bg-card py-2">
                    <MiniStat label="Consensus" value={selectedStock.category || 'N/A'} valueClass={callTextClass(selectedStock.category)} />
                    <div className="my-1 w-px bg-line" />
                    <MiniStat label="Avg Target" value={fmtPrice(selectedStock.avg_target)} />
                    <div className="my-1 w-px bg-line" />
                    <MiniStat label="Avg Upside" value={fmtUpside(selectedStock.avg_buy_upside)} valueClass={pnlClass(selectedStock.avg_buy_upside)} />
                    <div className="my-1 w-px bg-line" />
                    <MiniStat label="Latest" value={relativeDays(modalRecs[0]?.date) || 'N/A'} />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-card p-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-[220px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
                  <input
                    type="text"
                    aria-label="Search broker"
                    value={brokerQuery}
                    onChange={(e) => {
                      setBrokerQuery(e.target.value)
                      setBrokerPage(1)
                    }}
                    placeholder="Search broker..."
                    className="h-[35px] w-full rounded-lg border border-field bg-fieldbg py-2 pl-8 pr-8 text-[12.5px] text-ink outline-none placeholder:text-muted/75 focus:border-teal focus:ring-[3px] focus:ring-teal/15"
                  />
                  {brokerQuery && (
                    <button
                      type="button"
                      aria-label="Clear broker search"
                      title="Clear search"
                      onClick={() => {
                        setBrokerQuery('')
                        setBrokerPage(1)
                      }}
                      className="absolute right-2 top-1/2 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-soft text-[14px] font-bold text-muted transition hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-400/15"
                    >
                      ×
                    </button>
                  )}
                </div>
                {brokerQuery.trim() && (
                  <span className="rounded-full border border-teal/25 bg-teal/5 px-2 py-1 text-[10.5px] font-bold text-teal-d">
                    {modalFiltered.length} match{modalFiltered.length === 1 ? '' : 'es'}
                  </span>
                )}
                {RECO_TABS.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setBrokerCat(cat)
                      setBrokerPage(1)
                    }}
                    className={cn(
                      'cursor-pointer rounded-full border px-3 py-1.5 text-[11px] font-extrabold uppercase transition',
                      brokerCat === cat
                        ? 'border-blue bg-blue/10 text-blue'
                        : 'border-line bg-card text-muted hover:border-blue/40 hover:text-ink2',
                    )}
                  >
                    {cat} {cat === 'ALL' ? modalRecs.length : modalCounts[cat]}
                  </button>
                ))}
              </div>
              <Button variant="outline" size="sm" onClick={exportModalCsv}>
                <Download className="size-3.5 text-blue" /> Export CSV
              </Button>
            </div>

            <div className="max-h-[46vh] overflow-y-auto bg-soft/35 p-4">
              {modalRows.length === 0 ? (
                <EmptyState title="No recommendations found." sub="Try changing the broker search or call filter." />
              ) : (
                <div className="relative space-y-3.5 pl-6">
                  <div className="absolute bottom-2 left-[7px] top-2 w-0.5 bg-line" />
                  {modalRows.map((rec, i) => (
                    <div key={`${rec.broker}-${rec.date}-${i}`} className="relative">
                      <span className="absolute -left-[23px] top-5 size-3.5 rounded-full border-[3px] border-blue bg-card" />
                      <div className="rounded-xl border border-line bg-card p-3 shadow-card">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-3">
                            <BrokerAvatar broker={rec.broker} size={38} />
                            <div>
                              <div className="text-[13px] font-extrabold text-ink">{rec.broker}</div>
                              <div className="text-[11px] text-muted">
                                {fmtDate(rec.date)}
                                {rec.time ? ` · ${rec.time}` : ''}
                                <span className="ml-2 font-semibold">({relativeDays(rec.date)})</span>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[10.5px] text-muted">#{modalStart + i + 1}</span>
                            <ConsensusLabel call={rec.call} />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-line bg-soft/70 md:grid-cols-4">
                          <div className="border-b border-r border-line px-3 py-2.5 md:border-b-0">
                            <div className="text-[10.5px] text-muted">Price at reco</div>
                            <div className="mt-0.5 text-[13px] font-extrabold text-ink">{fmtPrice(rec.price_at_reco)}</div>
                          </div>
                          <div className="border-b border-line px-3 py-2.5 md:border-b-0 md:border-r">
                            <div className="text-[10.5px] text-muted">Target price</div>
                            <div className="mt-0.5 text-[13px] font-extrabold text-ink">{fmtPrice(rec.target)}</div>
                          </div>
                          <div className="border-r border-line px-3 py-2.5">
                            <div className="text-[10.5px] text-muted">
                              Upside {rec.upside_status ? `(${rec.upside_status})` : ''}
                            </div>
                            <div className={cn('mt-0.5 text-[13px] font-extrabold', pnlClass(rec.upside))}>
                              {fmtUpside(rec.upside)}{' '}
                              {rec.upside !== null && rec.upside !== undefined && (
                                <span>{Number(rec.upside) >= 0 ? '▲' : '▼'}</span>
                              )}
                            </div>
                          </div>
                          <div className="px-3 py-2.5">
                            <div className="text-[10.5px] text-muted">Change since reco · LTP {fmtPrice(rec.current_price)}</div>
                            <div className={cn('mt-0.5 text-[13px] font-extrabold', pnlClass(rec.change_at_reco))}>
                              {rec.change_at_reco !== null && rec.change_at_reco !== undefined ? (
                                <>
                                  {Number(rec.change_at_reco) >= 0 ? '+' : ''}
                                  {rec.change_at_reco}% {Number(rec.change_at_reco) >= 0 ? '▲' : '▼'}
                                </>
                              ) : 'N/A'}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-card px-3 py-3">
              <div className="text-[11.5px] text-muted">
                Showing <b className="text-ink2">{modalFiltered.length > 0 ? modalStart + 1 : 0}</b> to{' '}
                <b className="text-ink2">{Math.min(modalStart + brokerPageSize, modalFiltered.length)}</b> of{' '}
                <b className="text-ink2">{modalFiltered.length}</b> entries
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Pagination page={brokerPage} totalPages={modalTotalPages} setPage={setBrokerPage} />
                <div className="flex items-center gap-2">
                  <span className="whitespace-nowrap text-[11.5px] text-muted">Rows per page:</span>
                  <NativeSelect
                    value={brokerPageSize}
                    onChange={(e) => {
                      setBrokerPageSize(Number(e.target.value))
                      setBrokerPage(1)
                    }}
                    className="h-8 w-[68px] rounded-lg bg-card text-[12px]"
                  >
                    {[5, 10, 20, 50].map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
            </div>
          </>
        )}
      </Modal>

      {/* Logo preview */}
      <Modal
        open={!!logoPreview}
        onClose={() => setLogoPreview(null)}
        size="sm"
        title={logoPreview?.alt || 'Company logo'}
      >
        {logoPreview && (
          <div className="flex flex-col items-center gap-3 py-4">
            <img src={logoPreview.src} alt={logoPreview.alt} className="max-h-[240px] max-w-[240px] rounded-2xl object-contain shadow-card" />
            <div className="text-center text-[12.5px] font-semibold capitalize text-muted">{logoPreview.alt}</div>
          </div>
        )}
      </Modal>
    </>
  )
}
