import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] border border-transparent text-[12.8px] font-bold transition-all outline-none focus-visible:ring-2 focus-visible:ring-teal/40 disabled:pointer-events-none disabled:opacity-55 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-blue text-white shadow-[0_3px_10px_rgba(37,99,235,.25)] hover:brightness-110',
        teal: 'brand-gradient text-white shadow-[0_3px_10px_rgba(13,148,136,.25)] hover:brightness-105',
        outline: 'border-field bg-card text-ink2 hover:border-teal/45 hover:bg-teal/5 hover:text-teal-d',
        soft: 'bg-soft text-ink2 hover:bg-line',
        dangerSoft: 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-300 dark:hover:bg-rose-400/20',
        danger: 'bg-red text-white hover:brightness-110',
        amber: 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-300',
        ghost: 'bg-transparent text-ink2 hover:bg-soft',
        link: 'h-auto border-0 bg-transparent p-0 text-cyan hover:underline',
      },
      size: {
        default: 'px-3.5 py-2',
        sm: 'rounded-[7px] px-2.5 py-1.5 text-[11.5px]',
        xs: 'rounded-md px-2 py-[3px] text-[11px]',
        lg: 'px-4 py-2.5 text-sm',
        icon: 'size-9 rounded-full p-0',
        iconSm: 'size-7 rounded-lg p-0',
        block: 'w-full px-3.5 py-2',
      },
    },
    defaultVariants: {
      variant: 'outline',
      size: 'default',
    },
  },
)

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return (
      <Comp
        ref={ref}
        data-slot="button"
        type={asChild ? undefined : (type ?? 'button')}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    )
  },
)
Button.displayName = 'Button'

export { Button, buttonVariants }
