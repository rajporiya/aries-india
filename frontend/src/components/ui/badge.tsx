import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-[3px] text-[10.8px] font-bold leading-[1.35]',
  {
    variants: {
      variant: {
        green: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300',
        red: 'bg-rose-100 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300',
        amber: 'bg-amber-100 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300',
        blue: 'bg-blue-100 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300',
        teal: 'bg-teal-100 text-teal-700 dark:bg-indigo-400/20 dark:text-indigo-200',
        indigo: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-200',
        gray: 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300',
        violet: 'bg-violet-100 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300',
      },
    },
    defaultVariants: { variant: 'gray' },
  },
)

export type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { badgeVariants }
