import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { FileText, Hand, HelpCircle, Pin, Plus, Radio, X } from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtMoney, fmtNum, pnlCls, shortDT, shortDate, type User } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardSub, CardTitle } from '@/components/ui/card'
import { Modal } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { PillTabs } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { EmptyState } from '@/components/shared/PageHeader'
import { FormGrid, KpiCard, KpiGrid, TagChip } from '@/components/shared/Primitives'

/* ========================================================================
   CHARTING PLATFORM BOT — NSE_Option / BSE_Option setting cards
   ======================================================================== */

const FAMILY_ORDER = ['Scalping', 'Option Strategy', 'Pattern', 'Golden Strategy', 'ChartingPlatform', 'Increnzo_Strategy']

const SCALPING_STRATEGIES = ['One Directional', 'Multi Directional', 'Multi_Conditional', 'Fixed Price']

const OPTION_STRATEGIES = [
  'LongStrangle',
  'ShortStrangle',
  'LongStraddle',
  'ShortStraddle',
  'LongIronButterfly',
  'ShortIronButterfly',
  'LongIronCondor',
  'ShortIronCondor',
  'BearCallSpread',
  'BearPutSpread',
  'BullCallSpread',
  'BullPutSpread',
  'BullCallLadder',
  'BearPutLadder',
  'CoveredCall',
  'CoveredPut',
  'LongCollar',
  'ShortCollar',
  'RatioCallSpread',
  'RatioPutSpread',
  'ShortShifting',
  'LongShifting',
  'ShortFourLegStretegy',
  'LongFourLegStretegy',
]

interface ChartingMeta {
  exchange: string
  instruments: string[]
}

const CHARTING_META: Record<string, ChartingMeta> = {
  NSE_Option: { exchange: 'NFO', instruments: ['OPTIDX', 'OPTSTK'] },
  BSE_Option: { exchange: 'BFO', instruments: ['IO', 'SO'] },
}

interface ChartingDraft {
  segment: string
  exchange: string
  instrument: string
  status: boolean
  adminStatus: boolean
  lots: string
  tradeCount: string
  maxProfit: string
  maxLoss: string
  runningTrade: string
  tags: string[]
  symbols: string[]
  symbolLots: Record<string, string>
  exitDay: 'Intraday' | 'Delivery'
  fund: string
  saved: boolean
}

interface ChartingStat {
  open?: number
  open_pnl?: number
  trades_today?: number
  pnl_today?: number
  trade_limit?: number
  running_limit?: number
  max_profit?: number
  max_loss?: number
  status?: string
  admin_status?: string
  stopped?: string
}

interface ChartingState {
  username: string
  order: string[]
  tagOptions: string[]
  stats: Record<string, ChartingStat>
  drafts: Record<string, ChartingDraft>
  symbolOptions: Record<string, string[]>
}

type DraftNumberField = 'lots' | 'tradeCount' | 'maxProfit' | 'maxLoss' | 'runningTrade'
type DraftToggleField = 'status' | 'adminStatus'

function cloneDraft(dr: ChartingDraft): ChartingDraft {
  return { ...dr, tags: [...dr.tags], symbols: [...dr.symbols], symbolLots: { ...dr.symbolLots } }
}

async function fetchChartingData(username: string): Promise<ChartingState | null> {
  const d = await api<any>('/ChartingPlatformData/' + encodeURIComponent(username))
  if (!d || !d.Status) return null
  const order: string[] = (Array.isArray(d.Segments) && d.Segments.length ? d.Segments : ['NSE_Option', 'BSE_Option']).filter(
    (s: string) => !!CHARTING_META[s],
  )
  const c: ChartingState = {
    username,
    order,
    tagOptions: Array.isArray(d.Tags) ? d.Tags : [],
    stats: d.Stats || {},
    drafts: {},
    symbolOptions: {},
  }
  ;(Array.isArray(d.Client) ? d.Client : []).forEach((x: any) => {
    const seg = x?.Segment
    if (!seg || !CHARTING_META[seg]) return
    const meta = CHARTING_META[seg]
    const rawLots: Record<string, unknown> = x.symbolLots && typeof x.symbolLots === 'object' ? x.symbolLots : {}
    const symbolLots: Record<string, string> = {}
    Object.keys(rawLots).forEach((k) => {
      symbolLots[k] = String(rawLots[k])
    })
    c.drafts[seg] = {
      segment: seg,
      exchange: x.Exchange || meta.exchange,
      instrument: x.Instrument || meta.instruments[0],
      status: x.Status === 'On',
      adminStatus: (x.AdminStatus || x.ASStatus) === 'On',
      lots: String(x.Lot != null ? x.Lot : x.Quantity != null ? x.Quantity : 1),
      tradeCount: String(x.TradeCount != null ? x.TradeCount : 0),
      maxProfit: String(x.MaxProfit != null ? x.MaxProfit : 0),
      maxLoss: String(x.MaxLoss != null ? x.MaxLoss : 0),
      runningTrade: String(x.RunningTrade != null ? x.RunningTrade : 2),
      tags: Array.isArray(x.StrategyTag) ? x.StrategyTag.slice() : Array.isArray(x.Strategytag) ? x.Strategytag.slice() : [],
      symbols: Array.isArray(x.symbols) ? x.symbols.slice() : Array.isArray(x.Symbols) ? x.Symbols.slice() : [],
      symbolLots,
      exitDay: x.ExitDay === 'Delivery' ? 'Delivery' : 'Intraday',
      fund: String(x.Fund != null ? x.Fund : 0),
      saved: !!x.saved,
    }
  })
  order.forEach((seg) => {
    if (!c.drafts[seg]) {
      c.drafts[seg] = {
        segment: seg,
        exchange: CHARTING_META[seg].exchange,
        instrument: CHARTING_META[seg].instruments[0],
        status: false,
        adminStatus: true,
        lots: '1',
        tradeCount: seg === 'BSE_Option' ? '10' : '20',
        maxProfit: '0',
        maxLoss: '0',
        runningTrade: '2',
        tags: [...c.tagOptions],
        symbols: [],
        symbolLots: {},
        exitDay: 'Intraday',
        fund: '0',
        saved: false,
      }
    }
  })
  await Promise.all(
    order.map(async (seg) => {
      const dr = c.drafts[seg]
      if (!dr) return
      const r = await api<any>('/GetSym', 'POST', { Exchange: dr.exchange, Instrument: dr.instrument })
      c.symbolOptions[seg] = r && r.Status && Array.isArray(r.Symbol) ? r.Symbol : []
    }),
  )
  return c
}

function validateChartingDraft(dr: ChartingDraft, tagOptions: string[]): string[] {
  const errs: string[] = []
  const lot = Number(dr.lots)
  const tc = Number(dr.tradeCount)
  const mp = Number(dr.maxProfit)
  const ml = Number(dr.maxLoss)
  const rt = Number(dr.runningTrade)
  if (dr.lots === '' || !Number.isFinite(lot) || lot < 1) errs.push('Lot must be at least 1.')
  else if (lot > 100) errs.push('Maximum 100 Lots allowed.')
  if (dr.tradeCount === '' || !Number.isFinite(tc) || tc < 1) errs.push('Trade/Day must be greater than 0.')
  if (dr.maxProfit === '' || !Number.isFinite(mp) || mp < 0) errs.push('Max Profit cannot be negative.')
  if (dr.maxLoss === '' || !Number.isFinite(ml) || ml < 0) errs.push('Max Loss cannot be negative.')
  if (dr.runningTrade === '' || !Number.isFinite(rt) || rt < 1) errs.push('Running Trade must be greater than 0.')
  if ((tagOptions || []).length > 0 && (!dr.tags || !dr.tags.length)) errs.push('At least one strategy tag must be selected.')
  return errs
}

const chInputCls = 'h-auto rounded-[9px] px-2.5 py-[9px] text-[12.8px]'

function ChField({ label, tip, children, className }: { label: string; tip?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-[5px]', className)}>
      <label className="flex items-center gap-1 text-[11.8px] font-bold text-ink2">
        {label}
        {tip && <ChartingInfoTip tip={tip} />}
      </label>
      {children}
    </div>
  )
}

function ChartingInfoTip({ tip }: { tip: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label="More info"
          className="inline-flex size-[15px] shrink-0 cursor-help items-center justify-center rounded-full text-slate-400 outline-none transition-colors hover:text-teal-d focus-visible:ring-2 focus-visible:ring-teal/40"
        >
          <HelpCircle className="size-[13px]" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-[240px]">
        {tip}
      </TooltipContent>
    </Tooltip>
  )
}

function ChartingStatsLine({ st }: { st?: ChartingStat }) {
  if (!st) return null
  const pnl = Number(st.pnl_today || 0)
  const open = Number(st.open || 0)
  const stopped = st.stopped || ''
  const labels: Record<string, string> = {
    off: 'Trade Status OFF',
    admin_off: 'Admin Signal OFF',
    max_profit: 'Max Profit reached — paused',
    max_loss: 'Max Loss reached — paused',
    trade_limit: 'Trade/Day limit reached',
    running_limit: 'Running Trade limit reached',
  }
  return (
    <>
      <b>
        {Number(st.trades_today || 0)}/{Number(st.trade_limit || 0)}
      </b>{' '}
      trades today ·{' '}
      <b>
        {open}/{Number(st.running_limit || 0)}
      </b>{' '}
      open · P&amp;L <b className={pnl >= 0 ? 'text-green' : 'text-red'}>{fmtMoney(pnl)}</b>
      {open > 0 && (
        <>
          {' · '}Open P&amp;L {fmtMoney(Number(st.open_pnl || 0))}
        </>
      )}{' '}
      {stopped ? (
        <span className="ml-1 inline-block rounded-full bg-amber-100 px-2 py-[1px] text-[10.5px] font-extrabold text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">
          {labels[stopped] || stopped}
        </span>
      ) : (
        <span className="ml-1 inline-block rounded-full bg-emerald-100 px-2 py-[1px] text-[10.5px] font-extrabold text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300">
          Bot active
        </span>
      )}
    </>
  )
}

interface ChartingCardProps {
  c: ChartingState
  dr: ChartingDraft
  saving: boolean
  onViewSignals: (seg: string) => void
  onToggle: (seg: string, field: DraftToggleField, checked: boolean) => void
  onDraft: (seg: string, field: DraftNumberField, value: string) => void
  onTagAdd: (seg: string, tag: string) => void
  onTagRemove: (seg: string, tag: string) => void
  onSymbolAdd: (seg: string, sym: string) => void
  onSymbolRemove: (seg: string, sym: string) => void
  onSymbolLot: (seg: string, sym: string, value: string) => void
  onInstrumentChange: (seg: string, instrument: string) => void
  onSetMode: (seg: string, mode: 'Intraday' | 'Delivery') => void
  onSave: (seg: string) => void
}

const chipCls =
  'inline-flex max-w-full items-center gap-1 rounded-[5px] bg-slate-900 py-0.5 pl-[7px] pr-1 text-[10.6px] font-bold leading-[1.35] break-words text-white dark:bg-slate-700'
const multiBoxCls = 'flex min-h-[56px] min-w-0 flex-col gap-1 rounded-[10px] border border-line bg-card px-1.5 py-[5px]'
const chipsRowCls = 'flex min-h-6 flex-wrap items-center gap-1'
const phCls = 'p-0.5 text-[11.8px] text-slate-400'
const addSelCls = 'h-auto rounded-[7px] border-line2 bg-soft px-1.5 py-1 pr-6 text-[11.3px] text-ink2'

function ChartingCard({
  c,
  dr,
  saving,
  onViewSignals,
  onToggle,
  onDraft,
  onTagAdd,
  onTagRemove,
  onSymbolAdd,
  onSymbolRemove,
  onSymbolLot,
  onInstrumentChange,
  onSetMode,
  onSave,
}: ChartingCardProps) {
  const seg = dr.segment
  const meta = CHARTING_META[seg] || { exchange: '', instruments: [] }
  const allTags = c.tagOptions || []
  const remTags = allTags.filter((t) => !dr.tags.includes(t))
  const symOpts = c.symbolOptions[seg] || []
  const remSyms = symOpts.filter((s) => !dr.symbols.includes(s))
  const st = (c.stats || {})[seg]
  const tagPlaceholder = allTags.length ? (remTags.length ? 'Select...' : 'All selected') : 'No Strategy Tags allotted — ask Admin'
  const symPlaceholder = remSyms.length ? 'Select Symbol' : 'No symbols'

  return (
    <div className="min-w-0 overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
      <div className="flex items-center justify-between gap-2.5 border-b border-line2 px-[18px] py-3.5">
        <div className="text-[16.5px] font-extrabold tracking-[.2px] text-ink">{seg}</div>
        <Button
          variant="outline"
          size="xs"
          onClick={() => onViewSignals(seg)}
          className="rounded-[9px] border-teal-200 bg-teal-50 px-2.5 py-1 text-teal-d hover:border-teal/45 hover:bg-teal-50 hover:text-teal-d dark:border-teal/30 dark:bg-teal/10 dark:text-teal-200"
        >
          <Radio className="size-3" /> View Signal
        </Button>
      </div>
      <div className="px-[18px] pb-4 pt-3.5">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex cursor-pointer items-center gap-[9px] text-[12.5px] font-bold text-ink2">
            <span>Trade Status</span>
            <Switch checked={dr.status} onCheckedChange={(v) => onToggle(seg, 'status', v)} aria-label="Trade Status" />
          </label>
          <label className="ml-auto inline-flex cursor-pointer items-center gap-[9px] text-[12.5px] font-bold text-ink2">
            <span>Admin Signal</span>
            <Switch checked={dr.adminStatus} onCheckedChange={(v) => onToggle(seg, 'adminStatus', v)} aria-label="Admin Signal" />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-x-3.5 gap-y-3">
          <ChField label="Lot" tip="Number of lots per trade — synced with Admin (admin can set your lot from Clients / Panel Track)">
            <Input type="number" min={1} step={1} value={dr.lots} onChange={(e) => onDraft(seg, 'lots', e.target.value)} className={chInputCls} />
          </ChField>
          <ChField label="Trade/Day" tip="Maximum number of trades allowed per day for this segment">
            <Input
              type="number"
              min={1}
              step={1}
              value={dr.tradeCount}
              onChange={(e) => onDraft(seg, 'tradeCount', e.target.value)}
              className={chInputCls}
            />
          </ChField>
          <ChField label="Max Profit" tip="Stop trading for the day when profit reaches this amount (0 = no limit)">
            <Input
              type="number"
              min={0}
              step={1}
              value={dr.maxProfit}
              onChange={(e) => onDraft(seg, 'maxProfit', e.target.value)}
              className={chInputCls}
            />
          </ChField>
          <ChField label="Max Loss" tip="Stop trading for the day when loss reaches this amount (0 = no limit)">
            <Input
              type="number"
              min={0}
              step={1}
              value={dr.maxLoss}
              onChange={(e) => onDraft(seg, 'maxLoss', e.target.value)}
              className={chInputCls}
            />
          </ChField>
          <ChField label="Running Trade" tip="Maximum open trades at the same time">
            <Input
              type="number"
              min={1}
              step={1}
              value={dr.runningTrade}
              onChange={(e) => onDraft(seg, 'runningTrade', e.target.value)}
              className={chInputCls}
            />
          </ChField>

          <ChField label="Strategy Tag">
            <div className={multiBoxCls}>
              <div className={chipsRowCls}>
                {dr.tags.length ? (
                  dr.tags.map((t) => (
                    <span key={t} className={chipCls}>
                      {t}
                      <button
                        type="button"
                        title="Remove"
                        aria-label={`Remove ${t}`}
                        onClick={() => onTagRemove(seg, t)}
                        className="cursor-pointer border-0 bg-transparent p-0 text-slate-300 hover:text-white"
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  ))
                ) : (
                  <span className={phCls}>Select...</span>
                )}
              </div>
              <NativeSelect
                value=""
                onChange={(e) => {
                  const v = e.target.value
                  if (v) onTagAdd(seg, v)
                }}
                className={addSelCls}
                aria-label="Add strategy tag"
              >
                <option value="">{tagPlaceholder}</option>
                {remTags.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </ChField>

          <ChField label="Instrument">
            <NativeSelect value={dr.instrument} onChange={(e) => onInstrumentChange(seg, e.target.value)} className="h-auto rounded-[9px] px-2.5 py-[9px] pr-7 text-[12.8px]">
              {meta.instruments.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </NativeSelect>
          </ChField>

          <ChField label="Symbol">
            <div className={multiBoxCls}>
              <div className={chipsRowCls}>
                {dr.symbols.length ? (
                  dr.symbols.map((s) => (
                    <span key={s} className={chipCls}>
                      {s}
                      <button
                        type="button"
                        title="Remove"
                        aria-label={`Remove ${s}`}
                        onClick={() => onSymbolRemove(seg, s)}
                        className="cursor-pointer border-0 bg-transparent p-0 text-slate-300 hover:text-white"
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  ))
                ) : (
                  <span className={phCls}>Select Symbol</span>
                )}
              </div>
              <NativeSelect
                value=""
                onChange={(e) => {
                  const v = e.target.value
                  if (v) onSymbolAdd(seg, v)
                }}
                className={addSelCls}
                aria-label="Add symbol"
              >
                <option value="">{symPlaceholder}</option>
                {remSyms.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </ChField>
        </div>

        {dr.symbols.length > 0 && (
          <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-x-3 gap-y-2">
            {dr.symbols.map((s) => (
              <ChField key={s} label={`${s} Lot`}>
                <Input
                  type="number"
                  min={1}
                  step={1}
                  value={dr.symbolLots[s] != null ? dr.symbolLots[s] : dr.lots}
                  onChange={(e) => onSymbolLot(seg, s, e.target.value)}
                  className={chInputCls}
                />
              </ChField>
            ))}
          </div>
        )}

        <div className="mb-[7px] mt-3.5 text-[11.8px] font-bold text-ink2">Trade Mode</div>
        <div className="mb-3.5 flex gap-2">
          <button
            type="button"
            onClick={() => onSetMode(seg, 'Intraday')}
            className={cn(
              'flex-1 cursor-pointer rounded-[9px] border px-2.5 py-[9px] text-[12.5px] font-bold transition-all',
              dr.exitDay === 'Intraday'
                ? 'border-transparent bg-linear-to-r from-indigo-500 to-violet-500 text-white shadow-[0_4px_12px_rgba(99,102,241,.28)]'
                : 'border-line bg-card text-muted hover:border-teal/35 hover:text-ink2',
            )}
          >
            Intraday
          </button>
          <button
            type="button"
            onClick={() => onSetMode(seg, 'Delivery')}
            className={cn(
              'flex-1 cursor-pointer rounded-[9px] border px-2.5 py-[9px] text-[12.5px] font-bold transition-all',
              dr.exitDay === 'Delivery'
                ? 'border-transparent bg-linear-to-r from-indigo-500 to-violet-500 text-white shadow-[0_4px_12px_rgba(99,102,241,.28)]'
                : 'border-line bg-card text-muted hover:border-teal/35 hover:text-ink2',
            )}
          >
            Delivery
          </button>
        </div>

        <Button
          variant="teal"
          disabled={saving}
          onClick={() => onSave(seg)}
          className="w-full rounded-[10px] px-3.5 py-[11px] text-[13px] font-extrabold tracking-[.2px] shadow-[0_5px_14px_rgba(14,165,233,.25)]"
        >
          Save Changes
        </Button>

        <div className="mt-2.5 rounded-[9px] border border-dashed border-line bg-soft px-2.5 py-2 text-[11.8px] leading-[1.7] text-ink2">
          <ChartingStatsLine st={st} />
        </div>
      </div>
    </div>
  )
}

/* ========================================================================
   User: Add Script (plan-category gated) + helpers
   ======================================================================== */

const USER_SCRIPT_FAMILIES: Record<string, string[]> = {
  Scalping: SCALPING_STRATEGIES,
  'Option Strategy': OPTION_STRATEGIES,
  Pattern: ['CandlestickPattern', 'ChartingPattern'],
  'Golden Strategy': ['Golden Crossover', 'EMA Crossover', 'SuperTrend', 'RSI Divergence'],
  ChartingPlatform: ['Charting Signal', 'Option Chain Signal'],
}

const BT_SYMBOLS = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'SENSEX', 'RELIANCE', 'HDFCBANK', 'TCS', 'INFY', 'ICICIBANK', 'SBIN']

interface AddScriptForm {
  main_strategy: string
  strategy: string
  exchange: string
  symbol: string
  lot: string
  target: string
  sl: string
  entry_time: string
  exit_time: string
  trade_execution: string
}

function StrategiesTable({
  scripts,
  togglingId,
  onToggle,
}: {
  scripts: any[]
  togglingId: number | null
  onToggle: (id: number, active: boolean) => void
}) {
  return (
    <div className="overflow-auto">
      <Table>
        <THead>
          <TR className="hover:bg-transparent">
            <TH>STRATEGY</TH>
            <TH>SYMBOL</TH>
            <TH>LOT</TH>
            <TH>TARGET</TH>
            <TH>STOP LOSS</TH>
            <TH>TIME WINDOW</TH>
            <TH>EXECUTION</TH>
            <TH>STATUS</TH>
            <TH>ACTION</TH>
          </TR>
        </THead>
        <TBody>
          {scripts.map((s) => {
            const c = s.config || {}
            const active = !!s.active
            const exec = String(c.trade_execution || 'Mock Trade')
            return (
              <TR key={s.id ?? s.script_id}>
                <TD>
                  <b>{s.strategy}</b>
                  <div className="text-[11.5px] text-muted">{s.owner || ''}</div>
                </TD>
                <TD>
                  <b>{s.symbol}</b>
                  <div className="text-[11.5px] text-muted">{s.exchange || ''}</div>
                </TD>
                <TD>{c.lot ?? c.qty ?? '1'}</TD>
                <TD>
                  {c.target ?? '-'} {c.ts_type || ''}
                </TD>
                <TD>
                  {c.sl ?? '-'} {c.ts_type || ''}
                </TD>
                <TD className="whitespace-nowrap">
                  {c.entry_time || '09:15'} – {c.exit_time || '15:14'}
                </TD>
                <TD>
                  <Badge variant={exec.toLowerCase().startsWith('mock') ? 'blue' : 'amber'}>{exec}</Badge>
                </TD>
                <TD>
                  <Badge variant={active ? 'green' : 'red'}>
                    <span
                      className={cn(
                        'inline-block size-1.5 rounded-full',
                        active ? 'bg-emerald-500 dark:bg-emerald-300' : 'bg-rose-500 dark:bg-rose-300',
                      )}
                    />
                    {active ? 'Active' : 'Paused'}
                  </Badge>
                </TD>
                <TD>
                  <Button variant={active ? 'outline' : 'teal'} size="xs" disabled={togglingId === s.id} onClick={() => onToggle(s.id, !active)}>
                    {active ? 'Pause' : 'Continue'}
                  </Button>
                </TD>
              </TR>
            )
          })}
        </TBody>
      </Table>
    </div>
  )
}

/** Selected family tab persists like legacy PAGE.udTab across route remounts. */
let savedUdTab = ''

export function UserDashboardPage() {
  const [data, setData] = useState<any>(null)
  const [families, setFamilies] = useState<string[]>([])
  const [tab, setTabState] = useState<string>(savedUdTab)
  const [charting, setCharting] = useState<ChartingState | null>(null)
  const [loading, setLoading] = useState(true)

  const [togglingId, setTogglingId] = useState<number | null>(null)
  const [savingSeg, setSavingSeg] = useState<string | null>(null)

  const [addOpen, setAddOpen] = useState(false)
  const [addForm, setAddForm] = useState<AddScriptForm | null>(null)
  const [addSaving, setAddSaving] = useState(false)

  const [sigOpen, setSigOpen] = useState(false)
  const [sigSegment, setSigSegment] = useState('')
  const [sigRows, setSigRows] = useState<any[]>([])

  const token = useAuthStore((s) => s.token)

  const mountedRef = useRef(true)
  const loadSeqRef = useRef(0)
  const tabRef = useRef(tab)
  const chartingRef = useRef<ChartingState | null>(null)

  const setTab = useCallback((f: string) => {
    tabRef.current = f
    savedUdTab = f
    setTabState(f)
  }, [])

  const commitCharting = useCallback((next: ChartingState | null) => {
    chartingRef.current = next
    setCharting(next)
  }, [])

  const mutateCharting = useCallback((mutator: (c: ChartingState) => ChartingState) => {
    const cur = chartingRef.current
    if (!cur) return
    const next = mutator(cur)
    if (next === cur) return
    chartingRef.current = next
    setCharting(next)
  }, [])

  const updateDraft = useCallback(
    (seg: string, updater: (dr: ChartingDraft) => ChartingDraft) => {
      mutateCharting((c) => {
        const cur = c.drafts[seg]
        if (!cur) return c
        const nextDr = updater(cloneDraft(cur))
        return { ...c, drafts: { ...c.drafts, [seg]: nextDr } }
      })
    },
    [mutateCharting],
  )

  const chDraft = useCallback(
    (seg: string, field: DraftNumberField, value: string) => {
      updateDraft(seg, (dr) => ({ ...dr, [field]: value }))
    },
    [updateDraft],
  )

  const chToggle = useCallback(
    (seg: string, field: DraftToggleField, checked: boolean) => {
      updateDraft(seg, (dr) => ({ ...dr, [field]: !!checked }))
    },
    [updateDraft],
  )

  const chTagAdd = useCallback(
    (seg: string, tag: string) => {
      if (!tag) return
      updateDraft(seg, (dr) => (dr.tags.includes(tag) ? dr : { ...dr, tags: [...dr.tags, tag] }))
    },
    [updateDraft],
  )

  const chTagRemove = useCallback(
    (seg: string, tag: string) => {
      updateDraft(seg, (dr) => ({ ...dr, tags: dr.tags.filter((t) => t !== tag) }))
    },
    [updateDraft],
  )

  const chSymbolAdd = useCallback(
    (seg: string, sym: string) => {
      if (!sym) return
      updateDraft(seg, (dr) => {
        if (dr.symbols.includes(sym)) return dr
        const symbolLots = { ...dr.symbolLots }
        if (symbolLots[sym] == null) symbolLots[sym] = dr.lots || '1'
        return { ...dr, symbols: [...dr.symbols, sym], symbolLots }
      })
    },
    [updateDraft],
  )

  const chSymbolRemove = useCallback(
    (seg: string, sym: string) => {
      updateDraft(seg, (dr) => {
        const symbolLots = { ...dr.symbolLots }
        delete symbolLots[sym]
        return { ...dr, symbols: dr.symbols.filter((s) => s !== sym), symbolLots }
      })
    },
    [updateDraft],
  )

  const chSymbolLot = useCallback(
    (seg: string, sym: string, value: string) => {
      updateDraft(seg, (dr) => ({ ...dr, symbolLots: { ...dr.symbolLots, [sym]: value } }))
    },
    [updateDraft],
  )

  const chSetMode = useCallback(
    (seg: string, mode: 'Intraday' | 'Delivery') => {
      updateDraft(seg, (dr) => ({ ...dr, exitDay: mode === 'Delivery' ? 'Delivery' : 'Intraday' }))
    },
    [updateDraft],
  )

  const chInstrumentChange = useCallback(
    async (seg: string, instrument: string) => {
      const c0 = chartingRef.current
      const d0 = c0?.drafts[seg]
      if (!c0 || !d0) return
      const exchange = d0.exchange
      updateDraft(seg, (dr) => ({ ...dr, instrument }))
      const r = await api<any>('/GetSym', 'POST', { Exchange: exchange, Instrument: instrument })
      if (!mountedRef.current) return
      const opts: string[] = r && r.Status && Array.isArray(r.Symbol) ? r.Symbol : []
      mutateCharting((c) => {
        const dr = c.drafts[seg]
        if (!dr || dr.instrument !== instrument) return c
        const symbols = dr.symbols.filter((s) => opts.includes(s))
        const symbolLots: Record<string, string> = {}
        symbols.forEach((s) => {
          if (dr.symbolLots[s] != null) symbolLots[s] = dr.symbolLots[s]
        })
        return {
          ...c,
          symbolOptions: { ...c.symbolOptions, [seg]: opts },
          drafts: { ...c.drafts, [seg]: { ...dr, symbols, symbolLots } },
        }
      })
    },
    [mutateCharting, updateDraft],
  )

  const loadChartingForUser = useCallback(async (username: string): Promise<ChartingState | null> => {
    try {
      return await fetchChartingData(username)
    } catch {
      return null
    }
  }, [])

  const loadDashboard = useCallback(async () => {
    const seq = ++loadSeqRef.current
    const d = await api<any>('/userdashboard')
    if (!mountedRef.current || seq !== loadSeqRef.current) return
    if (!d || !d.Status) {
      setLoading(false)
      return
    }
    if (d.user) {
      const cur = useAuthStore.getState().user
      useAuthStore.getState().updateUser({ ...(cur || {}), ...d.user } as User)
    }
    setData(d)
    const fams = FAMILY_ORDER.filter((f) => (d.scripts || []).some((s: any) => s.family === f) || f === 'ChartingPlatform')
    if (!tabRef.current || !fams.includes(tabRef.current)) setTab(fams[0] || 'ChartingPlatform')
    setFamilies(fams)
    setLoading(false)
    if (fams.includes('ChartingPlatform')) {
      const uname: string = d.user?.username || useAuthStore.getState().user?.username || ''
      if (uname) {
        const c = await loadChartingForUser(uname)
        if (!mountedRef.current || seq !== loadSeqRef.current) return
        if (c) commitCharting(c)
      }
    }
  }, [commitCharting, loadChartingForUser, setTab])

  useEffect(() => {
    mountedRef.current = true
    void loadDashboard()
    return () => {
      mountedRef.current = false
    }
  }, [loadDashboard])

  // Live ChartingPlatform stats polling (every 5s while ChartingPlatform tab is open).
  const chartingLoaded = !!charting
  const pollingUsername = charting?.username || ''
  useEffect(() => {
    if (!token || tab !== 'ChartingPlatform' || !chartingLoaded) return
    const timer = window.setInterval(async () => {
      const c = chartingRef.current
      if (tabRef.current !== 'ChartingPlatform' || !c) return
      const uname = c.username || useAuthStore.getState().user?.username || ''
      if (!uname) return
      const d = await api<any>('/ChartingPlatformStats/' + encodeURIComponent(uname))
      if (!d || !d.Status || !d.Data) return
      mutateCharting((cur) => ({ ...cur, stats: d.Data }))
    }, 5000)
    return () => window.clearInterval(timer)
  }, [token, tab, chartingLoaded, pollingUsername, mutateCharting])

  const switchUdTab = useCallback(
    async (f: string) => {
      setTab(f)
      if (f === 'ChartingPlatform' && !chartingRef.current) {
        const uname = useAuthStore.getState().user?.username || ''
        if (!uname) return
        const c = await loadChartingForUser(uname)
        if (c && mountedRef.current) commitCharting(c)
      }
    },
    [commitCharting, loadChartingForUser, setTab],
  )

  async function userToggleScript(id: number, active: boolean) {
    setTogglingId(id)
    const d = await api<any>('/user/script-toggle', 'POST', { client_script_id: id, active })
    setTogglingId(null)
    if (d && d.Status) {
      toast(d.message || 'Updated', active ? 'success' : 'warn')
      await loadDashboard()
    } else toast((d && d.message) || 'Failed', 'error')
  }

  async function openChartingSignals(segment: string) {
    const qs = segment ? '?segment=' + encodeURIComponent(segment) : ''
    const d = await api<any>('/user/charting-signals' + qs)
    if (!d || !d.Status) {
      toast((d && d.message) || 'Could not load signals', 'error')
      return
    }
    setSigSegment(segment)
    setSigRows(Array.isArray(d.Data) ? d.Data : [])
    setSigOpen(true)
  }

  const saveChartingSettings = useCallback(
    async (seg: string) => {
      const c = chartingRef.current
      const dr = c?.drafts[seg]
      if (!c || !dr) return
      const errs = validateChartingDraft(dr, c.tagOptions || [])
      if (errs.length) {
        toast(errs[0], 'error')
        return
      }
      setSavingSeg(seg)
      const payload = {
        Username: c.username,
        Segment: seg,
        Exchange: dr.exchange,
        Instrument: dr.instrument,
        Status: dr.status ? 'On' : 'Off',
        ASStatus: dr.adminStatus ? 'On' : 'Off',
        TradeCount: Number(dr.tradeCount) || 0,
        RunningTrade: Number(dr.runningTrade) || 0,
        MaxProfit: Number(dr.maxProfit) || 0,
        MaxLoss: Number(dr.maxLoss) || 0,
        Lot: Number(dr.lots) || 1,
        Quantity: Number(dr.lots) || 1,
        Fund: Number(dr.fund) || 0,
        ExitDay: dr.exitDay || 'Intraday',
        Strategytag: dr.tags || [],
        StrategyTag: dr.tags || [],
        symbols: dr.symbols || [],
        SymbolLots: (dr.symbols || []).map((s) => ({
          Symbol: s,
          Lot: Number(dr.symbolLots[s]) || Number(dr.lots) || 1,
        })),
      }
      const d = await api<any>('/ChartingPlatformStatus', 'POST', payload)
      if (!mountedRef.current) return
      setSavingSeg(null)
      if (d && d.Status) {
        toast(d.message || 'ChartingPlatform settings saved', 'success')
        setTab('ChartingPlatform')
        await loadDashboard()
      } else {
        toast((d && d.message) || 'Could not save ChartingPlatform settings', 'error')
      }
    },
    [loadDashboard, setTab],
  )

  function openUserAddScript() {
    if (!data) return
    const p = data.plan || {}
    const cats: string[] = Array.isArray(p.categories) ? p.categories : []
    const allowed = cats.filter((c) => !!USER_SCRIPT_FAMILIES[c])
    if (!allowed.length) {
      toast('Your current plan does not include strategy builder categories. Request a plan upgrade first.', 'error')
      return
    }
    const currentTab = tab && allowed.includes(tab) ? tab : allowed[0]
    const list = USER_SCRIPT_FAMILIES[currentTab] || []
    setAddForm({
      main_strategy: currentTab,
      strategy: list[0] || '',
      exchange: 'NFO',
      symbol: 'NIFTY',
      lot: '1',
      target: '20',
      sl: '10',
      entry_time: '09:15',
      exit_time: '15:14',
      trade_execution: 'Mock Trade',
    })
    setAddOpen(true)
  }

  function onAddFamilyChange(fam: string) {
    const list = USER_SCRIPT_FAMILIES[fam] || []
    setAddForm((f) => (f ? { ...f, main_strategy: fam, strategy: list[0] || '' } : f))
  }

  async function saveUserScript() {
    if (!addForm || addSaving) return
    const lot = Number(addForm.lot || 0)
    if (!Number.isFinite(lot) || lot < 1) {
      toast('Lot must be at least 1', 'error')
      return
    }
    if (lot > 100) {
      toast('Maximum 100 Lots allowed', 'error')
      return
    }
    setAddSaving(true)
    const config = {
      strategy: addForm.strategy,
      symbol: addForm.symbol,
      exchange: addForm.exchange,
      qty: lot,
      lot,
      target: Number(addForm.target || 0),
      sl: Number(addForm.sl || 0),
      entry_time: addForm.entry_time + ':00',
      exit_time: addForm.exit_time + ':00',
      exit_day: 'Intraday',
      trade_execution: addForm.trade_execution,
      ts_type: 'Point',
      group: 'My Script',
      owner: useAuthStore.getState().user?.username || '',
    }
    const d = await api<any>('/Addscript', 'POST', {
      main_strategy: addForm.main_strategy,
      strategy: addForm.strategy,
      symbol: addForm.symbol,
      exchange: addForm.exchange,
      group_name: 'My Script',
      config,
    })
    setAddSaving(false)
    if (d && d.Status) {
      toast(d.message || 'Script Added !', 'success')
      setAddOpen(false)
      setTab(addForm.main_strategy)
      await loadDashboard()
    } else toast((d && d.message) || 'Failed to add script', 'error')
  }

  if (!data) {
    return (
      <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
        {loading ? 'Loading dashboard…' : 'Unable to load dashboard data.'}
      </div>
    )
  }

  const u = data.user || {}
  const plan = data.plan || null
  const stats = data.stats || {}
  const scriptsAll: any[] = Array.isArray(data.scripts) ? data.scripts : []
  const familyScripts = scriptsAll.filter((s) => s.family === tab)
  const isCharting = tab === 'ChartingPlatform'
  const planCategories: string[] = plan && Array.isArray(plan.categories) ? plan.categories : []
  const recentTrades: any[] = Array.isArray(data.recent_trades) ? data.recent_trades : []
  const accountTypeLabel =
    u.account_type === 'live' ? 'Live Account' : u.account_type === 'demo' ? 'Free Demo Account' : 'Three Days Live Account'
  const active = data.status === 'active'
  const allowedAddFamilies = planCategories.filter((c) => !!USER_SCRIPT_FAMILIES[c])
  const totalPnl = Number(stats.pnl || 0)
  const clientLot = Math.max(1, Math.round(Number(data.lot || 1)))

  const tabItems = families.map((f) => ({
    key: f,
    label: f,
    count: scriptsAll.filter((s) => s.family === f).length,
  }))

  return (
    <>
      <div className="welcome-banner-bg relative mb-4 flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl px-[22px] py-5 text-slate-200">
        <div className="relative z-[1] min-w-0">
          <h2 className="mb-[3px] flex items-center gap-2 text-[21px] font-extrabold text-white">
            Welcome, {u.name || u.username}
            <Hand className="size-5 text-amber-300" />
          </h2>
          <div className="text-[12.5px] text-sky-200">
            Plan: {plan ? plan.name : '—'} · Service end {shortDate(u.service_end)} · {accountTypeLabel}
          </div>
        </div>
        <div className="relative z-[1] flex flex-wrap gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(148,163,184,.35)] bg-[rgba(15,23,42,.55)] px-[11px] py-[5px] text-[11.5px] font-bold text-slate-200">
            <span className={cn('inline-block size-1.5 rounded-full', active ? 'bg-emerald-400' : 'bg-rose-400')} />
            {active ? 'Active' : 'Expired'}
          </span>
          <span className="inline-flex items-center rounded-full border border-[rgba(148,163,184,.35)] bg-[rgba(15,23,42,.55)] px-[11px] py-[5px] text-[11.5px] font-bold text-slate-200">
            {plan ? plan.name : 'No Plan'}
          </span>
          <span className="inline-flex items-center rounded-full border border-[rgba(148,163,184,.35)] bg-[rgba(15,23,42,.55)] px-[11px] py-[5px] text-[11.5px] font-bold text-slate-200">
            Service end: {shortDate(u.service_end)}
          </span>
          <span className="inline-flex items-center rounded-full border border-[rgba(148,163,184,.35)] bg-[rgba(15,23,42,.55)] px-[11px] py-[5px] text-[11.5px] font-bold text-slate-200">
            Lot: {clientLot}
          </span>
        </div>
      </div>

      <KpiGrid>
        <KpiCard label="Allotted Strategies" value={stats.total_scripts ?? 0} sub={`Across ${families.length} families`} tone="blue" />
        <KpiCard label="Active Strategies" value={stats.active_scripts ?? 0} sub="Trading enabled" tone="green" />
        <KpiCard label="My Trades" value={stats.trades ?? 0} sub="All time" tone="teal" />
        <KpiCard label="Total P&L" value={fmtMoney(totalPnl)} sub="Net realised" tone={totalPnl >= 0 ? 'green' : 'red'} />
      </KpiGrid>

      <Card className="mb-4 px-[18px] py-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <CardTitle>
            {isCharting ? 'ChartingPlatform Bot' : 'My Strategies'}
            <CardSub>
              {isCharting
                ? 'NSE_Option & BSE_Option bot settings — applied to ChartingPlatform bot trades'
                : 'Toggle a script ON / OFF with Continue / Discontinue'}
            </CardSub>
          </CardTitle>
          {isCharting ? (
            <Button variant="teal" size="sm" onClick={() => void openChartingSignals('')}>
              <Radio className="size-3.5" /> Signals
            </Button>
          ) : (
            <Button variant="teal" size="sm" onClick={openUserAddScript}>
              <Plus className="size-3.5" /> Add Script
            </Button>
          )}
        </div>

        <PillTabs items={tabItems} value={tab} onChange={(k) => void switchUdTab(k)} />

        {isCharting ? (
          <>
            {charting ? (
              <TooltipProvider delayDuration={150}>
                <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
                  {charting.order.map((seg) => {
                    const dr = charting.drafts[seg]
                    if (!dr) return null
                    return (
                      <ChartingCard
                        key={seg}
                        c={charting}
                        dr={dr}
                        saving={savingSeg === seg}
                        onViewSignals={(s) => void openChartingSignals(s)}
                        onToggle={chToggle}
                        onDraft={chDraft}
                        onTagAdd={chTagAdd}
                        onTagRemove={chTagRemove}
                        onSymbolAdd={chSymbolAdd}
                        onSymbolRemove={chSymbolRemove}
                        onSymbolLot={chSymbolLot}
                        onInstrumentChange={(s, i) => void chInstrumentChange(s, i)}
                        onSetMode={chSetMode}
                        onSave={(s) => void saveChartingSettings(s)}
                      />
                    )
                  })}
                </div>
              </TooltipProvider>
            ) : (
              <div className="rounded-xl border border-dashed border-line px-4 py-9 text-center text-[13.5px] font-bold text-ink2">
                Loading ChartingPlatform settings…
              </div>
            )}
            {familyScripts.length > 0 && (
              <>
                <div className="mb-2 mt-4 text-[12.5px] font-extrabold text-ink2">Allotted ChartingPlatform Scripts</div>
                <StrategiesTable scripts={familyScripts} togglingId={togglingId} onToggle={(id, act) => void userToggleScript(id, act)} />
              </>
            )}
          </>
        ) : families.length ? (
          <StrategiesTable scripts={familyScripts} togglingId={togglingId} onToggle={(id, act) => void userToggleScript(id, act)} />
        ) : (
          <EmptyState icon={<FileText />} title="No strategies allotted yet" sub="Contact your admin to allot a plan with strategy scripts." />
        )}
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="px-[18px] py-4">
          <CardTitle className="justify-between">
            <span>Plan Allowances</span>
            <Link to="/user/all/plan" className="text-[11.5px] font-bold text-cyan hover:underline">
              View plans →
            </Link>
          </CardTitle>
          <div className="flex flex-wrap gap-2">
            {planCategories.length ? (
              planCategories.map((c) => <TagChip key={c}>{c}</TagChip>)
            ) : (
              <span className="text-[11.5px] text-muted">No plan categories</span>
            )}
          </div>
          <div className="my-3.5 h-px bg-line2" />
          <div className="text-[11.5px] text-muted">{plan?.description || ''}</div>
        </Card>

        <Card className="px-[18px] py-4">
          <CardTitle className="justify-between">
            <span>Recent Trades</span>
            <Link to="/user/tradehistory" className="text-[11.5px] font-bold text-cyan hover:underline">
              Trade History →
            </Link>
          </CardTitle>
          <div className="overflow-auto">
            <Table className="min-w-[420px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>STRATEGY</TH>
                  <TH>SYMBOL</TH>
                  <TH>PNL</TH>
                  <TH>TIME</TH>
                </TR>
              </THead>
              <TBody>
                {recentTrades.length ? (
                  recentTrades.map((t: any, i: number) => (
                    <TR key={t.id ?? i}>
                      <TD>
                        <b>{t.strategy_name}</b>
                        <div className="text-[11.5px] text-muted">{t.strategy_family}</div>
                      </TD>
                      <TD>{t.symbol}</TD>
                      <TD className={cn('font-bold', pnlCls(t.pnl))}>{fmtMoney(t.pnl)}</TD>
                      <TD className="whitespace-nowrap">{shortDT(t.created_at)}</TD>
                    </TR>
                  ))
                ) : (
                  <TR className="hover:bg-transparent">
                    <TD colSpan={4} className="border-b-0 p-0">
                      <EmptyState title="No trades yet" />
                    </TD>
                  </TR>
                )}
              </TBody>
            </Table>
          </div>
        </Card>
      </div>

      {/* ChartingPlatform Signals modal */}
      <Modal
        open={sigOpen}
        onClose={() => setSigOpen(false)}
        size="lg"
        title={
          <>
            <Radio className="size-4 text-teal" /> ChartingPlatform Signals
            {sigSegment ? ` — ${sigSegment}` : ''}
          </>
        }
        footer={
          <Button variant="outline" size="sm" onClick={() => setSigOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="mb-2 text-[11.5px] text-muted">
          Latest ChartingPlatform bot signals &amp; executed trades{sigSegment ? ` for ${sigSegment}` : ''}. Signals are generated when Save
          Changes runs with Trade Status &amp; Admin Signal ON.
        </div>
        <div className="max-h-[430px] overflow-auto">
          <Table className="min-w-[840px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>TIME</TH>
                <TH>SEGMENT</TH>
                <TH>SYMBOL</TH>
                <TH>TYPE</TH>
                <TH>ENTRY</TH>
                <TH>PRICE</TH>
                <TH>STATUS</TH>
                <TH>TAG</TH>
                <TH>LOTS</TH>
                <TH>MODE</TH>
              </TR>
            </THead>
            <TBody>
              {sigRows.length ? (
                sigRows.map((s: any, i: number) => (
                  <TR key={s.id ?? i}>
                    <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(s.entry_time)}</TD>
                    <TD>{s.SegmentName || s.segment}</TD>
                    <TD>
                      <b>{s.tsymbol || s.index_name || ''}</b>
                      <div className="text-[11.5px] text-muted">{s.contract_symbol || ''}</div>
                    </TD>
                    <TD>
                      <Badge variant={String(s.ttype || '').toUpperCase() === 'BUY' ? 'green' : 'red'}>{s.ttype || ''}</Badge>
                    </TD>
                    <TD className="text-right tabular-nums">{fmtNum(s.entry_price, 2)}</TD>
                    <TD className="text-right tabular-nums">{fmtNum(s.price, 2)}</TD>
                    <TD>
                      <Badge variant={s.status === 'Close' ? 'green' : 'amber'}>{s.status || ''}</Badge>
                    </TD>
                    <TD>
                      <TagChip>{s.strategy_tag || '—'}</TagChip>
                    </TD>
                    <TD className="text-right tabular-nums">{fmtNum(s.lots, 0)}</TD>
                    <TD>{s.trade_mode || ''}</TD>
                  </TR>
                ))
              ) : (
                <TR className="hover:bg-transparent">
                  <TD colSpan={10} className="border-b-0 p-0">
                    <EmptyState
                      icon={<Radio />}
                      title="No ChartingPlatform signals yet"
                      sub="Turn ON Trade Status & Admin Signal on NSE_Option / BSE_Option and press Save Changes."
                    />
                  </TD>
                </TR>
              )}
            </TBody>
          </Table>
        </div>
      </Modal>

      {/* Add Strategy Script modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        size="lg"
        title={
          <>
            <Pin className="size-4 text-teal" /> Add Strategy Script
            <Badge variant="teal">{plan?.name || 'My Plan'}</Badge>
          </>
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={addSaving} onClick={() => void saveUserScript()}>
              Add Script
            </Button>
          </>
        }
      >
        {addForm && (
          <FormGrid>
            <Field label="Strategy Family">
              <NativeSelect value={addForm.main_strategy} onChange={(e) => onAddFamilyChange(e.target.value)}>
                {allowedAddFamilies.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Strategy">
              <NativeSelect
                value={addForm.strategy}
                onChange={(e) => setAddForm({ ...addForm, strategy: e.target.value })}
              >
                {(USER_SCRIPT_FAMILIES[addForm.main_strategy] || []).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Exchange">
              <NativeSelect value={addForm.exchange} onChange={(e) => setAddForm({ ...addForm, exchange: e.target.value })}>
                {['NFO', 'NSE', 'BSE', 'BFO', 'MCX'].map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Symbol">
              <NativeSelect value={addForm.symbol} onChange={(e) => setAddForm({ ...addForm, symbol: e.target.value })}>
                {BT_SYMBOLS.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Lot / Quantity">
              <Input
                type="number"
                min={1}
                max={100}
                value={addForm.lot}
                onChange={(e) => setAddForm({ ...addForm, lot: e.target.value })}
              />
            </Field>
            <Field label="Target (Points)">
              <Input
                type="number"
                value={addForm.target}
                onChange={(e) => setAddForm({ ...addForm, target: e.target.value })}
              />
            </Field>
            <Field label="Stop Loss (Points)">
              <Input type="number" value={addForm.sl} onChange={(e) => setAddForm({ ...addForm, sl: e.target.value })} />
            </Field>
            <Field label="Entry Time">
              <Input
                type="time"
                value={addForm.entry_time}
                onChange={(e) => setAddForm({ ...addForm, entry_time: e.target.value })}
              />
            </Field>
            <Field label="Exit Time">
              <Input
                type="time"
                value={addForm.exit_time}
                onChange={(e) => setAddForm({ ...addForm, exit_time: e.target.value })}
              />
            </Field>
            <Field label="Trade Execution">
              <NativeSelect
                value={addForm.trade_execution}
                onChange={(e) => setAddForm({ ...addForm, trade_execution: e.target.value })}
              >
                {['Mock Trade', 'Live Trade'].map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="text-[11.5px] leading-snug text-muted md:col-span-2">
              The script is added to your account under the selected plan category and can be paused / continued anytime from My
              Strategies.
            </div>
          </FormGrid>
        )}
      </Modal>
    </>
  )
}
