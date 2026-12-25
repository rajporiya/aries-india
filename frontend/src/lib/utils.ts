import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export type Role = 'superadmin' | 'admin' | 'subadmin' | 'user'

export interface User {
  id: number
  username: string
  name?: string
  role: Role
  email?: string
  phone?: string
  subadmin_id?: number | null
  plan_id?: number | null
  plan_name?: string
  account_type?: string | null
  service_end?: string | null
  live_trading?: boolean
  wallet?: number | null
  subscription_active?: boolean
  subscription_required?: boolean
  status?: string
  auto_deactivate?: boolean
  validity_cycle?: string
  must_change_password?: boolean
  [key: string]: unknown
}

export const FAMILY_ORDER = ['Scalping', 'Option Strategy', 'Pattern', 'Golden Strategy', 'ChartingPlatform', 'Increnzo_Strategy']
export const ALL_FAMILIES = ['All', ...FAMILY_ORDER]

export const SCALPING_STRATEGIES = ['One Directional', 'Multi Directional', 'Multi_Conditional', 'Fixed Price']

export const OPTION_STRATEGIES = [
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

export const CANDLE_PATTERNS = [
  'Bullish Engulfing',
  'Bearish Engulfing',
  'Hammer',
  'Shooting Star',
  'Morning Star',
  'Evening Star',
  'Doji',
  'Three White Soldiers',
  'Three Black Crows',
]

export const CHART_PATTERNS = [
  'Double Bottom',
  'Double Top',
  'Head and Shoulders',
  'Inverse Head and Shoulders',
  'Ascending Triangle',
  'Descending Triangle',
  'Bullish Flag',
  'Bearish Flag',
  'Breakout',
]

export const PLAN_CATEGORIES = ['Scalping', 'Option Strategy', 'Pattern', 'Golden Strategy', 'ChartingPlatform']

export function fmtNum(n: unknown, d = 2): string {
  const v = Number(n ?? 0)
  if (!Number.isFinite(v)) return (0).toFixed(d)
  return v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d })
}

export function fmtMoney(n: unknown): string {
  const v = Number(n ?? 0)
  const abs = Math.abs(Number.isFinite(v) ? v : 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })
  return (v < 0 ? '-' : '') + '₹' + abs
}

export function shortDT(s: unknown): string {
  return s ? String(s).slice(0, 16) : '-'
}

export function shortDate(s: unknown): string {
  return s ? String(s).slice(0, 10) : '-'
}

export function pnlCls(v: unknown): string {
  return Number(v) >= 0 ? 'text-green' : 'text-red'
}

export function pnlTone(v: unknown): 'pos' | 'neg' {
  return Number(v) >= 0 ? 'pos' : 'neg'
}

/** Current IST clock expressed as a Date whose UTC getters return IST fields. */
export function istNow(): Date {
  return new Date(Date.now() + 5.5 * 3600 * 1000)
}

export function istTodayStr(base?: Date): string {
  const d = base || istNow()
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

export function istNowTimeStr(): string {
  const d = istNow()
  return [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()].map((n) => String(n).padStart(2, '0')).join(':')
}

export function addDaysStr(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function daysBetween(from: string, to: string): number {
  const a = new Date(from + 'T00:00:00Z').getTime()
  const b = new Date(to + 'T00:00:00Z').getTime()
  return Math.round((b - a) / 86400000)
}

export function toNumber(v: unknown, fallback = 0): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

export function initialOf(...args: unknown[]): string {
  const src = args.find((x) => x != null && String(x).trim() !== '')
  return String(src || 'U').trim().charAt(0).toUpperCase()
}

export function downloadTextFile(filename: string, content: string, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type })
  const a = document.createElement('a')
  const url = URL.createObjectURL(blob)
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export function csvEscape(val: unknown): string {
  return `"${String(val ?? '').replace(/"/g, '""')}"`
}

export function rowsToCsv(columns: string[], rows: unknown[][]): string {
  return [columns.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n')
}

export function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy(text))
  }
  return Promise.resolve(fallbackCopy(text))
}

function fallbackCopy(text: string): boolean {
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

export function badgeToneForStatus(s: unknown): BadgeTone {
  const v = String(s || '').toLowerCase()
  if (['active', 'ok', 'completed', 'answered', 'resolved', 'sent', 'paid', 'on', 'live'].includes(v)) return 'green'
  if (['expired', 'rejected', 'failed', 'error', 'closed', 'critical', 'stopped'].includes(v)) return 'red'
  if (['pending', 'open', 'expiring', 'medium', 'in progress', 'paused', 'created'].includes(v)) return 'amber'
  return 'gray'
}

export type BadgeTone = 'green' | 'red' | 'amber' | 'blue' | 'teal' | 'indigo' | 'gray' | 'violet'

export function safeJson<T = unknown>(raw: string | null, fallback: T | null = null): T | null {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}
