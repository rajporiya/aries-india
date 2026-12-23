import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function PageHeader({
  title,
  crumb,
  sub,
  actions,
}: {
  title: string
  crumb?: string
  sub?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3.5">
      <div className="min-w-0">
        <div className="mb-1 text-[11.5px] text-muted">
          Home / <b className="font-semibold text-ink2">{crumb || title}</b>
        </div>
        <h1 className="text-[22px] font-extrabold tracking-[-.2px] text-ink">{title}</h1>
        {sub && <div className="mt-[3px] text-[12.5px] text-muted">{sub}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  sub,
  className,
  action,
}: {
  icon?: ReactNode
  title: ReactNode
  sub?: ReactNode
  className?: string
  action?: ReactNode
}) {
  return (
    <div className={cn('px-4 py-9 text-center text-muted', className)}>
      {icon && <div className="mb-1.5 flex justify-center opacity-50 [&_svg]:size-7">{icon}</div>}
      <div className="text-[13.5px] font-bold text-ink2">{title}</div>
      {sub && <div className="mt-0.5 text-xs">{sub}</div>}
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  )
}
