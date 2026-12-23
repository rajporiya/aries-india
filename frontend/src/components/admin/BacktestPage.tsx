import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  BarChart3,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Play,
  RotateCcw,
  Save,
  Settings,
  TrendingUp,
} from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtMoney, fmtNum, pnlCls, shortDT } from '@/lib/utils'
import { downloadTextFile, rowsToCsv } from '@/lib/utils'
import { exportPng, exportReportFile } from '@/lib/export'
import { confirmDialog, toast } from '@/stores/ui'
import { PageHeader, EmptyState } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, SearchInput, TagChip } from '@/components/shared/Primitives'
import { AreaChart, MonthlyBars } from '@/components/shared/Charts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { PillTabs } from '@/components/ui/tabs'

/* ==========================================================================
   Backtest + Strategy Forge
   ========================================================================== */

const BT_TEMPLATES: Array<[string, number, number]> = [
  ['ShortStraddle', 20, 60],
  ['LongStraddle', 30, 120],
  ['ShortStrangle', 20, 60],
  ['LongStrangle', 30, 120],
  ['ShortIronCondor', 25, 50],
  ['LongIronCondor', 25, 50],
  ['ShortIronButterfly', 25, 50],
  ['LongIronButterfly', 25, 50],
  ['BullCallSpread', 25, 50],
  ['BullPutSpread', 25, 50],
  ['BearCallSpread', 25, 50],
  ['BearPutSpread', 25, 50],
  ['CalendarSpreadCall', 20, 50],
  ['CalendarSpreadPut', 20, 50],
  ['CallRatioSpread', 30, 80],
  ['PutRatioSpread', 30, 80],
  ['BullCallLadder', 25, 50],
  ['BearPutLadder', 25, 50],
]

const BT_SYMBOLS = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'SENSEX', 'RELIANCE', 'HDFCBANK', 'TCS', 'INFY', 'ICICIBANK', 'SBIN']

const BT_DEFAULT_CONFIG: Record<string, any> = {
  strategy: 'ShortStraddle',
  symbol: 'NIFTY',
  from_date: '2026-07-01',
  to_date: '2026-12-01',
  entry_time: '09:20',
  exit_time: '15:15',
  sl_type: 'pct',
  target_type: 'pct',
  sl_val: 20,
  target_val: 60,
  sl_points: 30,
  target_points: 60,
  sl_pct: 20,
  target_pct: 60,
  lotsize: 65,
  lot: 1,
  capital: 100000,
  strike_type: 'Depth_of_Strike',
  depth_of_strike: 1,
  deep_strike: 2,
  expiry_type: 'weekly',
  time_origin: 'Weekly',
  target_type_mode: 'Premium Addition',
  trade_count: 1,
}

type BtTab = 'new' | 'jobs' | 'saved' | 'presets'
type TradeFilter = 'ALL' | 'WIN' | 'LOSS'

function btNormalizeConfig(cfg?: any): Record<string, any> {
  const c = { ...BT_DEFAULT_CONFIG, ...(cfg || {}) }
  const slType = c.sl_type === 'points' ? 'points' : 'pct'
  const tgType = c.target_type === 'points' ? 'points' : 'pct'
  return {
    ...c,
    sl_type: slType,
    target_type: tgType,
    sl_val: slType === 'points' ? Number(c.sl_points ?? 30) : Number(c.sl_pct ?? 20),
    target_val: tgType === 'points' ? Number(c.target_points ?? 60) : Number(c.target_pct ?? 60),
  }
}

function btTemplateLabel(name: string): string {
  return String(name || '').replace(/([A-Z])/g, ' $1').trim()
}

function btConfigFromState(c: Record<string, any>): Record<string, any> {
  const prev = BT_DEFAULT_CONFIG
  const slType = c.sl_type === 'points' ? 'points' : 'pct'
  const tgType = c.target_type === 'points' ? 'points' : 'pct'
  const num = (v: any, fb = 0) => {
    const n = Number(v)
    return Number.isFinite(n) ? n : fb
  }
  const slVal = num(c.sl_val)
  const tgVal = num(c.target_val)
  return {
    ...c,
    strategy: c.strategy,
    symbol: c.symbol,
    from_date: c.from_date,
    to_date: c.to_date,
    entry_time: c.entry_time,
    exit_time: c.exit_time,
    sl_type: slType,
    target_type: tgType,
    sl_val: slVal,
    target_val: tgVal,
    sl_points: slType === 'points' ? slVal : num(c.sl_points, Number(prev.sl_points ?? 30)),
    sl_pct: slType === 'pct' ? slVal : num(c.sl_pct, Number(prev.sl_pct ?? 20)),
    target_points: tgType === 'points' ? tgVal : num(c.target_points, Number(prev.target_points ?? 60)),
    target_pct: tgType === 'pct' ? tgVal : num(c.target_pct, Number(prev.target_pct ?? 60)),
    lotsize: num(c.lotsize),
    lot: num(c.lot),
    capital: num(c.capital),
    strike_type: c.strike_type,
    depth_of_strike: num(c.depth_of_strike),
    deep_strike: num(c.deep_strike),
    expiry_type: c.expiry_type,
    time_origin: c.time_origin,
    target_type_mode: c.target_type_mode,
    trade_count: num(c.trade_count),
  }
}

function slLabelOf(c: any): string {
  return c && c.sl_type === 'points' ? `${c.sl_points} pts` : `${c?.sl_pct ?? 0}%`
}

function tgLabelOf(c: any): string {
  return c && c.target_type === 'points' ? `${c.target_points} pts` : `${c?.target_pct ?? 0}%`
}

function NumInput({
  value,
  onChange,
  step,
  min,
}: {
  value: any
  onChange: (v: string) => void
  step?: string
  min?: string
}) {
  return <Input type="number" step={step} min={min} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
}

function Panel({
  title,
  sub,
  right,
  children,
  className,
}: {
  title: string
  sub?: string
  right?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card', className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-extrabold text-ink">
          {title} {sub && <span className="text-[11.5px] font-medium text-muted">{sub}</span>}
        </div>
        {right}
      </div>
      {children}
    </div>
  )
}

export function BacktestPage() {
  const [tab, setTab] = useState<BtTab>('new')
  const [config, setConfig] = useState<Record<string, any>>(() => btNormalizeConfig({}))
  const [result, setResult] = useState<any>(null)
  const [meta, setMeta] = useState<{ id: number | string | null; saved_name: string | null; created_at: string | null }>({
    id: null,
    saved_name: null,
    created_at: null,
  })
  const [jobs, setJobs] = useState<any[]>([])
  const [saved, setSaved] = useState<any[]>([])
  const [strategies, setStrategies] = useState<any[]>([])
  const [tradeFilter, setTradeFilter] = useState<TradeFilter>('ALL')
  const [tradeSearch, setTradeSearch] = useState('')
  const [running, setRunning] = useState(false)

  const [saveOpen, setSaveOpen] = useState(false)
  const [saveId, setSaveId] = useState<number | string | null>(null)
  const [saveName, setSaveName] = useState('')
  const [savingResult, setSavingResult] = useState(false)

  const [presetOpen, setPresetOpen] = useState(false)
  const [presetName, setPresetName] = useState('')
  const [presetCfg, setPresetCfg] = useState<Record<string, any> | null>(null)
  const [savingPreset, setSavingPreset] = useState(false)

  const mountedRef = useRef(true)
  const reportRef = useRef<HTMLDivElement | null>(null)
  const scrollTimer = useRef<number | null>(null)

  const loadLists = useCallback(async () => {
    const [j, s, p] = await Promise.all([api('/backtest/jobs'), api('/backtest/saved'), api('/backtest/strategies')])
    if (!mountedRef.current) return
    setJobs((j && j.Data) || [])
    setSaved((s && s.Data) || [])
    setStrategies((p && p.Data) || [])
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void loadLists()
    return () => {
      mountedRef.current = false
      if (scrollTimer.current) window.clearTimeout(scrollTimer.current)
    }
  }, [loadLists])

  const setCfg = (patch: Record<string, any>) => setConfig((c) => ({ ...c, ...patch }))

  const onTemplateChange = (name: string) => {
    const t = BT_TEMPLATES.find((x) => x[0] === name)
    setConfig((c) => ({
      ...c,
      strategy: name,
      sl_type: 'pct',
      target_type: 'pct',
      sl_val: t ? t[1] : c.sl_val,
      target_val: t ? t[2] : c.target_val,
      sl_pct: t ? t[1] : c.sl_pct,
      target_pct: t ? t[2] : c.target_pct,
    }))
  }

  const resetConfig = () => {
    setConfig(btNormalizeConfig({}))
    setResult(null)
    setMeta({ id: null, saved_name: null, created_at: null })
    setTradeFilter('ALL')
    setTradeSearch('')
    toast('Backtest configuration reset to defaults', 'success')
  }

  const runBacktest = async (cfgOverride?: Record<string, any>) => {
    if (running) return
    const baseCfg = cfgOverride ? btNormalizeConfig(cfgOverride) : config
    const cfg = btConfigFromState(baseCfg)
    if (cfgOverride) setConfig(baseCfg)
    setRunning(true)
    try {
      const d = await api('/backtest/run', 'POST', cfg)
      if (!mountedRef.current) return
      if (d && d.Status) {
        setResult(d.result)
        setMeta({ id: d.backtest_id, saved_name: null, created_at: null })
        setTradeFilter('ALL')
        setTradeSearch('')
        const s = (d.result && d.result.summary) || {}
        toast(`Backtest completed — ${s.total_trades || 0} trades · Net ${fmtMoney(s.net_profit || 0)}`, 'success')
        await loadLists()
      } else {
        toast((d && d.message) || 'Backtest failed', 'error')
      }
    } finally {
      if (mountedRef.current) setRunning(false)
    }
  }

  const viewResult = async (id: number | string) => {
    const d = await api('/backtest/results/' + id)
    if (!mountedRef.current) return
    if (!d || !d.Status) {
      toast((d && d.message) || 'Unable to load result', 'error')
      return
    }
    setResult(d.result || {})
    setMeta({ id: d.backtest_id || id, saved_name: d.saved_name || null, created_at: d.created_at || null })
    if (d.config) setConfig(btNormalizeConfig(d.config))
    setTradeFilter('ALL')
    setTradeSearch('')
    setTab('new')
    if (scrollTimer.current) window.clearTimeout(scrollTimer.current)
    scrollTimer.current = window.setTimeout(() => {
      scrollTimer.current = null
      reportRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 90)
  }

  const openSaveModal = (id: number | string) => {
    setSaveId(id)
    setSaveName('')
    setSaveOpen(true)
  }

  const submitSaveResult = async () => {
    const name = saveName.trim()
    if (!name) {
      toast('Please enter a result name', 'error')
      return
    }
    if (saveId == null || savingResult) return
    setSavingResult(true)
    const d = await api('/backtest/save', 'POST', { backtest_id: saveId, name })
    if (!mountedRef.current) return
    setSavingResult(false)
    if (d && d.Status) {
      toast(d.message || 'Result saved', 'success')
      setSaveOpen(false)
      if (meta.id != null && String(meta.id) === String(saveId)) setMeta((m) => ({ ...m, saved_name: name }))
      await loadLists()
    } else toast((d && d.message) || 'Failed to save', 'error')
  }

  const openPresetModal = (cfg?: Record<string, any>) => {
    setPresetCfg(btNormalizeConfig(cfg || btConfigFromState(config)))
    setPresetName('')
    setPresetOpen(true)
  }

  const submitSavePreset = async () => {
    const name = presetName.trim()
    if (!name) {
      toast('Please enter a preset name', 'error')
      return
    }
    if (savingPreset) return
    setSavingPreset(true)
    const d = await api('/backtest/strategies', 'POST', { name, config: presetCfg || btConfigFromState(config) })
    if (!mountedRef.current) return
    setSavingPreset(false)
    if (d && d.Status) {
      toast(d.message || 'Strategy saved to Strategy Forge', 'success')
      setPresetOpen(false)
      await loadLists()
      setTab('presets')
    } else toast((d && d.message) || 'Failed to save preset', 'error')
  }

  const loadConfig = (cfg: any) => {
    setConfig(btNormalizeConfig(cfg || {}))
    setTab('new')
  }

  const loadPreset = (st: any) => {
    loadConfig(st.backtest_config || {})
    toast('Preset loaded into the backtest form', 'success')
  }

  const runPreset = async (st: any) => {
    const cfg = btNormalizeConfig(st.backtest_config || {})
    setTab('new')
    await runBacktest(cfg)
  }

  const loadSavedCfg = (r: any) => {
    loadConfig(r.config || {})
    toast('Saved configuration loaded into the backtest form', 'success')
  }

  const deletePreset = (st: any) => {
    confirmDialog(
      'Delete strategy preset?',
      'This removes the saved Strategy Forge preset permanently.',
      async () => {
        const d = await api('/backtest/strategies/' + st.id, 'DELETE')
        if (d && d.Status) {
          toast(d.message || 'Preset deleted', 'success')
          await loadLists()
        } else toast((d && d.message) || 'Failed to delete', 'error')
      },
      'Delete Preset',
    )
  }

  /* ---- Exports ---- */
  const exportCsv = () => {
    if (!result) return
    const cfg = result.config || {}
    const qty = Number(cfg.lotsize || 0) * Number(cfg.lot || 1) * Number(cfg.trade_count || 1)
    const rows = (result.trades || []).map((t: any) => [
      t.date,
      t.symbol,
      t.strategy,
      t.direction,
      t.underlying_price,
      t.entry_price,
      t.exit_price,
      qty,
      t.pnl,
      t.pnl_pct,
      t.duration,
      t.reason,
    ])
    const csv = rowsToCsv(
      ['Date', 'Symbol', 'Strategy', 'Direction', 'Underlying', 'Entry', 'Exit', 'Qty', 'PnL', 'PnL %', 'Duration', 'Reason'],
      rows,
    )
    const filename = `Backtest_${cfg.strategy || 'Strategy'}_${cfg.symbol || 'NIFTY'}_${new Date().toISOString().slice(0, 10)}.csv`
    downloadTextFile(filename, csv)
    toast('Backtest CSV exported', 'success')
  }

  const exportFile = async (fmt: 'pdf' | 'xlsx') => {
    if (!result || !meta || meta.id == null) {
      toast('Run or open a saved backtest to export', 'warn')
      return
    }
    await exportReportFile({ type: 'backtest', format: fmt, backtest_id: Number(meta.id) }, `Backtest_${meta.id}.${fmt}`)
  }

  const exportPngReport = () => {
    if (!result) {
      toast('Run a backtest first', 'warn')
      return
    }
    const s = result.summary || {}
    const c = { ...(config || {}), ...(result.config || {}) }
    const lines: string[] = [
      '## Summary',
      `Strategy: ${c.strategy}    Symbol: ${c.symbol}    Period: ${c.from_date} → ${c.to_date}`,
      `Net Profit: Rs ${fmtNum(s.net_profit)}    ROI: ${Number(s.roi_pct || 0).toFixed(2)}%    Win Rate: ${Number(s.win_rate || 0).toFixed(1)}%    Trades: ${s.total_trades || 0}`,
      `Capital: Rs ${fmtNum(s.capital)}    Max Drawdown: Rs ${fmtNum(Math.abs(s.max_drawdown || 0))} (${Number(s.max_drawdown_pct || 0).toFixed(2)}%)    Sharpe: ${Number(s.sharpe_ratio || 0).toFixed(2)}    Calmar: ${Number(s.calmar_ratio || 0).toFixed(2)}`,
      `Benchmark ROI: ${Number(s.benchmark_roi_pct || 0).toFixed(2)}%    Data: ${result.data_note || result.data_source || 'simulated'}`,
      '',
      'Trade Log',
      ['#', 'Date', 'Symbol', 'Dir', 'Underlying', 'Entry', 'Exit', 'PnL', 'PnL %', 'Reason'].join(' | '),
      '-'.repeat(110),
    ]
    ;(result.trades || []).slice(0, 240).forEach((t: any, i: number) => {
      lines.push(
        [
          i + 1,
          t.date,
          t.symbol,
          t.direction,
          fmtNum(t.underlying_price),
          fmtNum(t.entry_price),
          fmtNum(t.exit_price),
          fmtNum(t.pnl),
          Number(t.pnl_pct || 0).toFixed(2) + '%',
          t.reason,
        ].join(' | '),
      )
    })
    if ((result.trades || []).length > 240) {
      lines.push(`... ${result.trades.length - 240} more trades (export PDF/Excel for the full log)`)
    }
    exportPng(
      `Backtest Report — ${c.strategy} ${c.symbol}`,
      `${c.from_date} → ${c.to_date} · Net ${fmtMoney(s.net_profit || 0)} · ROI ${Number(s.roi_pct || 0).toFixed(2)}%`,
      lines,
      `Backtest_${c.strategy}_${c.symbol}.png`,
    )
  }

  /* ---- Trade log filter ---- */
  const allTrades: any[] = (result && result.trades) || []
  const filteredTrades = useMemo(() => {
    const f = tradeFilter
    const q = tradeSearch.toLowerCase().trim()
    return ((result && result.trades) || []).filter((t: any) => {
      if (f === 'WIN' && !(Number(t.pnl) > 0)) return false
      if (f === 'LOSS' && !(Number(t.pnl) <= 0)) return false
      if (q && !`${t.date} ${t.symbol} ${t.direction} ${t.reason} ${t.pnl}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [result, tradeFilter, tradeSearch])

  const tpl = BT_TEMPLATES.find((t) => t[0] === config.strategy) || BT_TEMPLATES[0]

  /* ---- Report view ---- */
  const renderReport = () => {
    if (!result) return null
    const s = result.summary || {}
    const c = { ...(config || {}), ...(result.config || {}) }
    const metaBits = [
      c.strategy,
      c.symbol,
      `${c.from_date || ''} → ${c.to_date || ''}`,
      c.entry_time && c.exit_time ? `${String(c.entry_time).slice(0, 5)} – ${String(c.exit_time).slice(0, 5)}` : '',
    ]
      .filter(Boolean)
      .join(' · ')
    const realData = String(result.data_source || '').toLowerCase().startsWith('yahoo')
    const net = Number(s.net_profit || 0)
    return (
      <div ref={reportRef} className="rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5 text-sm font-extrabold text-ink">
            <TrendingUp className="size-4 text-teal" /> Backtest Report{' '}
            <span className="text-[11.5px] font-medium text-muted">{metaBits}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {meta.id != null && !meta.saved_name ? (
              <Button variant="teal" size="sm" onClick={() => openSaveModal(meta.id as number | string)}>
                <Save className="size-3.5" /> Save Result
              </Button>
            ) : meta.saved_name ? (
              <Badge variant="green">Saved: {meta.saved_name}</Badge>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => openPresetModal()}>
              <Settings className="size-3.5" /> Save to Strategy Forge
            </Button>
            <Button variant="outline" size="sm" onClick={exportCsv}>
              <Download className="size-3.5" /> CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => void exportFile('pdf')}>
              <FileText className="size-3.5" /> PDF
            </Button>
            <Button variant="outline" size="sm" onClick={() => void exportFile('xlsx')}>
              <FileSpreadsheet className="size-3.5" /> Excel
            </Button>
            <Button variant="outline" size="sm" onClick={exportPngReport}>
              <ImageIcon className="size-3.5" /> PNG
            </Button>
          </div>
        </div>

        {result.data_source && (
          <div
            className={cn(
              'mb-3 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px] font-semibold leading-relaxed',
              realData
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200'
                : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200',
            )}
          >
            {realData ? <BarChart3 className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
            {realData ? (
              <span>
                <b>Real historical data</b> · {result.data_note || result.data_source}
                {result.bars ? (
                  <>
                    {' '}
                    · <b>{result.bars}</b> sessions
                  </>
                ) : null}
              </span>
            ) : (
              <span>
                <b>{result.data_source}</b> — {result.data_note || 'deterministic simulator used'}
              </span>
            )}
          </div>
        )}

        <KpiGrid>
          <KpiCard
            label="Net Profit"
            value={fmtMoney(net)}
            sub={`Capital ${fmtMoney(s.capital || c.capital || 0)}`}
            tone={net >= 0 ? 'green' : 'red'}
          />
          <KpiCard
            label="ROI"
            value={Number(s.roi_pct || 0).toFixed(2) + '%'}
            sub={`Benchmark ${Number(s.benchmark_roi_pct || 0).toFixed(2)}%`}
            tone={Number(s.roi_pct || 0) >= 0 ? 'green' : 'red'}
          />
          <KpiCard label="Win Rate" value={Number(s.win_rate || 0).toFixed(1) + '%'} sub={`${s.total_trades || 0} trades`} tone="teal" />
          <KpiCard
            label="Max Drawdown"
            value={fmtMoney(-Math.abs(Number(s.max_drawdown || 0)))}
            sub={`${Number(s.max_drawdown_pct || 0).toFixed(2)}% from peak`}
            tone="indigo"
          />
          <KpiCard label="Sharpe Ratio" value={Number(s.sharpe_ratio || 0).toFixed(2)} sub="Annualised" tone="blue" />
          <KpiCard label="Calmar Ratio" value={Number(s.calmar_ratio || 0).toFixed(2)} sub="ROI / Max DD" tone="amber" />
          <KpiCard label="Avg Profit / Trade" value={fmtMoney(s.avg_profit_per_trade || 0)} sub="Per closed trade" />
          <KpiCard label="Volatility" value={Number(s.volatility || 0).toFixed(2) + '%'} sub="Annualised" />
        </KpiGrid>

        <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="min-w-0 rounded-xl border border-line2 bg-soft p-3.5">
            <div className="mb-1.5 text-[13px] font-extrabold text-ink">Equity Curve</div>
            <AreaChart points={result.equity_curve || []} color="#0d9488" />
          </div>
          <div className="min-w-0 rounded-xl border border-line2 bg-soft p-3.5">
            <div className="mb-1.5 text-[13px] font-extrabold text-ink">Drawdown</div>
            <AreaChart points={result.drawdown_curve || []} color="#e11d48" />
          </div>
        </div>

        <div className="mb-4 min-w-0 rounded-xl border border-line2 bg-soft p-3.5">
          <div className="mb-1.5 text-[13px] font-extrabold text-ink">Monthly P&amp;L</div>
          <div className="flex min-h-[150px] items-end gap-2.5 overflow-x-auto px-1 pt-2">
            <MonthlyBars items={result.monthly_data || []} />
          </div>
        </div>

        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-extrabold text-ink">
            Trade Log{' '}
            <span className="text-[11.5px] font-medium text-muted">
              {filteredTrades.length} of {allTrades.length} trades
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput
              value={tradeSearch}
              onChange={setTradeSearch}
              placeholder="Search trades…"
              className="max-w-[190px]"
              inputClassName="h-[30px]"
            />
            <PillTabs
              className="mb-0"
              size="sm"
              value={tradeFilter}
              onChange={(k) => setTradeFilter(k === 'WIN' ? 'WIN' : k === 'LOSS' ? 'LOSS' : 'ALL')}
              items={[
                { key: 'ALL', label: 'All' },
                { key: 'WIN', label: 'WIN' },
                { key: 'LOSS', label: 'LOSS' },
              ]}
            />
          </div>
        </div>
        <div className="max-h-[420px] overflow-auto rounded-[10px] border border-line">
          <Table className="min-w-[860px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>#</TH>
                <TH>DATE</TH>
                <TH>SYMBOL</TH>
                <TH>DIR</TH>
                <TH className="text-right">UNDERLYING</TH>
                <TH className="text-right">ENTRY</TH>
                <TH className="text-right">EXIT</TH>
                <TH className="text-right">PNL</TH>
                <TH className="text-right">PNL %</TH>
                <TH>REASON</TH>
              </TR>
            </THead>
            <TBody>
              {filteredTrades.length === 0 ? (
                <TR className="hover:bg-transparent">
                  <TD colSpan={10}>
                    <div className="py-8 text-center">
                      <div className="text-[13.5px] font-bold text-ink2">No trades match this filter</div>
                    </div>
                  </TD>
                </TR>
              ) : (
                filteredTrades.map((t: any, i: number) => (
                  <TR key={`${t.date}-${t.symbol}-${i}`}>
                    <TD>{i + 1}</TD>
                    <TD className="whitespace-nowrap">{t.date}</TD>
                    <TD>
                      <b className="text-ink">{t.symbol}</b>
                    </TD>
                    <TD>
                      <Badge variant={t.direction === 'BUY' ? 'green' : 'red'}>{t.direction}</Badge>
                    </TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(t.underlying_price)}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(t.entry_price)}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(t.exit_price)}</TD>
                    <TD className={cn('whitespace-nowrap text-right tabular-nums', pnlCls(t.pnl))}>{fmtMoney(t.pnl)}</TD>
                    <TD className={cn('whitespace-nowrap text-right tabular-nums', pnlCls(t.pnl_pct))}>
                      {Number(t.pnl_pct) >= 0 ? '+' : ''}
                      {Number(t.pnl_pct).toFixed(2)}%
                    </TD>
                    <TD>
                      <Badge variant={t.reason === 'TARGET' ? 'green' : t.reason === 'STOPLOSS' ? 'red' : 'gray'}>{t.reason}</Badge>
                    </TD>
                  </TR>
                ))
              )}
            </TBody>
          </Table>
        </div>
      </div>
    )
  }

  /* ---- Jobs tab ---- */
  const renderJobs = () => (
    <Panel title="Backtest Jobs" sub={`${jobs.length} run${jobs.length === 1 ? '' : 's'}`}>
      {jobs.length ? (
        <div className="overflow-auto">
          <Table className="min-w-[860px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>ID</TH>
                <TH>STRATEGY / PERIOD</TH>
                <TH>SYMBOL</TH>
                <TH>RUN BY</TH>
                <TH>STATUS</TH>
                <TH className="text-right">NET PNL</TH>
                <TH>SAVED AS</TH>
                <TH>ACTIONS</TH>
              </TR>
            </THead>
            <TBody>
              {jobs.map((j: any) => {
                const s = j.summary || {}
                const c = j.config || {}
                return (
                  <TR key={j.id}>
                    <TD>#{j.id}</TD>
                    <TD>
                      <b className="text-ink">{j.strategy_name}</b>
                      <div className="text-[11.5px] text-muted">
                        {c.from_date || ''} → {c.to_date || ''}
                      </div>
                    </TD>
                    <TD>{j.symbol}</TD>
                    <TD className="whitespace-nowrap">
                      {j.username}
                      <div className="text-[11.5px] text-muted">{shortDT(j.created_at)}</div>
                    </TD>
                    <TD>
                      <Badge variant={j.status === 'COMPLETED' ? 'green' : j.status === 'FAILED' ? 'red' : 'amber'}>{j.status}</Badge>
                    </TD>
                    <TD className={cn('whitespace-nowrap text-right tabular-nums', pnlCls(s.net_profit || 0))}>
                      {s.net_profit != null ? fmtMoney(s.net_profit) : '—'}
                      <div className="text-[11.5px] text-muted">{s.roi_pct != null ? Number(s.roi_pct).toFixed(2) + '% ROI' : ''}</div>
                    </TD>
                    <TD>{j.saved_name ? <Badge variant="teal">{j.saved_name}</Badge> : <span className="text-[11.5px] text-muted">—</span>}</TD>
                    <TD className="whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <Button variant="teal" size="xs" onClick={() => void viewResult(j.id)}>
                          View Report
                        </Button>
                        {!j.saved_name && (
                          <Button variant="outline" size="xs" onClick={() => openSaveModal(j.id)}>
                            Save
                          </Button>
                        )}
                      </div>
                    </TD>
                  </TR>
                )
              })}
            </TBody>
          </Table>
        </div>
      ) : (
        <EmptyState
          icon={<BarChart3 />}
          title="No backtest runs yet"
          sub="Configure a template on the New Backtest tab and click Run Backtest."
        />
      )}
    </Panel>
  )

  /* ---- Saved tab ---- */
  const renderSaved = () => (
    <Panel title="Saved Results" sub={`${saved.length} saved`}>
      {saved.length ? (
        <div className="overflow-auto">
          <Table className="min-w-[820px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>ID</TH>
                <TH>NAME</TH>
                <TH>STRATEGY / PERIOD</TH>
                <TH>SYMBOL</TH>
                <TH>SAVED AT</TH>
                <TH className="text-right">NET PNL</TH>
                <TH>ACTIONS</TH>
              </TR>
            </THead>
            <TBody>
              {saved.map((r: any) => {
                const s = r.summary || {}
                const c = r.config || {}
                return (
                  <TR key={r.id}>
                    <TD>#{r.id}</TD>
                    <TD>
                      <b className="text-ink">{r.name}</b>
                    </TD>
                    <TD>
                      {r.strategy_name}
                      <div className="text-[11.5px] text-muted">
                        {c.from_date || ''} → {c.to_date || ''}
                      </div>
                    </TD>
                    <TD>{r.symbol}</TD>
                    <TD className="whitespace-nowrap">{shortDT(r.saved_at || r.created_at)}</TD>
                    <TD className={cn('whitespace-nowrap text-right tabular-nums', pnlCls(s.net_profit || 0))}>
                      {s.net_profit != null ? fmtMoney(s.net_profit) : '—'}
                      <div className="text-[11.5px] text-muted">{s.roi_pct != null ? Number(s.roi_pct).toFixed(2) + '% ROI' : ''}</div>
                    </TD>
                    <TD className="whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <Button variant="teal" size="xs" onClick={() => void viewResult(r.id)}>
                          View Report
                        </Button>
                        <Button variant="outline" size="xs" onClick={() => loadSavedCfg(r)}>
                          Load Config
                        </Button>
                      </div>
                    </TD>
                  </TR>
                )
              })}
            </TBody>
          </Table>
        </div>
      ) : (
        <EmptyState icon={<Save />} title="No saved results yet" sub="Run a backtest, open its report and click Save Result." />
      )}
    </Panel>
  )

  /* ---- Presets tab ---- */
  const renderPresets = () => (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
        <div>
          <b className="text-[13.5px] text-ink">Strategy Forge Presets</b>
          <div className="mt-0.5 text-[11.5px] text-muted">
            Saved backtest configurations — load, run instantly, or delete. Presets are scoped to your account.
          </div>
        </div>
        <Button variant="teal" size="sm" onClick={() => openPresetModal()}>
          <Settings className="size-3.5" /> New Strategy Preset
        </Button>
      </div>
      {strategies.length ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {strategies.map((st: any) => {
            const c = st.backtest_config || {}
            const rules: string[] = ((st.logical_json || {}).rules || []) as string[]
            return (
              <div key={st.id} className="min-w-0 rounded-[14px] border border-line bg-card p-4 shadow-card">
                <div className="flex items-center justify-between gap-2">
                  <b className="truncate text-[13.5px] text-ink">{st.name}</b>
                  <Badge variant="indigo">Forge</Badge>
                </div>
                <div className="mt-[3px] text-[11.5px] text-muted">
                  @{st.username} · {shortDT(st.created_at)}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <TagChip>{c.strategy || '—'}</TagChip>
                  <span className="inline-flex items-center rounded-full border border-line bg-soft px-2.5 py-[3px] text-[10.8px] font-bold text-ink2">
                    {c.symbol || '—'}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-line bg-soft px-2.5 py-[3px] text-[10.8px] font-bold text-ink2">
                    {c.from_date || ''} → {c.to_date || ''}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-line bg-soft px-2.5 py-[3px] text-[10.8px] font-bold text-ink2">
                    SL {slLabelOf(c)} / TGT {tgLabelOf(c)}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-line bg-soft px-2.5 py-[3px] text-[10.8px] font-bold text-ink2">
                    Capital {fmtMoney(c.capital || 0)}
                  </span>
                </div>
                {rules.length > 0 && <div className="mt-2.5 text-[11.5px] leading-relaxed text-muted">{rules.join(' · ')}</div>}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="primary" size="sm" onClick={() => void runPreset(st)}>
                    <Play className="size-3.5" /> Run
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => loadPreset(st)}>
                    Load Config
                  </Button>
                  <Button variant="dangerSoft" size="sm" onClick={() => deletePreset(st)}>
                    Delete
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="rounded-[14px] border border-line bg-card shadow-card">
          <EmptyState
            icon={<Settings />}
            title="No strategy presets yet"
            sub='Click "New Strategy Preset" or "Save to Strategy Forge" from any backtest report.'
          />
        </div>
      )}
    </>
  )

  return (
    <>
      <PageHeader
        title="Backtest"
        sub="Options strategy backtesting engine — 18 templates, Strategy Forge, saved results & equity reports"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => openPresetModal()}>
              <Settings className="size-3.5" /> Strategy Forge
            </Button>
            <Button variant="primary" size="sm" onClick={() => setTab('new')}>
              <Play className="size-3.5" /> New Backtest
            </Button>
          </>
        }
      />

      <PillTabs
        value={tab}
        onChange={(k) => setTab(k === 'jobs' ? 'jobs' : k === 'saved' ? 'saved' : k === 'presets' ? 'presets' : 'new')}
        items={[
          { key: 'new', label: 'New Backtest' },
          { key: 'jobs', label: 'Jobs', count: jobs.length },
          { key: 'saved', label: 'Saved Results', count: saved.length },
          { key: 'presets', label: 'Strategy Presets', count: strategies.length },
        ]}
      />

      {tab === 'new' && (
        <>
          <div className="mb-4 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
            <div className="mb-3 flex flex-wrap items-center gap-2.5 text-sm font-extrabold text-ink">
              Backtest Configuration{' '}
              <span className="text-[11.5px] font-medium text-muted">
                Template preset: SL {tpl[1]}% / Target {tpl[2]}%
              </span>
            </div>
            <div className="grid grid-cols-1 gap-x-3.5 gap-y-3 md:grid-cols-2">
              <Field label="Strategy Template">
                <NativeSelect value={config.strategy} onChange={(e) => onTemplateChange(e.target.value)}>
                  {BT_TEMPLATES.map((t) => (
                    <option key={t[0]} value={t[0]}>
                      {btTemplateLabel(t[0])}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Symbol">
                <NativeSelect value={config.symbol} onChange={(e) => setCfg({ symbol: e.target.value })}>
                  {BT_SYMBOLS.map((sym) => (
                    <option key={sym} value={sym}>
                      {sym}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="From Date">
                <Input type="date" value={config.from_date || ''} onChange={(e) => setCfg({ from_date: e.target.value })} />
              </Field>
              <Field label="To Date (max 6 months)">
                <Input type="date" value={config.to_date || ''} onChange={(e) => setCfg({ to_date: e.target.value })} />
              </Field>
              <Field label="Entry Time">
                <Input
                  type="time"
                  value={String(config.entry_time || '').slice(0, 5)}
                  onChange={(e) => setCfg({ entry_time: e.target.value })}
                />
              </Field>
              <Field label="Exit Time">
                <Input
                  type="time"
                  value={String(config.exit_time || '').slice(0, 5)}
                  onChange={(e) => setCfg({ exit_time: e.target.value })}
                />
              </Field>
              <Field label="Stop Loss Type">
                <NativeSelect value={config.sl_type} onChange={(e) => setCfg({ sl_type: e.target.value })}>
                  <option value="points">Points</option>
                  <option value="pct">Percent of Premium</option>
                </NativeSelect>
              </Field>
              <Field label="Stop Loss Value">
                <NumInput step="any" min="0.1" value={config.sl_val} onChange={(v) => setCfg({ sl_val: v })} />
              </Field>
              <Field label="Target Type">
                <NativeSelect value={config.target_type} onChange={(e) => setCfg({ target_type: e.target.value })}>
                  <option value="points">Points</option>
                  <option value="pct">Percent of Premium</option>
                </NativeSelect>
              </Field>
              <Field label="Target Value">
                <NumInput step="any" min="0.1" value={config.target_val} onChange={(v) => setCfg({ target_val: v })} />
              </Field>
              <Field label="Lotsize">
                <NumInput value={config.lotsize} onChange={(v) => setCfg({ lotsize: v })} />
              </Field>
              <Field label="Lots">
                <NumInput value={config.lot} onChange={(v) => setCfg({ lot: v })} />
              </Field>
              <Field label="Capital (₹)">
                <NumInput value={config.capital} onChange={(v) => setCfg({ capital: v })} />
              </Field>
              <Field label="Trade Count / Day">
                <NumInput value={config.trade_count} onChange={(v) => setCfg({ trade_count: v })} />
              </Field>
              <Field label="Strike Type">
                <NativeSelect value={config.strike_type} onChange={(e) => setCfg({ strike_type: e.target.value })}>
                  {['Depth_of_Strike', 'Straddle_Width', 'Premium_Range', 'Per_ATM'].map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Depth of Strike">
                <NumInput value={config.depth_of_strike} onChange={(v) => setCfg({ depth_of_strike: v })} />
              </Field>
              <Field label="Deep Strike">
                <NumInput value={config.deep_strike} onChange={(v) => setCfg({ deep_strike: v })} />
              </Field>
              <Field label="Expiry Type">
                <NativeSelect value={config.expiry_type} onChange={(e) => setCfg({ expiry_type: e.target.value })}>
                  {['weekly', 'monthly'].map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Time Origin">
                <NativeSelect value={config.time_origin} onChange={(e) => setCfg({ time_origin: e.target.value })}>
                  {['Weekly', 'Monthly'].map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Target Mode">
                <NativeSelect value={config.target_type_mode} onChange={(e) => setCfg({ target_type_mode: e.target.value })}>
                  {['Premium Addition', 'Leg vice', 'Future'].map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              <Button variant="primary" onClick={() => void runBacktest()} disabled={running}>
                {running ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Running backtest…
                  </>
                ) : (
                  <>
                    <Play className="size-3.5" /> Run Backtest
                  </>
                )}
              </Button>
              <Button variant="outline" size="sm" onClick={resetConfig}>
                <RotateCcw className="size-3.5" /> Reset Defaults
              </Button>
              <Button variant="outline" size="sm" onClick={() => openPresetModal()}>
                <Settings className="size-3.5" /> Save Config as Preset
              </Button>
              <span className="text-[11.5px] text-muted">
                Deterministic options simulator · every run is stored in Jobs with full report.
              </span>
            </div>
          </div>
          {renderReport()}
        </>
      )}

      {tab === 'jobs' && renderJobs()}
      {tab === 'saved' && renderSaved()}
      {tab === 'presets' && renderPresets()}

      {/* Save result modal */}
      <Modal
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        size="sm"
        title={
          <>
            <Save className="size-4 text-teal" /> Save Backtest Result
          </>
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setSaveOpen(false)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" onClick={() => void submitSaveResult()} disabled={savingResult}>
              {savingResult ? 'Saving…' : 'Save Result'}
            </Button>
          </>
        }
      >
        <Field label="Result Name" required>
          <Input
            autoFocus
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            placeholder="e.g. NIFTY Short Straddle Q3"
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submitSaveResult()
            }}
          />
        </Field>
        <div className="mt-2 text-[11.5px] text-muted">Saved results stay attached to this account under the Saved Results tab.</div>
      </Modal>

      {/* Save preset modal */}
      <Modal
        open={presetOpen}
        onClose={() => setPresetOpen(false)}
        size="sm"
        title={
          <>
            <Settings className="size-4 text-teal" /> Save to Strategy Forge
          </>
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setPresetOpen(false)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" onClick={() => void submitSavePreset()} disabled={savingPreset}>
              {savingPreset ? 'Saving…' : 'Save Preset'}
            </Button>
          </>
        }
      >
        <Field label="Strategy Preset Name" required>
          <Input
            autoFocus
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="e.g. NIFTY Weekly Straddle"
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submitSavePreset()
            }}
          />
        </Field>
        {presetCfg && (
          <div className="mt-2.5 rounded-xl border border-line2 bg-soft px-3.5 py-3 text-xs leading-[1.7] text-ink2">
            <b className="text-ink">{presetCfg.strategy}</b> · {presetCfg.symbol} · {presetCfg.from_date} → {presetCfg.to_date}
            <br />
            <span className="text-muted">
              Entry {String(presetCfg.entry_time || '').slice(0, 5)} – Exit {String(presetCfg.exit_time || '').slice(0, 5)} · SL{' '}
              {slLabelOf(presetCfg)} · Target {tgLabelOf(presetCfg)} · Capital {fmtMoney(presetCfg.capital)}
            </span>
          </div>
        )}
      </Modal>
    </>
  )
}
