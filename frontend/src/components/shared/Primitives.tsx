import type { ReactNode } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'

export type KpiTone = 'teal' | 'blue' | 'green' | 'red' | 'amber' | 'indigo' | 'default'

const kpiTone: Record<KpiTone, string> = {
  teal: 'text-teal-d',
  blue: 'text-blue',
  green: 'text-green',
  red: 'text-red',
  amber: 'text-amber',
  indigo: 'text-indigo',
  default: 'text-ink',
}

export function KpiGrid({ children, className, cols = 4 }: { children: ReactNode; className?: string; cols?: 3 | 4 }) {
  return (
    <div
      className={cn(
        'mb-4 grid gap-3.5',
        cols === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 lg:grid-cols-4',
        className,
      )}
    >
      {children}
    </div>
  )
}

export function KpiCard({ label, value, sub, tone = 'default' }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: KpiTone }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-card px-[15px] py-[13px] shadow-card">
      <div className="text-[10.5px] font-extrabold uppercase tracking-[.7px] text-muted">{label}</div>
      <div className={cn('mt-1 font-display text-[21px] font-extrabold tracking-[-.3px]', kpiTone[tone])}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-muted">{sub}</div>}
    </div>
  )
}

export function StatMini({ label, value, className, valueClassName }: { label: ReactNode; value: ReactNode; className?: string; valueClassName?: string }) {
  return (
    <div className={cn('min-w-[120px] flex-1 rounded-[10px] border border-line2 bg-soft px-3 py-[9px]', className)}>
      <div className="text-[10px] font-extrabold uppercase tracking-[.5px] text-muted">{label}</div>
      <div className={cn('mt-px text-[17px] font-extrabold text-ink', valueClassName)}>{value}</div>
    </div>
  )
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search...',
  className,
  inputClassName,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  className?: string
  inputClassName?: string
}) {
  return (
    <div className={cn('relative w-full max-w-[360px] flex-1', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={cn('h-[35px] rounded-[10px] bg-card pl-8 shadow-[0_1px_2px_rgba(15,23,42,.03)]', inputClassName)}
      />
    </div>
  )
}

export function SearchBar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mb-4 rounded-[14px] border border-line bg-card px-3.5 py-3 shadow-card', className)}>{children}</div>
}

export function SoftBox({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('rounded-xl border border-line2 bg-soft px-3.5 py-3', className)}>{children}</div>
}

export function TagChip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-[3px] text-[10.8px] font-bold text-cyan-700 dark:border-cyan-400/25 dark:bg-cyan-400/10 dark:text-cyan-200', className)}>
      {children}
    </span>
  )
}

export function FormGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid grid-cols-1 gap-x-3.5 gap-y-3 md:grid-cols-2', className)}>{children}</div>
}

export function FormSectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('col-span-full mt-1.5 border-b border-line2 pb-1.5 text-[11px] font-extrabold uppercase tracking-[.8px] text-teal-d', className)}>
      {children}
    </div>
  )
}

export function ChartScroll({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('overflow-x-auto pb-1', className)}>{children}</div>
}
