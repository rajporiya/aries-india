import * as React from 'react'
import { cn } from '@/lib/utils'

export function TableWrap({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="table-wrap" className={cn('overflow-auto rounded-xl border border-line bg-card shadow-card', className)} {...props} />
}

export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return <table data-slot="table" className={cn('w-full min-w-[640px] border-collapse text-left', className)} {...props} />
}

export function THead({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn(className)} {...props} />
}

export function TBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn(className)} {...props} />
}

export function TR({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={cn('transition-colors hover:bg-soft/80 [&:last-child>td]:border-b-0', className)}
      {...props}
    />
  )
}

export function TH({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        'whitespace-nowrap border-b border-line bg-soft px-3 py-2.5 text-[10.5px] font-extrabold uppercase tracking-[.6px] text-muted',
        className,
      )}
      {...props}
    />
  )
}

export function TD({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={cn('border-b border-line2 px-3 py-[9px] align-middle text-[12.3px] text-ink2', className)}
      {...props}
    />
  )
}
