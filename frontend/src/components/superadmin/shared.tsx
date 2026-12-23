import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/shared/PageHeader'

/** Numeric column alignment helpers (match legacy `.num` cells). */
export const NUM_TH = 'text-right'
export const NUM_TD = 'text-right whitespace-nowrap tabular-nums'

/** Role badge matching legacy colours: superadmin indigo, admin teal, subadmin blue. */
export function RoleBadge({ role, className }: { role?: string | null; className?: string }) {
  const r = String(role || '')
  return (
    <Badge variant={r === 'superadmin' ? 'indigo' : r === 'admin' ? 'teal' : 'blue'} className={className}>
      {r || '—'}
    </Badge>
  )
}

/**
 * Card container with a header strip, used for legacy `.card` blocks that hold a
 * table or empty state (`padding:0;overflow:hidden` in the vanilla panel).
 */
export function TableCard({
  title,
  sub,
  right,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode
  sub?: ReactNode
  right?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <div className={cn('min-w-0 overflow-hidden rounded-[14px] border border-line bg-card shadow-card', className)}>
      {(title != null || right != null) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="flex flex-wrap items-baseline gap-2">
            {title != null && <b className="text-[12.5px] font-extrabold text-ink">{title}</b>}
            {sub != null && <span className="text-[11.5px] text-muted">{sub}</span>}
          </div>
          {right != null && <span className="text-[11.5px] text-muted">{right}</span>}
        </div>
      )}
      <div className={cn('overflow-auto', bodyClassName)}>{children}</div>
    </div>
  )
}

/** Table row rendering the shared EmptyState across all columns. */
export function EmptyRow({
  colSpan,
  icon,
  title,
  sub,
}: {
  colSpan: number
  icon?: ReactNode
  title: ReactNode
  sub?: ReactNode
}) {
  return (
    <tr>
      <td colSpan={colSpan} className="border-b-0 p-0">
        <EmptyState icon={icon} title={title} sub={sub} />
      </td>
    </tr>
  )
}

/** Standard loading / failed placeholder used before a page's data is ready. */
export function LoadingCard({ text = 'Loading…' }: { text?: string }) {
  return (
    <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">{text}</div>
  )
}
