import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

const Dialog = DialogPrimitive.Root
const DialogTrigger = DialogPrimitive.Trigger
const DialogPortal = DialogPrimitive.Portal
const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    data-slot="dialog-overlay"
    className={cn('animate-fade fixed inset-0 z-[100] bg-slate-950/55 backdrop-blur-[2px]', className)}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

const sizeMap = {
  sm: 'max-w-[420px]',
  md: 'max-w-[560px]',
  lg: 'max-w-[780px]',
  xl: 'max-w-[1120px]',
} as const

export interface DialogContentProps extends Omit<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>, 'title'> {
  title?: React.ReactNode
  footer?: React.ReactNode
  size?: keyof typeof sizeMap
  hideClose?: boolean
  bodyClassName?: string
  headerClassName?: string
  footerClassName?: string
  description?: string
}

const DialogContent = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Content>, DialogContentProps>(
  (
    { className, children, title, footer, size = 'md', hideClose = false, bodyClassName, headerClassName, footerClassName, description, ...props },
    ref,
  ) => (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={ref}
        data-slot="dialog-content"
        className={cn(
          'animate-pop fixed left-1/2 top-1/2 z-[101] flex max-h-[90vh] w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-card text-ink shadow-float outline-none',
          sizeMap[size],
          className,
        )}
        {...props}
      >
        <DialogPrimitive.Description className="sr-only">{description || (typeof title === 'string' ? title : 'Dialog')}</DialogPrimitive.Description>
        {(title || !hideClose) && (
          <div className={cn('flex shrink-0 items-center justify-between gap-2.5 border-b border-line px-[18px] py-[15px]', headerClassName)}>
            <DialogPrimitive.Title asChild>
              <h3 className="flex flex-wrap items-center gap-2 text-[15.5px] font-extrabold leading-snug text-ink">
                {title || <span className="sr-only">Dialog</span>}
              </h3>
            </DialogPrimitive.Title>
            {!hideClose && (
              <DialogPrimitive.Close
                aria-label="Close"
                className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-lg border border-field bg-card text-muted transition-colors outline-none hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-visible:ring-2 focus-visible:ring-teal/40 dark:hover:border-rose-400/30 dark:hover:bg-rose-400/10"
              >
                <X className="size-[15px]" />
              </DialogPrimitive.Close>
            )}
          </div>
        )}
        <div className={cn('thin-scrollbar min-h-0 flex-1 overflow-y-auto px-[18px] py-4', bodyClassName)}>{children}</div>
        {footer && (
          <div className={cn('flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-[18px] py-3', footerClassName)}>
            {footer}
          </div>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  ),
)
DialogContent.displayName = 'DialogContent'

export interface ModalProps {
  open: boolean
  onClose: () => void
  title?: React.ReactNode
  footer?: React.ReactNode
  size?: keyof typeof sizeMap
  hideClose?: boolean
  className?: string
  bodyClassName?: string
  headerClassName?: string
  footerClassName?: string
  children: React.ReactNode
}

/** High-level dialog used across the panel. */
export function Modal({ open, onClose, ...rest }: ModalProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent {...rest} />
    </Dialog>
  )
}

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
}
