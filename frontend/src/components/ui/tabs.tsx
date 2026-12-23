import * as React from 'react'
import { cn } from '@/lib/utils'

export interface PillTabItem {
  key: string
  label: React.ReactNode
  count?: React.ReactNode
}

export function PillTabs({
  items,
  value,
  onChange,
  className,
  size = 'default',
}: {
  items: PillTabItem[]
  value: string
  onChange: (key: string) => void
  className?: string
  size?: 'default' | 'lg' | 'sm'
}) {
  return (
    <div className={cn('mb-3 flex flex-wrap gap-1.5', className)}>
      {items.map((it) => {
        const active = it.key === value
        return (
          <button
            key={it.key}
            type="button"
            onClick={() => onChange(it.key)}
            className={cn(
              'inline-flex cursor-pointer items-center rounded-full border border-line bg-card font-semibold text-ink2 transition-all hover:border-teal/35 hover:text-teal-d',
              size === 'lg' ? 'px-3.5 py-2 text-[12.5px]' : size === 'sm' ? 'px-2.5 py-1 text-[11px]' : 'px-[13px] py-1.5 text-xs',
              active && 'brand-gradient border-transparent text-white shadow-[0_3px_10px_rgba(13,148,136,.25)] hover:text-white',
            )}
          >
            {it.label}
            {it.count != null && <span className="ml-1 text-[10.5px] opacity-80">{it.count}</span>}
          </button>
        )
      })}
    </div>
  )
}
