import { useEffect, useState, type ReactNode } from 'react'
import {
  BarChart3,
  ChevronRight,
  Eye,
  FileText,
  Inbox,
  LayoutGrid,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  Settings,
  Square,
  Trash2,
  TrendingUp,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { api } from '@/lib/api'
import { CANDLE_PATTERNS, OPTION_STRATEGIES, SCALPING_STRATEGIES, cn } from '@/lib/utils'
import { confirmDialog, toast } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { FormGrid, FormSectionTitle, SearchInput } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Modal } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

/* ------------------------------------------------------------------ */
/* Types & constants (mirroring the final legacy Strategy Builder)     */
/* ------------------------------------------------------------------ */

interface SbTab {
  key: string
  label: string
  icon: LucideIcon
  color: string
  grad: string
  badge: string
}

const SB_TABS: SbTab[] = [
  { key: 'Scalping', label: 'Scalping', icon: Zap, color: '#0891b2', grad: 'linear-gradient(90deg,#0891b2,#3b82f6)', badge: 'SCALP // HIGH-FREQ' },
  { key: 'Option Strategy', label: 'Option Strategy', icon: Settings, color: '#d97706', grad: 'linear-gradient(90deg,#f59e0b,#ef4444)', badge: 'OPTION // DELTA-SPREAD' },
  { key: 'Pattern', label: 'Pattern', icon: LayoutGrid, color: '#6366f1', grad: 'linear-gradient(90deg,#6366f1,#a855f7)', badge: 'PATTERN // BREAKOUT-AI' },
  { key: 'Indicator', label: 'Indicator', icon: TrendingUp, color: '#0d9488', grad: 'linear-gradient(90deg,#0d9488,#10b981)', badge: 'INDICATOR // GOLDEN' },
  { key: 'ChartingPlatform', label: 'ChartingPlatform', icon: BarChart3, color: '#7c3aed', grad: 'linear-gradient(90deg,#7c3aed,#ec4899)', badge: 'CHARTING // SIGNAL FEED' },
]

const sbMeta = (type: string): SbTab => SB_TABS.find((t) => t.key === type) || SB_TABS[0]

const SB_GOLDEN_STRATEGIES = ['MomentumPicker', 'Super MACD DMI', 'Jobbing', 'Indicator']

const SB_INDICATOR_PRESETS: Record<string, Record<string, string>> = {
  MomentumPicker: {
    desc: 'Momentum breakout picker — fast/slow EMA, RSI momentum & volume expansion.',
    fast_ema: '9', slow_ema: '21', rsi_period: '14', momentum_period: '10', macd_fast: '12', macd_slow: '26', macd_signal: '9',
    adx_period: '14', adx_threshold: '20', supertrend_period: '10', supertrend_multiplier: '3', target: '20', sl: '10',
    target1: '40', sl1: '15', target2: '60', sl2: '20', trade_count: '5', qty: '1', timeframe: '5',
  },
  'Super MACD DMI': {
    desc: 'MACD + DMI/ADX confluence — enters when MACD crosses with trending DMI/ADX.',
    fast_ema: '12', slow_ema: '26', rsi_period: '14', momentum_period: '14', macd_fast: '12', macd_slow: '26', macd_signal: '9',
    adx_period: '14', adx_threshold: '25', supertrend_period: '10', supertrend_multiplier: '2.5', target: '25', sl: '12',
    target1: '50', sl1: '18', target2: '75', sl2: '24', trade_count: '4', qty: '1', timeframe: '5',
  },
  Jobbing: {
    desc: 'Fast jobbing scalp — tight EMA/RSI bands, small targets and frequent cycles.',
    fast_ema: '5', slow_ema: '13', rsi_period: '7', momentum_period: '5', macd_fast: '6', macd_slow: '13', macd_signal: '5',
    adx_period: '10', adx_threshold: '18', supertrend_period: '7', supertrend_multiplier: '1.8', target: '8', sl: '5',
    target1: '14', sl1: '7', target2: '20', sl2: '10', trade_count: '10', qty: '1', timeframe: '1',
  },
  Indicator: {
    desc: 'Generic multi-indicator template — combine EMA, RSI, MACD, ADX & SuperTrend freely.',
    fast_ema: '9', slow_ema: '21', rsi_period: '14', momentum_period: '10', macd_fast: '12', macd_slow: '26', macd_signal: '9',
    adx_period: '14', adx_threshold: '20', supertrend_period: '10', supertrend_multiplier: '3', target: '20', sl: '10',
    target1: '35', sl1: '15', target2: '50', sl2: '20', trade_count: '5', qty: '1', timeframe: '5',
  },
}

const SB_INDICATOR_KEYS = [
  'fast_ema', 'slow_ema', 'rsi_period', 'momentum_period', 'macd_fast', 'macd_slow', 'macd_signal', 'adx_period',
  'adx_threshold', 'supertrend_period', 'supertrend_multiplier', 'target', 'sl', 'target1', 'sl1', 'target2', 'sl2',
  'trade_count', 'qty', 'timeframe',
]

const SB_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']

const SIG_INDEX_LIST = ['NIFTY', 'BANKNIFTY', 'SENSEX', 'BANKEX', 'FINNIFTY', 'MIDCPNIFTY', 'RELIANCE', 'HDFCBANK', 'TCS', 'INFY', 'ICICIBANK', 'SBIN', 'CRUDEOIL', 'GOLD']

const SIG_TAG_LIST = [
  'Breakout', 'Momentum', 'Trend Following', 'Reversal', 'Option Flow', 'Scalping Pro',
  'PivotAI', 'MomentumWave', 'SupertrendSwing', 'Scalpsniper', 'CrossWaveStrategy', 'SUPEREMA',
  'ARIESOPTION(Stock)', 'MCXTrendForce', 'EMAX', 'BankNiftyScalper', 'Scalping-Synex',
  'Priceactionscalping', 'StockPulse', 'TRENDINGSCALP', 'TradeReactor', 'StrikeZoneAI',
  'BNOPTIONHUNTER', 'Thewheel', 'ADIndex', 'ABPHOENIX', 'Alphasignal', 'brahmashtra',
  'ARIESPLUS', 'AREISMARVO', 'ARIESFBO', 'ARIESRETESTPRO',
]

const LEG_ACTIONS = ['BUY', 'SELL']
const LEG_TYPES = ['CE', 'PE']
const LEG_RULES = ['ATM', 'ATM+D', 'ATM-D', 'ATM+DEEP', 'ATM-DEEP', 'STRADDLE', 'PREMIUM']
const LEG_EXPIRIES = ['Weekly', 'Monthly', 'Next_Weekly']

const BOT_TYPES: [string, string][] = [
  ['Scalping', 'Scalping'],
  ['Option Strategy', 'Option Strategy'],
  ['Pattern', 'Pattern'],
  ['Indicator', 'Indicator (Golden Strategy)'],
  ['ChartingPlatform', 'ChartingPlatform (Signals)'],
]

const PLAYBOOK_ROWS: [string, string][] = [
  ['Market Outlook', 'View (Market Outlook)'],
  ['Strategy', 'Strategy'],
  ['Risk (Max Loss)', 'Risk (Max Loss)'],
  ['Reward (Max Profit)', 'Reward (Max Profit)'],
  ['Breakeven', 'Breakeven Point'],
  ['Max Profit When?', 'Max Profit When?'],
  ['Max Loss When?', 'Max Loss When?'],
]

interface BotScript {
  id: number
  main_strategy?: string
  strategy?: string
  symbol?: string
  exchange?: string
  trading?: boolean
  task_status?: string
  task_time?: string
  config?: Record<string, any>
  [key: string]: any
}

interface BotGroup {
  id: number
  group_name: string
  strategy_type: string
  fund_requirement?: string | number
  risk?: string | number
  time_origin?: string
  product_type?: string
  message?: string
  trading?: boolean
  scripts?: BotScript[]
  [key: string]: any
}

interface OptLeg {
  action: string
  opt: string
  rule: string
  lots: number
  expiry: string
  shift: number
}

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

function breakName(): string {
  return 'Breakout_' + randInt(100, 999)
}

function sbLeg(act: string, opt: string, rule: string, lots = 1, expiry = 'Weekly', shift = 0): OptLeg {
  return { action: act, opt, rule, lots: Number(lots || 1), expiry: expiry || 'Weekly', shift: Number(shift || 0) }
}

function sbDefaultLegs(strategy: string): OptLeg[] {
  const s = String(strategy || '')
  if (s === 'ShortStraddle') return [sbLeg('SELL', 'CE', 'ATM', 1), sbLeg('SELL', 'PE', 'ATM', 1)]
  if (s === 'LongStraddle') return [sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('BUY', 'PE', 'ATM', 1)]
  if (s === 'ShortStrangle') return [sbLeg('SELL', 'CE', 'ATM+D', 1), sbLeg('SELL', 'PE', 'ATM-D', 1)]
  if (s === 'LongStrangle') return [sbLeg('BUY', 'CE', 'ATM+D', 1), sbLeg('BUY', 'PE', 'ATM-D', 1)]
  if (s === 'BearCallSpread') return [sbLeg('SELL', 'CE', 'ATM', 1), sbLeg('BUY', 'CE', 'ATM+D', 1)]
  if (s === 'BearPutSpread') return [sbLeg('SELL', 'PE', 'ATM', 1), sbLeg('BUY', 'PE', 'ATM-D', 1)]
  if (s === 'BullCallSpread') return [sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM+D', 1)]
  if (s === 'BullPutSpread') return [sbLeg('SELL', 'PE', 'ATM', 1), sbLeg('BUY', 'PE', 'ATM-D', 1)]
  if (s === 'ShortIronCondor') return [sbLeg('BUY', 'PE', 'ATM-DEEP', 1), sbLeg('SELL', 'PE', 'ATM-D', 1), sbLeg('SELL', 'CE', 'ATM+D', 1), sbLeg('BUY', 'CE', 'ATM+DEEP', 1)]
  if (s === 'LongIronCondor') return [sbLeg('SELL', 'PE', 'ATM-DEEP', 1), sbLeg('BUY', 'PE', 'ATM-D', 1), sbLeg('BUY', 'CE', 'ATM+D', 1), sbLeg('SELL', 'CE', 'ATM+DEEP', 1)]
  if (s === 'ShortIronButterfly') return [sbLeg('BUY', 'PE', 'ATM-D', 1), sbLeg('SELL', 'PE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM', 1), sbLeg('BUY', 'CE', 'ATM+D', 1)]
  if (s === 'LongIronButterfly') return [sbLeg('SELL', 'PE', 'ATM-D', 1), sbLeg('BUY', 'PE', 'ATM', 1), sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM+D', 1)]
  if (s === 'ShortFourLegStretegy') return [sbLeg('SELL', 'CE', 'ATM', 1), sbLeg('SELL', 'PE', 'ATM', 1), sbLeg('BUY', 'CE', 'ATM+D', 1), sbLeg('BUY', 'PE', 'ATM-D', 1)]
  if (s === 'LongFourLegStretegy') return [sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('BUY', 'PE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM+D', 1), sbLeg('SELL', 'PE', 'ATM-D', 1)]
  if (s === 'BullCallLadder') return [sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM+D', 1), sbLeg('SELL', 'CE', 'ATM+DEEP', 1)]
  if (s === 'BearPutLadder') return [sbLeg('BUY', 'PE', 'ATM', 1), sbLeg('SELL', 'PE', 'ATM-D', 1), sbLeg('SELL', 'PE', 'ATM-DEEP', 1)]
  if (s === 'CallRatioSpread' || s === 'RatioCallSpread') return [sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM+D', 2)]
  if (s === 'PutRatioSpread' || s === 'RatioPutSpread') return [sbLeg('BUY', 'PE', 'ATM', 1), sbLeg('SELL', 'PE', 'ATM-D', 2)]
  if (s === 'ShortShifting') return [sbLeg('SELL', 'CE', 'ATM', 1, 'Weekly', 30), sbLeg('SELL', 'PE', 'ATM', 1, 'Weekly', -30)]
  if (s === 'LongShifting') return [sbLeg('BUY', 'CE', 'ATM', 1, 'Weekly', 30), sbLeg('BUY', 'PE', 'ATM', 1, 'Weekly', -30)]
  if (s === 'CoveredCall') return [sbLeg('BUY', 'CE', 'ATM-D', 1), sbLeg('SELL', 'CE', 'ATM+D', 1)]
  if (s === 'CoveredPut') return [sbLeg('BUY', 'PE', 'ATM+D', 1), sbLeg('SELL', 'PE', 'ATM-D', 1)]
  if (s === 'LongCollar') return [sbLeg('BUY', 'PE', 'ATM-D', 1), sbLeg('SELL', 'CE', 'ATM+D', 1)]
  if (s === 'ShortCollar') return [sbLeg('SELL', 'PE', 'ATM-D', 1), sbLeg('BUY', 'CE', 'ATM+D', 1)]
  return [sbLeg('BUY', 'CE', 'ATM', 1), sbLeg('SELL', 'CE', 'ATM+D', 1)]
}

/* ------------------------------------------------------------------ */
/* Small bound form controls                                           */
/* ------------------------------------------------------------------ */

type SelectOpt = string | [string, string]

function normalizeOpts(opts: readonly SelectOpt[]) {
  return opts.map((o) => (Array.isArray(o) ? { value: o[0], label: o[1] } : { value: o, label: o }))
}

function FInput({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  readOnly,
  min,
  step,
  className,
}: {
  label: ReactNode
  value: string
  onChange: (v: string) => void
  type?: string
  placeholder?: string
  readOnly?: boolean
  min?: number | string
  step?: number | string
  className?: string
}) {
  return (
    <Field label={label} className={className}>
      <Input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        readOnly={readOnly}
        min={min}
        step={step}
        className={readOnly ? 'bg-soft text-muted' : undefined}
      />
    </Field>
  )
}

function FSelect({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: ReactNode
  value: string
  onChange: (v: string) => void
  options: readonly SelectOpt[]
  className?: string
}) {
  return (
    <Field label={label} className={className}>
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value)}>
        {normalizeOpts(options).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
    </Field>
  )
}

/* ------------------------------------------------------------------ */
/* Add / Edit Bot modal (Step 1)                                       */
/* ------------------------------------------------------------------ */

interface BotFormState {
  strategy_type: string
  group_name: string
  fund_requirement: string
  risk: string
  time_origin: string
  product_type: string
  message: string
}

function BotFormModal({
  mode,
  group,
  defaultType,
  onClose,
  onSaved,
  onCreated,
}: {
  mode: 'add' | 'edit'
  group?: BotGroup
  defaultType: string
  onClose: () => void
  onSaved: () => void | Promise<void>
  onCreated: (type: string, groupName: string) => void | Promise<void>
}) {
  const [form, setForm] = useState<BotFormState>(() => ({
    strategy_type: group ? group.strategy_type || 'Scalping' : defaultType || 'Scalping',
    group_name: group ? group.group_name || '' : '',
    fund_requirement: group ? String(group.fund_requirement ?? '') : '5000',
    risk: group ? String(group.risk ?? '') : '10',
    time_origin: group ? group.time_origin || 'Weekly' : 'Weekly',
    product_type: group ? group.product_type || 'Intraday' : 'Intraday',
    message: group ? group.message || '' : '',
  }))
  const [saving, setSaving] = useState(false)
  const set = (k: keyof BotFormState, v: string) => setForm((p) => ({ ...p, [k]: v }))

  async function submit() {
    if (saving) return
    if (mode === 'add') {
      const name = form.group_name.trim()
      if (!name) {
        toast('Bot Name is required', 'error')
        return
      }
      setSaving(true)
      const d = await api('/adminstrategiesgroup', 'POST', {
        group_name: name,
        strategy_type: form.strategy_type,
        fund_requirement: form.fund_requirement,
        risk: form.risk,
        time_origin: form.time_origin,
        product_type: form.product_type,
        message: form.message,
      })
      setSaving(false)
      if (!d || !d.Status) {
        toast((d && d.message) || 'Failed to create bot', 'error')
        return
      }
      toast('Bot group created — now add your first script', 'success')
      await onCreated(form.strategy_type, name)
    } else {
      if (!group) return
      setSaving(true)
      const d = await api('/adminstrategiesgroup', 'POST', { id: group.id, ...form })
      setSaving(false)
      if (d && d.Status) {
        toast('Bot updated', 'success')
        await onSaved()
      } else toast((d && d.message) || 'Failed', 'error')
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={
        mode === 'add' ? (
          <>
            <Plus className="size-4 text-teal" /> Add New Bot
          </>
        ) : (
          <>
            <Pencil className="size-4 text-teal" /> Edit Bot — {group?.group_name}
          </>
        )
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant={mode === 'add' ? 'primary' : 'teal'} size="sm" onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {mode === 'add' ? 'Next → Add Script' : 'Update Config'}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <FormGrid>
          <Field label="Strategy Type">
            <NativeSelect value={form.strategy_type} onChange={(e) => set('strategy_type', e.target.value)}>
              {BOT_TYPES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Bot Name *">
            <Input value={form.group_name} onChange={(e) => set('group_name', e.target.value)} placeholder="e.g. NIFTY Scalper" />
          </Field>
          <Field label="Fund Required">
            <Input value={form.fund_requirement} onChange={(e) => set('fund_requirement', e.target.value)} placeholder="5000" />
          </Field>
          <Field label="Risk in %">
            <Input value={form.risk} onChange={(e) => set('risk', e.target.value)} placeholder="10" />
          </Field>
          <Field label="Time Origin">
            <NativeSelect value={form.time_origin} onChange={(e) => set('time_origin', e.target.value)}>
              {['Weekly', 'Monthly', 'Half_Yearly', 'Yearly'].map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Product Type">
            <NativeSelect value={form.product_type} onChange={(e) => set('product_type', e.target.value)}>
              {['Intraday', 'Delivery'].map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Short Description" className="md:col-span-2">
            <Textarea value={form.message} onChange={(e) => set('message', e.target.value)} />
          </Field>
        </FormGrid>
      </form>
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Script Builder modal (all 5 families)                               */
/* ------------------------------------------------------------------ */

function initialScriptFields(type: string, groupName: string): Record<string, string> {
  if (type === 'Scalping') {
    return {
      strategy: 'Multi_Conditional',
      exchange: 'NFO',
      instrument: 'FUTIDX',
      symbol: 'NIFTY',
      trade_type: 'BUY',
      fixed_sm: 'Multiple',
      entry_price: '25400',
      entry_range: '25450',
      lower_range: '25200',
      higher_range: '25600',
      order_type: 'Pending',
      product_type: 'Intraday',
      qty: '1',
      qty2: '2',
      qty3: '3',
      max_lots: '3',
      lot_multiplier: '1',
      ts_type: 'Point',
      target: '20',
      target2: '35',
      target3: '50',
      sl: '10',
      sl2: '15',
      trail_sl: '5',
      target_selection: 'Fixed Target',
      step_up: '10',
      step_up_type: 'Trailing',
      step_up_trigger: '5',
      step_up_after: '1',
      cycle_limit: '10',
      cycle_cooldown: '30',
      trade_count: '5',
      max_profit: '0',
      max_loss: '0',
      entry_time: '09:15:00',
      exit_time: '15:14:00',
      exit_day: 'Intraday',
      trade_execution: 'Mock Trade',
      group: 'Adm_' + (groupName || 'NIFTY').toString().slice(0, 6).toUpperCase() + '_' + randInt(10000, 99999),
    }
  }
  if (type === 'Option Strategy') {
    return {
      strategy: 'BearCallSpread',
      etpattern: 'Future',
      category: 'Bearish',
      exchange: 'NFO',
      symbol: 'NIFTY',
      instrument: 'FUTIDX',
      fund: '5000',
      strike_type: 'Depth_of_Strike',
      depth: '1',
      deep: '0',
      lower_range: '0',
      higher_range: '0',
      shifting_point: '30',
      expiry_type: 'Weekly',
      expiry: '2026-12-24',
      lot: '65',
      product_type: 'Intraday',
      ladder_legs: '3',
      ladder_ratio: '1:2:1',
      ladder_width: '100',
      ladder_shift: '0',
      ratio_multiplier: '2',
      four_leg_mode: 'Iron Condor',
      wing_width: '100',
      inner_width: '100',
      leg2_offset: '-1',
      leg3_offset: '1',
      leg4_offset: '2',
      shift_direction: 'Both',
      shift_trigger: '20',
      shift_points: '50',
      shift_lots: '1',
      max_shifts: '3',
      reentry: 'Once',
      ts_type: 'Point',
      target: '20',
      sl: '20',
      qty: '1',
      trade_count: '1',
      max_profit: '0',
      max_loss: '0',
      exit_rule: 'Normal',
      entry_time: '09:15:00',
      exit_time: '15:25:00',
      exit_day: 'Intraday',
      trade_execution: 'Mock Trade',
      group: groupName || 'brahmashtra',
    }
  }
  if (type === 'Indicator') {
    const pv = SB_INDICATOR_PRESETS['MomentumPicker']
    return {
      strategy: 'MomentumPicker',
      timeframe: pv.timeframe,
      exchange: 'NFO',
      instrument: 'FUTIDX',
      symbol: 'NIFTY',
      option_type: '',
      fast_ema: pv.fast_ema,
      slow_ema: pv.slow_ema,
      macd_fast: pv.macd_fast,
      macd_slow: pv.macd_slow,
      macd_signal: pv.macd_signal,
      rsi_period: pv.rsi_period,
      momentum_period: pv.momentum_period,
      adx_period: pv.adx_period,
      adx_threshold: pv.adx_threshold,
      supertrend_period: pv.supertrend_period,
      supertrend_multiplier: pv.supertrend_multiplier,
      trade_type: 'BUY',
      strike_type: 'Depth_of_Strike',
      depth: '1',
      deep: '0',
      ts_type: 'Point',
      target: pv.target,
      target1: pv.target1,
      target2: pv.target2,
      sl: pv.sl,
      sl1: pv.sl1,
      sl2: pv.sl2,
      qty: pv.qty,
      qty1: '1',
      qty2: '1',
      trade_count: pv.trade_count,
      max_profit: '0',
      max_loss: '0',
      exit_rule: 'Normal',
      entry_time: '09:20:00',
      exit_time: '15:15:00',
      exit_day: 'Intraday',
      trade_execution: 'Mock Trade',
      order_type: 'Market',
      group: groupName || 'Momentum Quant',
    }
  }
  if (type === 'ChartingPlatform') {
    return {
      strategy: 'ChartingPlatform',
      timeframe: '5',
      exchange: 'NSE',
      segment: 'NSE_Option',
      instrument: 'OPTIDX',
      option_type: 'CE',
      index: 'NIFTY',
      symbol: 'NIFTY',
      strategy_tag: 'All',
      data_source: 'Option Chain',
      trade_mode: 'PaperTrade',
      expiry_type: 'Weekly',
      expiry: '2026-12-24',
      strike_type: 'Depth_of_Strike',
      depth: '1',
      deep: '0',
      ts_type: 'Point',
      target: '20',
      sl: '10',
      qty: '1',
      lot_multiplier: '1',
      trade_count: '5',
      max_profit: '0',
      max_loss: '0',
      exit_rule: 'Normal',
      product_type: 'Intraday',
      entry_time: '09:20:00',
      exit_time: '15:15:00',
      exit_day: 'Intraday',
      trade_execution: 'Mock Trade',
      order_type: 'Market',
      group: 'Adm_' + (groupName || 'CHART').toString().slice(0, 6).toUpperCase() + '_' + randInt(10000, 99999),
    }
  }
  // Pattern
  return {
    pattern_type: 'CandlestickPattern',
    exchange: 'NFO',
    instrument: 'FUTIDX',
    symbol: 'NIFTY',
    timeframe: '5',
    marketwise: 'All',
    pattern: 'Bullish Engulfing',
    trade_type: 'BUY',
    show_second: 'No',
    trade_type2: 'SELL',
    ts_type: 'Point',
    target: '25',
    sl: '15',
    qty: '1',
    trade_count: '3',
    reversal_exit: 'Yes',
    entry_time: '09:20:00',
    exit_time: '15:15:00',
    exit_day: 'Intraday',
    trade_execution: 'Mock Trade',
    group: groupName || breakName(),
  }
}

function ScriptBuilderModal({
  type,
  groupName,
  onClose,
  onSaved,
}: {
  type: string
  groupName: string
  onClose: () => void
  onSaved: () => void | Promise<void>
}) {
  const [f, setF] = useState<Record<string, string>>(() => initialScriptFields(type, groupName))
  const [legs, setLegs] = useState<OptLeg[]>(() => (type === 'Option Strategy' ? sbDefaultLegs('BearCallSpread') : []))
  const [workingDays, setWorkingDays] = useState<string[]>(() => [...SB_DAYS])
  const [tradeEnabled, setTradeEnabled] = useState(false)
  const [saving, setSaving] = useState(false)

  const set = (k: string, v: string) => setF((prev) => ({ ...prev, [k]: v }))

  function toggleDay(day: string) {
    setWorkingDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]))
  }

  function onOptionTemplateChange(name: string) {
    setF((prev) => ({ ...prev, strategy: name }))
    setLegs(sbDefaultLegs(name))
  }

  function updateLeg(i: number, field: keyof OptLeg, value: string) {
    setLegs((prev) =>
      prev.map((l, idx) => {
        if (idx !== i) return l
        const next: OptLeg = { ...l }
        if (field === 'action' || field === 'opt' || field === 'rule' || field === 'expiry') next[field] = value
        else next[field] = Number(value || 0)
        return next
      }),
    )
  }

  function addLeg() {
    setLegs((prev) => [...prev, sbLeg('BUY', 'CE', 'ATM', 1)])
  }

  function removeLeg(i: number) {
    if (legs.length <= 1) {
      toast('At least one leg is required', 'warn')
      return
    }
    setLegs((prev) => prev.filter((_, idx) => idx !== i))
  }

  function onIndicatorStrategyChange(name: string) {
    const p = SB_INDICATOR_PRESETS[name] || SB_INDICATOR_PRESETS['Indicator']
    setF((prev) => {
      const next: Record<string, string> = { ...prev, strategy: name }
      SB_INDICATOR_KEYS.forEach((k) => {
        if (p[k] !== undefined) next[k] = p[k]
      })
      return next
    })
  }

  async function saveScript() {
    if (saving) return
    setSaving(true)
    let mainStrategy = type
    let strategy = ''
    if (type === 'Scalping') {
      mainStrategy = 'Scalping'
      strategy = f.strategy
    } else if (type === 'Option Strategy') {
      mainStrategy = 'Option Strategy'
      strategy = f.strategy
    } else if (type === 'Indicator') {
      mainStrategy = 'Golden Strategy'
      strategy = f.strategy
    } else if (type === 'ChartingPlatform') {
      mainStrategy = 'ChartingPlatform'
      strategy = f.strategy || 'ChartingPlatform'
    } else {
      mainStrategy = 'Pattern'
      strategy = f.pattern_type
    }
    const working_days = workingDays.length ? workingDays : SB_DAYS.slice()
    const config: Record<string, any> = { ...f, strategy, group: groupName, working_days }
    config.trade_enabled = tradeEnabled === true
    if (config.trade_enabled) config.trading = true
    else delete config.trading
    if (type === 'Option Strategy') {
      config.legs = legs.map((l) => ({ ...l }))
      config.legs_count = config.legs.length
    }
    if (type === 'ChartingPlatform') {
      config.strategy_tags = [f.strategy_tag || 'All']
      config.index = f.index || f.symbol || 'NIFTY'
      config.trade_mode = f.trade_mode || 'PaperTrade'
      config.data_source = f.data_source || 'Option Chain'
      config.lot_multiplier = Number(f.lot_multiplier || 1)
    }
    if (type === 'Scalping' || type === 'Indicator') {
      config.target = f.target
      config.sl = f.sl
    }
    const symbol = f.symbol || f.index || 'NIFTY'
    const d = await api('/AdminAddscript', 'POST', {
      main_strategy: mainStrategy,
      strategy,
      symbol,
      exchange: f.exchange || 'NFO',
      group_name: groupName,
      config,
    })
    setSaving(false)
    if (d && d.Status) {
      toast(d.message || 'Script Added!', 'success')
      await onSaved()
    } else toast((d && d.message) || 'Failed to add script', 'error')
  }

  const workingDaysField = (
    <Field label="Working Days" className="md:col-span-2">
      <div className="flex flex-wrap gap-2">
        {SB_DAYS.map((d) => {
          const checked = workingDays.includes(d)
          return (
            <label
              key={d}
              htmlFor={`sb-wd-${d}`}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-[9px] border px-3 py-[7px] text-[12.5px] font-semibold transition-colors',
                checked ? 'border-teal/50 bg-teal/5 text-teal-d' : 'border-line bg-card text-ink2 hover:border-teal/35',
              )}
            >
              <Checkbox id={`sb-wd-${d}`} checked={checked} onCheckedChange={() => toggleDay(d)} />
              {d.slice(0, 3)}
            </label>
          )
        })}
      </div>
    </Field>
  )

  const enableField = (
    <Field className="md:col-span-2">
      <label htmlFor="sb-trade-enabled" className="flex w-max max-w-full cursor-pointer items-center gap-2 pt-1 text-[12.5px] font-medium text-ink2">
        <Checkbox id="sb-trade-enabled" checked={tradeEnabled} onCheckedChange={(c) => setTradeEnabled(c === true)} />
        Enable trading immediately (start engine on this script)
      </label>
    </Field>
  )

  let content: ReactNode = null

  if (type === 'Scalping') {
    content = (
      <>
        <FormSectionTitle>Strategy Selection</FormSectionTitle>
        <FSelect label="Strategy" value={f.strategy} onChange={(v) => set('strategy', v)} options={SCALPING_STRATEGIES} />
        <FSelect label="Exchange" value={f.exchange} onChange={(v) => set('exchange', v)} options={['NFO', 'NSE', 'BSE', 'BFO', 'MCX']} />
        <FSelect label="Instrument" value={f.instrument} onChange={(v) => set('instrument', v)} options={['FUTIDX', 'FUTSTK', 'OPTIDX', 'OPTSTK', 'INDEX']} />
        <FInput label="Symbol" value={f.symbol} onChange={(v) => set('symbol', v)} />

        <FormSectionTitle>Entry Rule</FormSectionTitle>
        <FSelect label="Transaction Type" value={f.trade_type} onChange={(v) => set('trade_type', v)} options={['BUY', 'SELL']} />
        <FSelect label="Position Type" value={f.fixed_sm} onChange={(v) => set('fixed_sm', v)} options={['Single', 'Multiple']} />
        <FInput label="First Trade Lower Range" value={f.entry_price} onChange={(v) => set('entry_price', v)} />
        <FInput label="First Trade Higher Range" value={f.entry_range} onChange={(v) => set('entry_range', v)} />
        <FInput label="Lower Range" value={f.lower_range} onChange={(v) => set('lower_range', v)} />
        <FInput label="Higher Range" value={f.higher_range} onChange={(v) => set('higher_range', v)} />
        <FSelect label="Order Type" value={f.order_type} onChange={(v) => set('order_type', v)} options={['Pending', 'Market']} />
        <FSelect label="Product Type" value={f.product_type} onChange={(v) => set('product_type', v)} options={['Intraday', 'Delivery']} />

        <FormSectionTitle>Lot Sizing — Single / Multiple Lots</FormSectionTitle>
        <FInput label="Base Lot Qty (Lot 1)" type="number" min={1} value={f.qty} onChange={(v) => set('qty', v)} />
        <FInput label="Multiple Lot 2 Qty" type="number" min={1} value={f.qty2} onChange={(v) => set('qty2', v)} />
        <FInput label="Multiple Lot 3 Qty" type="number" min={1} value={f.qty3} onChange={(v) => set('qty3', v)} />
        <FInput label="Max Lots per Cycle" type="number" min={1} value={f.max_lots} onChange={(v) => set('max_lots', v)} />
        <FInput label="Lot Multiplier" type="number" min={1} step={0.5} value={f.lot_multiplier} onChange={(v) => set('lot_multiplier', v)} />

        <FormSectionTitle>Exit Rule &amp; Risk Management — Target-1 / 2 / 3, Step-Up</FormSectionTitle>
        <FSelect label="Measurement Type" value={f.ts_type} onChange={(v) => set('ts_type', v)} options={['Point', 'Percentage']} />
        <FInput label="Target-1" value={f.target} onChange={(v) => set('target', v)} />
        <FInput label="Target-2" value={f.target2} onChange={(v) => set('target2', v)} />
        <FInput label="Target-3" value={f.target3} onChange={(v) => set('target3', v)} />
        <FInput label="StopLoss / Re-entry" value={f.sl} onChange={(v) => set('sl', v)} />
        <FInput label="StopLoss 2" value={f.sl2} onChange={(v) => set('sl2', v)} />
        <FInput label="Trailing SL (points)" value={f.trail_sl} onChange={(v) => set('trail_sl', v)} />
        <FSelect
          label="Target Type"
          value={f.target_selection}
          onChange={(v) => set('target_selection', v)}
          options={['Fixed Target', 'Entry Wise Target', 'Average Target', 'Entry Wise SL', 'Trailing Target']}
        />
        <FInput label="Step-Up (points)" value={f.step_up} onChange={(v) => set('step_up', v)} />
        <FSelect label="Step-Up Type" value={f.step_up_type} onChange={(v) => set('step_up_type', v)} options={['None', 'Trailing', 'Fixed']} />
        <FInput label="Step-Up Trigger (points)" value={f.step_up_trigger} onChange={(v) => set('step_up_trigger', v)} />
        <FInput label="Step-Up After Cycles" type="number" min={0} value={f.step_up_after} onChange={(v) => set('step_up_after', v)} />

        <FormSectionTitle>Cycle Limits &amp; Time Window</FormSectionTitle>
        <FInput label="Cycle Limit (max cycles)" type="number" min={1} value={f.cycle_limit} onChange={(v) => set('cycle_limit', v)} />
        <FInput label="Cycle Cooldown (sec)" type="number" min={0} value={f.cycle_cooldown} onChange={(v) => set('cycle_cooldown', v)} />
        <FInput label="Trades Per Day" type="number" min={1} value={f.trade_count} onChange={(v) => set('trade_count', v)} />
        <FInput label="Max Profit (₹, 0=off)" value={f.max_profit} onChange={(v) => set('max_profit', v)} />
        <FInput label="Max Loss (₹, 0=off)" value={f.max_loss} onChange={(v) => set('max_loss', v)} />
        <FInput label="Entry Time" value={f.entry_time} onChange={(v) => set('entry_time', v)} />
        <FInput label="Exit Time" value={f.exit_time} onChange={(v) => set('exit_time', v)} />
        <FSelect label="Exit Day" value={f.exit_day} onChange={(v) => set('exit_day', v)} options={['Intraday', 'Delivery']} />
        <FSelect label="Trade Execution" value={f.trade_execution} onChange={(v) => set('trade_execution', v)} options={['Mock Trade', 'Live Trade']} />
        <FInput label="Unique Name" value={f.group} onChange={() => undefined} readOnly />

        {workingDaysField}
        {enableField}
      </>
    )
  } else if (type === 'Option Strategy') {
    content = (
      <>
        <FormSectionTitle>Strategy Selection</FormSectionTitle>
        <FSelect
          label="Option Template (Strategy)"
          value={f.strategy}
          onChange={onOptionTemplateChange}
          options={OPTION_STRATEGIES}
          className="md:col-span-2"
        />
        <div className="text-[11.5px] text-muted md:col-span-2">
          <b className="text-ink2">{f.strategy}</b> template loaded — {legs.length} legs pre-configured below. Adjust each leg&apos;s action, CE/PE,
          strike rule, lots, expiry &amp; shift below.
        </div>
        <FSelect label="Risk Handle (ETPattern)" value={f.etpattern} onChange={(v) => set('etpattern', v)} options={['Leg vice', 'Future', 'Premium Addition']} />
        <FSelect label="Category (stretegytag)" value={f.category} onChange={(v) => set('category', v)} options={['Bearish', 'Bullish', 'Neutral', 'Volatile']} />
        <FSelect label="Exchange" value={f.exchange} onChange={(v) => set('exchange', v)} options={['NFO', 'BFO', 'MCX']} />
        <FInput label="Symbol" value={f.symbol} onChange={(v) => set('symbol', v)} />
        <FSelect label="Instrument" value={f.instrument} onChange={(v) => set('instrument', v)} options={['FUTIDX', 'FUTSTK', 'OPTIDX', 'OPTSTK']} />
        <FInput label="Fund Required" value={f.fund} onChange={(v) => set('fund', v)} />

        <FormSectionTitle>
          Option Leg Builder{' '}
          <span className="ml-1 text-[11px] font-medium normal-case tracking-normal text-muted">
            · {legs.length} leg{legs.length === 1 ? '' : 's'} configured
          </span>
        </FormSectionTitle>
        <div className="overflow-x-auto rounded-[10px] border border-line bg-soft p-2.5 md:col-span-2">
          <Table className="min-w-[760px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>#</TH>
                <TH>Action</TH>
                <TH>Type</TH>
                <TH>Strike Rule</TH>
                <TH>Lots</TH>
                <TH>Expiry</TH>
                <TH>Shift (pts)</TH>
                <TH />
              </TR>
            </THead>
            <TBody>
              {legs.map((l, i) => (
                <TR key={i}>
                  <TD className="text-muted">{i + 1}</TD>
                  <TD>
                    <NativeSelect value={l.action} onChange={(e) => updateLeg(i, 'action', e.target.value)} className="h-8 min-w-[78px] px-2 py-0 text-xs">
                      {LEG_ACTIONS.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </NativeSelect>
                  </TD>
                  <TD>
                    <NativeSelect value={l.opt} onChange={(e) => updateLeg(i, 'opt', e.target.value)} className="h-8 min-w-[64px] px-2 py-0 text-xs">
                      {LEG_TYPES.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </NativeSelect>
                  </TD>
                  <TD>
                    <NativeSelect value={l.rule} onChange={(e) => updateLeg(i, 'rule', e.target.value)} className="h-8 min-w-[112px] px-2 py-0 text-xs">
                      {LEG_RULES.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </NativeSelect>
                  </TD>
                  <TD>
                    <Input type="number" min={1} step={1} value={l.lots} onChange={(e) => updateLeg(i, 'lots', e.target.value)} className="h-8 w-[70px] px-2 py-1 text-xs" />
                  </TD>
                  <TD>
                    <NativeSelect value={l.expiry || 'Weekly'} onChange={(e) => updateLeg(i, 'expiry', e.target.value)} className="h-8 min-w-[112px] px-2 py-0 text-xs">
                      {LEG_EXPIRIES.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </NativeSelect>
                  </TD>
                  <TD>
                    <Input type="number" step={1} value={l.shift} onChange={(e) => updateLeg(i, 'shift', e.target.value)} className="h-8 w-[70px] px-2 py-1 text-xs" />
                  </TD>
                  <TD>
                    <Button variant="dangerSoft" size="xs" onClick={() => removeLeg(i)} title="Remove leg" aria-label="Remove leg">
                      <X className="size-3" />
                    </Button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button variant="outline" size="xs" onClick={addLeg}>
              <Plus className="size-3" /> Add Leg
            </Button>
            <span className="text-[11px] text-muted">
              Strike rules: ATM · ATM+D (OTM call) · ATM-D (OTM put) · ATM+DEEP · ATM-DEEP (far wings) · STRADDLE · PREMIUM
            </span>
          </div>
        </div>

        <FormSectionTitle>Strike Selection &amp; Expiry</FormSectionTitle>
        <FSelect
          label="Strike Type"
          value={f.strike_type}
          onChange={(v) => set('strike_type', v)}
          options={['Depth_of_Strike', 'Straddle_Width', 'Premium_Range', 'Per_ATM']}
        />
        <FInput label="Depth of Strike" value={f.depth} onChange={(v) => set('depth', v)} />
        <FInput label="Deep Strike" value={f.deep} onChange={(v) => set('deep', v)} />
        <FInput label="Lower Range" value={f.lower_range} onChange={(v) => set('lower_range', v)} />
        <FInput label="Higher Range" value={f.higher_range} onChange={(v) => set('higher_range', v)} />
        <FInput label="Shifting Point" value={f.shifting_point} onChange={(v) => set('shifting_point', v)} />
        <FSelect label="Expiry Type" value={f.expiry_type} onChange={(v) => set('expiry_type', v)} options={LEG_EXPIRIES} />
        <FInput label="Expiry Date" type="date" value={f.expiry} onChange={(v) => set('expiry', v)} />
        <FInput label="Lot Size" type="number" min={1} value={f.lot} onChange={(v) => set('lot', v)} />
        <FSelect label="Product Type" value={f.product_type} onChange={(v) => set('product_type', v)} options={['Intraday', 'Delivery']} />

        <FormSectionTitle>Ladder / Ratio Settings</FormSectionTitle>
        <FSelect label="Ladder Legs" value={f.ladder_legs} onChange={(v) => set('ladder_legs', v)} options={['3', '4']} />
        <FInput label="Ladder / Ratio (e.g. 1:2:1)" value={f.ladder_ratio} onChange={(v) => set('ladder_ratio', v)} />
        <FInput label="Ladder Width (points)" value={f.ladder_width} onChange={(v) => set('ladder_width', v)} />
        <FInput label="Ladder Shift (points)" value={f.ladder_shift} onChange={(v) => set('ladder_shift', v)} />
        <FInput label="Ratio Multiplier" type="number" min={1} step={1} value={f.ratio_multiplier} onChange={(v) => set('ratio_multiplier', v)} />

        <FormSectionTitle>Four-Leg Settings (Iron Condor / Butterfly / Four-Leg)</FormSectionTitle>
        <FSelect
          label="Four-Leg Mode"
          value={f.four_leg_mode}
          onChange={(v) => set('four_leg_mode', v)}
          options={['Iron Condor', 'Iron Butterfly', 'Custom 4-Leg']}
        />
        <FInput label="Wing Width (points)" value={f.wing_width} onChange={(v) => set('wing_width', v)} />
        <FInput label="Inner Width (points)" value={f.inner_width} onChange={(v) => set('inner_width', v)} />
        <FInput label="Leg 2 Offset" type="number" step={1} value={f.leg2_offset} onChange={(v) => set('leg2_offset', v)} />
        <FInput label="Leg 3 Offset" type="number" step={1} value={f.leg3_offset} onChange={(v) => set('leg3_offset', v)} />
        <FInput label="Leg 4 Offset" type="number" step={1} value={f.leg4_offset} onChange={(v) => set('leg4_offset', v)} />

        <FormSectionTitle>Shifting Strategy Settings (Short / Long Shifting)</FormSectionTitle>
        <FSelect label="Shift Direction" value={f.shift_direction} onChange={(v) => set('shift_direction', v)} options={['Both', 'Up', 'Down']} />
        <FInput label="Shift Trigger (points)" value={f.shift_trigger} onChange={(v) => set('shift_trigger', v)} />
        <FInput label="Shift Points" value={f.shift_points} onChange={(v) => set('shift_points', v)} />
        <FInput label="Shift Lots" type="number" min={1} value={f.shift_lots} onChange={(v) => set('shift_lots', v)} />
        <FInput label="Max Shifts" type="number" min={0} value={f.max_shifts} onChange={(v) => set('max_shifts', v)} />
        <FSelect label="Re-entry After Shift" value={f.reentry} onChange={(v) => set('reentry', v)} options={['No', 'Once', 'Yes']} />

        <FormSectionTitle>Exit Rule &amp; Risk Management</FormSectionTitle>
        <FSelect label="Measurement Type" value={f.ts_type} onChange={(v) => set('ts_type', v)} options={['Point', 'Percentage']} />
        <FInput label="Target" value={f.target} onChange={(v) => set('target', v)} />
        <FInput label="StopLoss" value={f.sl} onChange={(v) => set('sl', v)} />
        <FInput label="Lot / Quantity" value={f.qty} onChange={(v) => set('qty', v)} />
        <FInput label="Trades Per Day" value={f.trade_count} onChange={(v) => set('trade_count', v)} />
        <FInput label="Max Profit (₹, 0=off)" value={f.max_profit} onChange={(v) => set('max_profit', v)} />
        <FInput label="Max Loss (₹, 0=off)" value={f.max_loss} onChange={(v) => set('max_loss', v)} />
        <FSelect label="Exit Rule" value={f.exit_rule} onChange={(v) => set('exit_rule', v)} options={['Normal', 'Cost to Cost', 'Target SL', 'Trailing']} />

        <FormSectionTitle>Time Duration &amp; Other Parameters</FormSectionTitle>
        <FInput label="Entry Time" value={f.entry_time} onChange={(v) => set('entry_time', v)} />
        <FInput label="Exit Time" value={f.exit_time} onChange={(v) => set('exit_time', v)} />
        <FSelect label="Exit Day" value={f.exit_day} onChange={(v) => set('exit_day', v)} options={['Intraday', 'Delivery']} />
        <FSelect label="Trade Execution" value={f.trade_execution} onChange={(v) => set('trade_execution', v)} options={['Mock Trade', 'Live Trade']} />
        <FInput label="Unique Name" value={f.group} onChange={() => undefined} readOnly />

        {workingDaysField}
        {enableField}
      </>
    )
  } else if (type === 'Indicator') {
    const preset = SB_INDICATOR_PRESETS[f.strategy] || SB_INDICATOR_PRESETS['Indicator']
    content = (
      <>
        <FormSectionTitle>Indicator / Golden Strategy Selection</FormSectionTitle>
        <FSelect label="Strategy / Template" value={f.strategy} onChange={onIndicatorStrategyChange} options={SB_GOLDEN_STRATEGIES} />
        <FSelect label="Timeframe (min)" value={f.timeframe} onChange={(v) => set('timeframe', v)} options={['1', '3', '5', '15', '30', '60']} />
        <FSelect label="Exchange" value={f.exchange} onChange={(v) => set('exchange', v)} options={['NFO', 'NSE', 'BSE', 'BFO', 'MCX']} />
        <FSelect label="Instrument" value={f.instrument} onChange={(v) => set('instrument', v)} options={['FUTIDX', 'FUTSTK', 'OPTIDX', 'OPTSTK', 'INDEX']} />
        <FInput label="Symbol" value={f.symbol} onChange={(v) => set('symbol', v)} />
        <FSelect
          label="Option Type"
          value={f.option_type}
          onChange={(v) => set('option_type', v)}
          options={[
            ['', '— Future / Cash'],
            ['CE', 'CE'],
            ['PE', 'PE'],
          ]}
        />
        <div className="text-[11.5px] text-muted md:col-span-2">
          <b className="text-ink2">{f.strategy} template:</b> {preset.desc || ''} Indicator parameters loaded below — tune them before saving.
        </div>

        <FormSectionTitle>Indicator Parameters</FormSectionTitle>
        <FInput label="Fast EMA" type="number" value={f.fast_ema} onChange={(v) => set('fast_ema', v)} />
        <FInput label="Slow EMA" type="number" value={f.slow_ema} onChange={(v) => set('slow_ema', v)} />
        <FInput label="MACD Fast" type="number" value={f.macd_fast} onChange={(v) => set('macd_fast', v)} />
        <FInput label="MACD Slow" type="number" value={f.macd_slow} onChange={(v) => set('macd_slow', v)} />
        <FInput label="MACD Signal" type="number" value={f.macd_signal} onChange={(v) => set('macd_signal', v)} />
        <FInput label="RSI Period" type="number" value={f.rsi_period} onChange={(v) => set('rsi_period', v)} />
        <FInput label="Momentum Period" type="number" value={f.momentum_period} onChange={(v) => set('momentum_period', v)} />
        <FInput label="DMI / ADX Period" type="number" value={f.adx_period} onChange={(v) => set('adx_period', v)} />
        <FInput label="ADX Threshold" type="number" value={f.adx_threshold} onChange={(v) => set('adx_threshold', v)} />
        <FInput label="SuperTrend Period" type="number" value={f.supertrend_period} onChange={(v) => set('supertrend_period', v)} />
        <FInput label="SuperTrend Multiplier" type="number" step={0.1} value={f.supertrend_multiplier} onChange={(v) => set('supertrend_multiplier', v)} />

        <FormSectionTitle>Entry &amp; Exit Rules</FormSectionTitle>
        <FSelect label="Transaction Type" value={f.trade_type} onChange={(v) => set('trade_type', v)} options={['BUY', 'SELL']} />
        <FSelect label="Strike Type" value={f.strike_type} onChange={(v) => set('strike_type', v)} options={['Depth_of_Strike', 'Per_ATM', 'Premium_Range']} />
        <FInput label="Depth" type="number" value={f.depth} onChange={(v) => set('depth', v)} />
        <FInput label="Deep" type="number" value={f.deep} onChange={(v) => set('deep', v)} />
        <FSelect label="Measurement Type" value={f.ts_type} onChange={(v) => set('ts_type', v)} options={['Point', 'Percentage']} />
        <FInput label="Target" value={f.target} onChange={(v) => set('target', v)} />
        <FInput label="Target 2" value={f.target1} onChange={(v) => set('target1', v)} />
        <FInput label="Target 3" value={f.target2} onChange={(v) => set('target2', v)} />
        <FInput label="StopLoss" value={f.sl} onChange={(v) => set('sl', v)} />
        <FInput label="StopLoss 2" value={f.sl1} onChange={(v) => set('sl1', v)} />
        <FInput label="StopLoss 3" value={f.sl2} onChange={(v) => set('sl2', v)} />
        <FInput label="Qty / Lot 1" value={f.qty} onChange={(v) => set('qty', v)} />
        <FInput label="Lot 2" value={f.qty1} onChange={(v) => set('qty1', v)} />
        <FInput label="Lot 3" value={f.qty2} onChange={(v) => set('qty2', v)} />
        <FInput label="Trades Per Day" value={f.trade_count} onChange={(v) => set('trade_count', v)} />
        <FInput label="Max Profit (₹, 0=off)" value={f.max_profit} onChange={(v) => set('max_profit', v)} />
        <FInput label="Max Loss (₹, 0=off)" value={f.max_loss} onChange={(v) => set('max_loss', v)} />
        <FSelect label="Exit Rule" value={f.exit_rule} onChange={(v) => set('exit_rule', v)} options={['Normal', 'Trailing SL', 'Cost to Cost']} />

        <FormSectionTitle>Time Duration &amp; Other Parameters</FormSectionTitle>
        <FInput label="Entry Time" value={f.entry_time} onChange={(v) => set('entry_time', v)} />
        <FInput label="Exit Time" value={f.exit_time} onChange={(v) => set('exit_time', v)} />
        <FSelect label="Exit Day" value={f.exit_day} onChange={(v) => set('exit_day', v)} options={['Intraday', 'Delivery']} />
        <FSelect label="Trade Execution" value={f.trade_execution} onChange={(v) => set('trade_execution', v)} options={['Mock Trade', 'Live Trade']} />
        <FSelect label="Order Type" value={f.order_type} onChange={(v) => set('order_type', v)} options={['Market', 'Pending']} />
        <FInput label="Unique Name" value={f.group} onChange={() => undefined} readOnly />

        {workingDaysField}
        {enableField}
      </>
    )
  } else if (type === 'ChartingPlatform') {
    content = (
      <>
        <FormSectionTitle>ChartingPlatform Strategy Selection</FormSectionTitle>
        <FSelect
          label="Strategy"
          value={f.strategy}
          onChange={(v) => set('strategy', v)}
          options={[
            ['ChartingPlatform', 'ChartingPlatform'],
            ['ChartingPattern', 'ChartingPattern'],
            ['Cash', 'Cash (Equity)'],
          ]}
        />
        <FSelect label="Timeframe (min)" value={f.timeframe} onChange={(v) => set('timeframe', v)} options={['1', '3', '5', '15', '30', '60']} />
        <FSelect label="Exchange" value={f.exchange} onChange={(v) => set('exchange', v)} options={['NSE', 'NFO', 'BFO', 'MCX']} />
        <FSelect
          label="Segment"
          value={f.segment}
          onChange={(v) => set('segment', v)}
          options={['NSE_Option', 'BSE_Option', 'MCX_Option', 'NSE_Future', 'BSE_Future', 'MCX_Future', 'Cash']}
        />
        <FSelect label="Instrument" value={f.instrument} onChange={(v) => set('instrument', v)} options={['OPTIDX', 'FUTIDX', 'OPTSTK', 'FUTSTK', 'INDEX', 'EQ']} />
        <FSelect
          label="Option Type"
          value={f.option_type}
          onChange={(v) => set('option_type', v)}
          options={[
            ['', '—'],
            ['CE', 'CE'],
            ['PE', 'PE'],
          ]}
        />

        <FormSectionTitle>Signals Configuration — Strategy Tag · MT4 / Option Chain · Index · Trade Mode</FormSectionTitle>
        <FSelect label="Index *" value={f.index} onChange={(v) => setF((prev) => ({ ...prev, index: v, symbol: v }))} options={SIG_INDEX_LIST} />
        <FInput label="Symbol *" value={f.symbol} onChange={(v) => set('symbol', v)} />
        <FSelect label="Strategy Tag" value={f.strategy_tag} onChange={(v) => set('strategy_tag', v)} options={['All', ...SIG_TAG_LIST]} />
        <FSelect
          label="Data Source"
          value={f.data_source}
          onChange={(v) => set('data_source', v)}
          options={[
            ['Option Chain', 'Option Chain'],
            ['MT4', 'MT4'],
          ]}
        />
        <FSelect
          label="Trade Mode"
          value={f.trade_mode}
          onChange={(v) => setF((prev) => ({ ...prev, trade_mode: v, trade_execution: v === 'LiveTrade' ? 'Live Trade' : 'Mock Trade' }))}
          options={[
            ['LiveTrade', 'LiveTrade'],
            ['PaperTrade', 'PaperTrade (Paper / Mock)'],
          ]}
        />
        <FSelect label="Expiry Type" value={f.expiry_type} onChange={(v) => set('expiry_type', v)} options={LEG_EXPIRIES} />
        <FInput label="Expiry Date" type="date" value={f.expiry} onChange={(v) => set('expiry', v)} />

        <FormSectionTitle>Strike, Exit &amp; Risk Management</FormSectionTitle>
        <FSelect
          label="Strike Type"
          value={f.strike_type}
          onChange={(v) => set('strike_type', v)}
          options={['Depth_of_Strike', 'Per_ATM', 'Premium_Range', 'Straddle_Width']}
        />
        <FInput label="Depth" type="number" value={f.depth} onChange={(v) => set('depth', v)} />
        <FInput label="Deep" type="number" value={f.deep} onChange={(v) => set('deep', v)} />
        <FSelect label="Measurement Type" value={f.ts_type} onChange={(v) => set('ts_type', v)} options={['Point', 'Percentage']} />
        <FInput label="Target" value={f.target} onChange={(v) => set('target', v)} />
        <FInput label="StopLoss" value={f.sl} onChange={(v) => set('sl', v)} />
        <FInput label="Qty / Lots" type="number" min={1} value={f.qty} onChange={(v) => set('qty', v)} />
        <FInput label="Lot Multiplier" type="number" min={1} step={0.5} value={f.lot_multiplier} onChange={(v) => set('lot_multiplier', v)} />
        <FInput label="Trades Per Day" type="number" min={1} value={f.trade_count} onChange={(v) => set('trade_count', v)} />
        <FInput label="Max Profit (₹, 0=off)" value={f.max_profit} onChange={(v) => set('max_profit', v)} />
        <FInput label="Max Loss (₹, 0=off)" value={f.max_loss} onChange={(v) => set('max_loss', v)} />
        <FSelect label="Exit Rule" value={f.exit_rule} onChange={(v) => set('exit_rule', v)} options={['Normal', 'Trailing SL', 'Target SL']} />
        <FSelect label="Product Type" value={f.product_type} onChange={(v) => set('product_type', v)} options={['Intraday', 'Delivery']} />

        <FormSectionTitle>Time Duration &amp; Other Parameters</FormSectionTitle>
        <FInput label="Entry Time" value={f.entry_time} onChange={(v) => set('entry_time', v)} />
        <FInput label="Exit Time" value={f.exit_time} onChange={(v) => set('exit_time', v)} />
        <FSelect label="Exit Day" value={f.exit_day} onChange={(v) => set('exit_day', v)} options={['Intraday', 'Delivery']} />
        <FSelect label="Trade Execution" value={f.trade_execution} onChange={(v) => set('trade_execution', v)} options={['Mock Trade', 'Live Trade']} />
        <FSelect label="Order Type" value={f.order_type} onChange={(v) => set('order_type', v)} options={['Market', 'Pending']} />
        <FInput label="Unique Name" value={f.group} onChange={() => undefined} readOnly />

        {workingDaysField}
        {enableField}
      </>
    )
  } else {
    content = (
      <>
        <FormSectionTitle>Strategy Selection</FormSectionTitle>
        <FSelect
          label="Pattern Type (Strategy)"
          value={f.pattern_type}
          onChange={(v) => set('pattern_type', v)}
          options={[
            ['CandlestickPattern', 'Candlestick Pattern'],
            ['ChartingPattern', 'Charting Pattern'],
          ]}
        />
        <FSelect label="Exchange" value={f.exchange} onChange={(v) => set('exchange', v)} options={['NFO', 'NSE', 'BSE', 'BFO', 'MCX']} />
        <FSelect label="Instrument" value={f.instrument} onChange={(v) => set('instrument', v)} options={['FUTIDX', 'FUTSTK', 'OPTIDX', 'OPTSTK']} />
        <FInput label="Symbol" value={f.symbol} onChange={(v) => set('symbol', v)} />

        <FormSectionTitle>Pattern Settings</FormSectionTitle>
        <FSelect label="Time Frame" value={f.timeframe} onChange={(v) => set('timeframe', v)} options={['1', '3', '5', '15', '30']} />
        <FSelect
          label="Market-wise"
          value={f.marketwise}
          onChange={(v) => set('marketwise', v)}
          options={[
            ['All', 'All'],
            ['Bullish', 'Bullish'],
            ['Bearish', 'Bearish'],
            ['Continuation', 'Continuation'],
          ]}
        />
        <FSelect label="Pattern Name" value={f.pattern} onChange={(v) => set('pattern', v)} options={CANDLE_PATTERNS} />
        <FSelect label="Transaction Type" value={f.trade_type} onChange={(v) => set('trade_type', v)} options={['BUY', 'SELL']} />
        <FSelect
          label="Sell Entry (2nd pattern)"
          value={f.show_second}
          onChange={(v) => set('show_second', v)}
          options={[
            ['No', 'Disabled'],
            ['Yes', 'Enabled'],
          ]}
        />
        <FSelect label="Transaction Type 2" value={f.trade_type2} onChange={(v) => set('trade_type2', v)} options={['SELL', 'BUY']} />

        <FormSectionTitle>Exit Rule &amp; Risk Management</FormSectionTitle>
        <FSelect label="Measurement Type" value={f.ts_type} onChange={(v) => set('ts_type', v)} options={['Point', 'Percantage']} />
        <FInput label="Target" value={f.target} onChange={(v) => set('target', v)} />
        <FInput label="StopLoss" value={f.sl} onChange={(v) => set('sl', v)} />
        <FInput label="Quantity / Lot" value={f.qty} onChange={(v) => set('qty', v)} />
        <FInput label="Trades Per Day" value={f.trade_count} onChange={(v) => set('trade_count', v)} />
        <FSelect
          label="Reversal Exit"
          value={f.reversal_exit}
          onChange={(v) => set('reversal_exit', v)}
          options={[
            ['Yes', 'Yes'],
            ['No', 'No'],
          ]}
        />

        <FormSectionTitle>Time Duration &amp; Other Parameters</FormSectionTitle>
        <FInput label="Entry Time" value={f.entry_time} onChange={(v) => set('entry_time', v)} />
        <FInput label="Exit Time" value={f.exit_time} onChange={(v) => set('exit_time', v)} />
        <FSelect label="Exit Day" value={f.exit_day} onChange={(v) => set('exit_day', v)} options={['Intraday', 'Delivery']} />
        <FSelect label="Trade Execution" value={f.trade_execution} onChange={(v) => set('trade_execution', v)} options={['Mock Trade', 'Live Trade']} />
        <FInput label="Group" value={f.group} onChange={() => undefined} readOnly />

        {workingDaysField}
        {enableField}
      </>
    )
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={
        <>
          <FileText className="size-4 text-teal" /> Add Script — {type} <Badge variant="teal">{groupName}</Badge>
        </>
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="teal" size="sm" onClick={() => void saveScript()} disabled={saving}>
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Add Script
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void saveScript()
        }}
      >
        <FormGrid>{content}</FormGrid>
      </form>
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Strategy Details modal                                              */
/* ------------------------------------------------------------------ */

function BotDetailsModal({
  group,
  canManage,
  onClose,
  onAddScript,
  onSquareOff,
}: {
  group: BotGroup
  canManage: boolean
  onClose: () => void
  onAddScript: (g: BotGroup) => void
  onSquareOff: (g: BotGroup) => void
}) {
  const [loading, setLoading] = useState(true)
  const [scripts, setScripts] = useState<BotScript[]>([])
  const [playbooks, setPlaybooks] = useState<Record<string, any>>({})

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const d = await api('/groupstrategies', 'POST', { Group: group.group_name, Strategy: group.strategy_type })
      if (cancelled) return
      const list: BotScript[] = (d && d.Data) || []
      const pbMap: Record<string, any> = {}
      if (group.strategy_type === 'Option Strategy') {
        for (const s of list) {
          const name = s.STG || s.strategy || s.Strategy
          if (name && !pbMap[name]) {
            const pb = await api('/Option_Detail', 'POST', { StrategyName: name })
            if (cancelled) return
            if (pb && pb.data && pb.data[0]) pbMap[name] = pb.data[0]
          }
        }
      }
      if (cancelled) return
      setScripts(list)
      setPlaybooks(pbMap)
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [group.id, group.group_name, group.strategy_type])

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={
        <>
          <FileText className="size-4 text-teal" /> Strategy Details{' '}
          <Badge variant="blue" className="rounded-full px-3 py-1 text-[11px]">
            {group.group_name}
          </Badge>
        </>
      }
      footer={
        <>
          {canManage && (
            <>
              <Button variant="teal" size="sm" onClick={() => onAddScript(group)}>
                <Plus className="size-3.5" /> Add Script
              </Button>
              <Button variant="amber" size="sm" onClick={() => onSquareOff(group)}>
                <Square className="size-3.5" /> Square off
              </Button>
            </>
          )}
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Badge variant="teal" className="px-3.5 py-1 text-[12.5px]">
          {group.group_name}
        </Badge>
        <Badge variant="gray">{group.strategy_type}</Badge>
        <Badge variant="gray">₹{Number(group.fund_requirement || 0).toLocaleString('en-IN')} fund</Badge>
        <Badge variant="gray">Risk {group.risk || 0}%</Badge>
      </div>
      <div className="mb-3 text-xs text-muted">{group.message || ''}</div>

      {loading ? (
        <div className="py-9 text-center text-xs text-muted">
          <Loader2 className="mx-auto mb-2 size-5 animate-spin text-teal" />
          Loading scripts…
        </div>
      ) : !scripts.length ? (
        <div className="rounded-xl border border-line bg-card">
          <EmptyState
            icon={<FileText />}
            title="No scripts in this bot yet"
            sub={`Use "+ Add Script" to attach a ${group.strategy_type} script.`}
          />
        </div>
      ) : (
        scripts.map((s, idx) => {
          const cfg: Record<string, any> = s.config || {}
          const name = s.STG || s.strategy || s.Strategy || 'Script'
          const entries = Object.entries(cfg).filter(
            ([k, v]) => !['legs'].includes(k) && v !== null && v !== undefined && String(v) !== '' && typeof v !== 'object',
          )
          const workingDays = Array.isArray(cfg.working_days) ? cfg.working_days : null
          const strategyTags = Array.isArray(cfg.strategy_tags) ? cfg.strategy_tags : null
          const legs: any[] = Array.isArray(cfg.legs) ? cfg.legs : []
          const pb = group.strategy_type === 'Option Strategy' ? playbooks[s.STG || s.strategy || s.Strategy] : null
          return (
            <div key={s.id ?? idx} className="mb-2.5 rounded-xl border border-line bg-card px-3.5 py-3">
              <h4 className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-sm font-extrabold text-ink">
                <span>{name}</span>
                <Badge variant={s.Trading ? 'green' : 'gray'}>
                  {s.Trading ? 'Running' : 'Paused'} · {s.TaskStatus || 'AddScript'}
                </Badge>
              </h4>
              <div className="grid grid-cols-1 gap-x-3 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {entries.map(([k, v]) => (
                  <div key={k} className="rounded-[7px] border border-line2 bg-soft px-2 py-[5px]">
                    <div className="text-[9.5px] font-bold uppercase tracking-[.4px] text-muted">{k.replace(/_/g, ' ')}</div>
                    <div className="break-words text-xs font-bold text-ink">{String(v)}</div>
                  </div>
                ))}
                {workingDays && (
                  <div className="rounded-[7px] border border-line2 bg-soft px-2 py-[5px]">
                    <div className="text-[9.5px] font-bold uppercase tracking-[.4px] text-muted">working days</div>
                    <div className="break-words text-xs font-bold text-ink">{workingDays.join(', ')}</div>
                  </div>
                )}
                {strategyTags && (
                  <div className="rounded-[7px] border border-line2 bg-soft px-2 py-[5px]">
                    <div className="text-[9.5px] font-bold uppercase tracking-[.4px] text-muted">strategy tags</div>
                    <div className="break-words text-xs font-bold text-ink">{strategyTags.join(', ')}</div>
                  </div>
                )}
              </div>

              {legs.length > 0 && (
                <div className="mt-1.5 overflow-x-auto">
                  <div className="mb-1 mt-2 text-[11px] font-extrabold text-teal-d">OPTION LEGS ({legs.length})</div>
                  <Table className="min-w-[520px]">
                    <THead>
                      <TR className="hover:bg-transparent">
                        <TH>#</TH>
                        <TH>ACTION</TH>
                        <TH>TYPE</TH>
                        <TH>STRIKE RULE</TH>
                        <TH>LOTS</TH>
                        <TH>EXPIRY</TH>
                        <TH>SHIFT</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {legs.map((l, i) => (
                        <TR key={i}>
                          <TD>{i + 1}</TD>
                          <TD>
                            <Badge variant={l.action === 'BUY' ? 'green' : 'red'}>{l.action}</Badge>
                          </TD>
                          <TD>{l.opt}</TD>
                          <TD>{l.rule}</TD>
                          <TD>{l.lots}</TD>
                          <TD>{l.expiry || 'Weekly'}</TD>
                          <TD>{l.shift || 0}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </div>
              )}

              {pb && (
                <div className="mt-2.5 rounded-r-[10px] border-l-4 border-sky-500 bg-sky-50 px-3 py-2.5 dark:border-sky-400 dark:bg-sky-400/10">
                  <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-[.6px] text-sky-800 dark:text-sky-300">
                    Option Playbook — {name}
                  </div>
                  {PLAYBOOK_ROWS.map(([label, key]) => (
                    <div
                      key={key}
                      className="grid grid-cols-[130px_1fr] gap-1.5 border-b border-dashed border-sky-200 py-[3px] text-xs last:border-b-0 sm:grid-cols-[150px_1fr] dark:border-sky-400/20"
                    >
                      <b className="text-sky-900 dark:text-sky-200">{label}</b>
                      <span className="text-ink">{pb[key] || '-'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })
      )}
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Strategy Bot page                                                   */
/* ------------------------------------------------------------------ */

type BotModalState = { mode: 'add' } | { mode: 'edit'; group: BotGroup } | null

export function StrategyBotPage() {
  const role = useAuthStore((s) => s.user?.role)
  const readOnly = role === 'subadmin'

  const [groups, setGroups] = useState<BotGroup[]>([])
  const [loaded, setLoaded] = useState(false)
  const [activeTab, setActiveTab] = useState('Scalping')
  const [search, setSearch] = useState('')
  const [botModal, setBotModal] = useState<BotModalState>(null)
  const [scriptDraft, setScriptDraft] = useState<{ type: string; groupName: string } | null>(null)
  const [viewGroup, setViewGroup] = useState<BotGroup | null>(null)
  const [busyToggleId, setBusyToggleId] = useState<number | null>(null)

  async function loadGroups() {
    const d = await api('/admingrouptable')
    if (d && Array.isArray(d.Data)) {
      setGroups(d.Data)
    } else if (d && d.Status === false) {
      toast(d.message || 'Failed to load strategy bots', 'error')
    }
    setLoaded(true)
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const d = await api('/admingrouptable')
      if (cancelled) return
      if (d && Array.isArray(d.Data)) setGroups(d.Data)
      else if (d && d.Status === false) toast(d.message || 'Failed to load strategy bots', 'error')
      setLoaded(true)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const q = search.toLowerCase().trim()
  const list = groups.filter(
    (g) => g.strategy_type === activeTab && (!q || `${g.group_name || ''} ${g.message || ''}`.toLowerCase().includes(q)),
  )

  function setTab(tab: string) {
    setActiveTab(tab)
    setSearch('')
  }

  function openAddScript(g: BotGroup) {
    setViewGroup(null)
    setScriptDraft({ type: g.strategy_type, groupName: g.group_name })
  }

  async function handleBotCreated(type: string, groupName: string) {
    setBotModal(null)
    await loadGroups()
    setScriptDraft({ type, groupName })
  }

  async function handleBotSaved() {
    setBotModal(null)
    await loadGroups()
  }

  function handleDelete(g: BotGroup) {
    confirmDialog(
      'Delete Strategy Bot',
      <>
        Delete bot <b>{g.group_name}</b> and all its scripts? This cannot be undone.
      </>,
      async () => {
        const d = await api('/deletegroup?id=' + g.id, 'DELETE', {})
        if (d && d.Status) {
          toast('Bot deleted', 'success')
          await loadGroups()
        } else toast((d && d.message) || 'Failed', 'error')
      },
      'Yes, delete',
    )
  }

  async function handleToggle(g: BotGroup, start: boolean) {
    if (start && !(g.scripts || []).length) {
      toast('Add a script to this bot first', 'warn')
      return
    }
    if (busyToggleId !== null) return
    setBusyToggleId(g.id)
    const d = await api(start ? '/Continue' : '/Discontinue', 'POST', { group_id: g.id })
    setBusyToggleId(null)
    if (d && d.Status) {
      toast(start ? `Trading started for ${g.group_name}` : `Trading paused for ${g.group_name}`, start ? 'success' : 'warn')
      await loadGroups()
    } else toast((d && d.message) || 'Failed', 'error')
  }

  function handleSquareOff(g: BotGroup) {
    setViewGroup(null)
    void (async () => {
      const d = await api('/Squareoff', 'POST', { group_id: g.id })
      if (d && d.Status) {
        toast('Square-off executed for ' + g.group_name, 'success')
        await loadGroups()
      } else toast((d && d.message) || 'Failed', 'error')
    })()
  }

  return (
    <>
      <PageHeader title="Strategy Bot" crumb="Strategy Bot" sub="Create strategy bots, attach scripts and manage live trading" />

      {/* Family tabs */}
      <div className="mb-3.5 flex gap-3 overflow-x-auto pb-1.5">
        {SB_TABS.map((t) => {
          const active = activeTab === t.key
          const cnt = groups.filter((g) => g.strategy_type === t.key).length
          const TabIcon = t.icon
          return (
            <button
              key={t.key}
              type="button"
              aria-pressed={active}
              onClick={() => setTab(t.key)}
              className={cn(
                'flex min-w-[172px] flex-1 cursor-pointer items-center gap-2.5 rounded-[14px] border px-3.5 py-2.5 text-left transition-all',
                active
                  ? 'border-teal/45 bg-teal/5 shadow-[0_4px_14px_rgba(13,148,136,.12)]'
                  : 'border-line bg-card hover:border-teal/35',
              )}
            >
              <span
                className={cn(
                  'inline-flex size-[34px] shrink-0 items-center justify-center rounded-[10px]',
                  active ? 'brand-gradient text-white shadow-[0_3px_10px_rgba(13,148,136,.25)]' : 'border border-line2 bg-soft text-ink2',
                )}
              >
                <TabIcon className="size-4" />
              </span>
              <span className="min-w-0">
                <span className={cn('block whitespace-nowrap text-[13px] leading-tight', active ? 'font-extrabold text-teal-d' : 'font-bold text-ink2')}>
                  {t.label}
                </span>
                {active && (
                  <span className="mt-0.5 inline-block w-max rounded-full bg-teal/10 px-2 py-[1px] text-[10px] font-bold text-teal-d">Active</span>
                )}
              </span>
              <span className="ml-auto rounded-full bg-soft px-2 py-[2px] text-[11px] font-extrabold text-muted">{cnt}</span>
            </button>
          )
        })}
      </div>

      {/* Toolbar */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search Bots..." className="max-w-[300px]" />
        {!readOnly && (
          <Button variant="primary" onClick={() => setBotModal({ mode: 'add' })}>
            <Plus className="size-4" /> Add New Bot
          </Button>
        )}
        <span className="text-xs font-semibold text-muted">
          {list.length} bot{list.length === 1 ? '' : 's'}
        </span>
      </div>

      {/* Bot list */}
      {!loaded ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          <Loader2 className="mx-auto mb-2 size-5 animate-spin text-teal" />
          Loading strategy bots…
        </div>
      ) : !list.length ? (
        <div className="rounded-[14px] border border-line bg-card shadow-card">
          <EmptyState
            icon={<Inbox />}
            title="No Records Found"
            sub={
              readOnly
                ? 'No strategy bots in this category yet.'
                : `Click "+ Add New Bot" to create your first ${activeTab} bot.`
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-[18px] sm:grid-cols-2 xl:grid-cols-3">
          {list.map((g) => {
            const m = sbMeta(g.strategy_type)
            const trading = !!g.trading
            const risk = Number(g.risk || 0)
            const riskLabel = risk <= 20 ? 'Low (Conservative)' : risk > 50 ? 'Dynamic High' : 'Moderate'
            const scripts = g.scripts || []
            const TabIcon = m.icon
            const busy = busyToggleId === g.id
            return (
              <div
                key={g.id}
                className="flex min-w-0 flex-col overflow-hidden rounded-[14px] border border-line bg-card shadow-card transition-all hover:-translate-y-0.5 hover:shadow-[0_10px_26px_rgba(15,23,42,.09)]"
              >
                <div className="h-1 w-full" style={{ background: m.grad }} />
                <div className="flex flex-1 flex-col px-[18px] pb-3 pt-[15px]">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-md border px-2 py-[3px] font-mono text-[9.5px] font-extrabold tracking-[.5px]"
                      style={{ color: m.color, backgroundColor: m.color + '15', borderColor: m.color + '30' }}
                    >
                      <TabIcon className="size-3" /> {m.badge}
                    </span>
                    <span className="flex gap-1.5">
                      <button
                        type="button"
                        title="View Details"
                        aria-label="View Details"
                        onClick={() => setViewGroup(g)}
                        className="inline-flex size-7 cursor-pointer items-center justify-center rounded-[7px] border border-line bg-card text-ink2 transition-colors hover:border-teal/45 hover:bg-teal/5 hover:text-teal-d"
                      >
                        <Eye className="size-[13px]" />
                      </button>
                      {!readOnly && (
                        <>
                          <button
                            type="button"
                            title="Edit Bot"
                            aria-label="Edit Bot"
                            onClick={() => setBotModal({ mode: 'edit', group: g })}
                            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-[7px] border border-line bg-card text-ink2 transition-colors hover:border-teal/45 hover:bg-teal/5 hover:text-teal-d"
                          >
                            <Pencil className="size-[13px]" />
                          </button>
                          <button
                            type="button"
                            title="Delete Bot"
                            aria-label="Delete Bot"
                            onClick={() => handleDelete(g)}
                            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-[7px] border border-line bg-card text-ink2 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:hover:border-rose-400/30 dark:hover:bg-rose-400/10 dark:hover:text-rose-300"
                          >
                            <Trash2 className="size-[13px]" />
                          </button>
                        </>
                      )}
                    </span>
                  </div>

                  <div className="mb-2 flex items-start gap-2.5">
                    <div
                      className="flex size-9 shrink-0 items-center justify-center rounded-[10px]"
                      style={{ backgroundColor: m.color + '15', color: m.color }}
                    >
                      <TabIcon className="size-[17px]" />
                    </div>
                    <div className="min-w-0">
                      <div className="break-words text-[16.5px] font-extrabold leading-tight tracking-[-.2px] text-ink">{g.group_name}</div>
                      <div className="mt-0.5 font-mono text-[10.5px] font-semibold tracking-[.3px] text-muted">
                        {g.product_type || 'Intraday'} · {g.time_origin || 'Weekly'} · {scripts.length} script{scripts.length === 1 ? '' : 's'}
                      </div>
                    </div>
                  </div>

                  <p className="mb-3 line-clamp-2 min-h-[34px] text-xs leading-[1.45] text-muted">{g.message || 'No description provided.'}</p>

                  <div className="mb-2.5 grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-line bg-soft px-2.5 py-[7px]">
                      <div className="text-[9.5px] font-bold uppercase tracking-[.4px] text-muted">Fund Req.</div>
                      <div className="mt-px text-[13px] font-extrabold text-ink">₹{Number(g.fund_requirement || 0).toLocaleString('en-IN')}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-soft px-2.5 py-[7px]">
                      <div className="text-[9.5px] font-bold uppercase tracking-[.4px] text-muted">Risk Level</div>
                      <div className="mt-px text-[13px] font-extrabold text-ink">
                        {g.risk || 0}% <small className="ml-1 text-[10px] font-semibold text-muted">{riskLabel}</small>
                      </div>
                    </div>
                    <div className="rounded-lg border border-line bg-soft px-2.5 py-[7px]">
                      <div className="text-[9.5px] font-bold uppercase tracking-[.4px] text-muted">Time Horizon</div>
                      <div className="mt-px text-[13px] font-extrabold text-ink">{g.time_origin || '-'}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-soft px-2.5 py-[7px]">
                      <div className="text-[9.5px] font-bold uppercase tracking-[.4px] text-muted">Product</div>
                      <div className="mt-px text-[13px] font-extrabold text-ink">{g.product_type || '-'}</div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-line2 bg-soft/60 px-4 py-[9px]">
                  <span className="flex items-center text-[11px] font-bold text-ink2">
                    <span className={cn('mr-1.5 inline-block size-2 rounded-full', trading ? 'animate-live-dot bg-emerald-500' : 'bg-slate-400')} />
                    Engine: <b className={cn('ml-1', trading ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted')}>{trading ? 'ACTIVE' : 'PAUSED'}</b>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Button variant="outline" size="xs" onClick={() => setViewGroup(g)}>
                      Inspect <ChevronRight className="size-3" />
                    </Button>
                    {!readOnly && (
                      <Button
                        variant={trading ? 'danger' : 'teal'}
                        size="xs"
                        disabled={busy}
                        onClick={() => void handleToggle(g, !trading)}
                      >
                        {busy ? <Loader2 className="size-3 animate-spin" /> : trading ? <Pause className="size-3" /> : <Play className="size-3" />}
                        {trading ? 'Pause' : 'Start'}
                      </Button>
                    )}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {botModal && (
        <BotFormModal
          mode={botModal.mode}
          group={botModal.mode === 'edit' ? botModal.group : undefined}
          defaultType={activeTab}
          onClose={() => setBotModal(null)}
          onSaved={handleBotSaved}
          onCreated={handleBotCreated}
        />
      )}

      {scriptDraft && (
        <ScriptBuilderModal
          key={scriptDraft.type + '|' + scriptDraft.groupName}
          type={scriptDraft.type}
          groupName={scriptDraft.groupName}
          onClose={() => setScriptDraft(null)}
          onSaved={async () => {
            setScriptDraft(null)
            await loadGroups()
          }}
        />
      )}

      {viewGroup && (
        <BotDetailsModal
          group={viewGroup}
          canManage={!readOnly}
          onClose={() => setViewGroup(null)}
          onAddScript={openAddScript}
          onSquareOff={handleSquareOff}
        />
      )}
    </>
  )
}
