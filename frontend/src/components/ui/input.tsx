import * as React from 'react'
import { cn } from '@/lib/utils'

const controlClass =
  'w-full min-w-0 rounded-lg border border-field bg-fieldbg px-2.5 py-[9px] text-[13px] text-ink outline-none transition-[border-color,box-shadow] placeholder:text-muted/75 focus:border-teal focus:ring-[3px] focus:ring-teal/15 disabled:cursor-not-allowed disabled:bg-soft disabled:text-muted read-only:bg-soft read-only:text-muted'

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type = 'text', ...props }, ref) => (
    <input ref={ref} type={type} data-slot="input" className={cn(controlClass, 'h-[35px]', className)} {...props} />
  ),
)
Input.displayName = 'Input'

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea ref={ref} data-slot="textarea" className={cn(controlClass, 'min-h-[82px] resize-y', className)} {...props} />
  ),
)
Textarea.displayName = 'Textarea'

export const NativeSelect = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...props }, ref) => (
    <select ref={ref} data-slot="select" className={cn(controlClass, 'h-[35px] cursor-pointer py-0 pr-7', className)} {...props}>
      {children}
    </select>
  ),
)
NativeSelect.displayName = 'NativeSelect'

export { controlClass }
