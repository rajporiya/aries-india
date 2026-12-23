import * as React from 'react'
import { cn } from '@/lib/utils'
import { Label } from './label'

export interface FieldProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: React.ReactNode
  hint?: React.ReactNode
  required?: boolean
  htmlFor?: string
}

export function Field({ label, hint, required, className, children, htmlFor, ...props }: FieldProps) {
  return (
    <div data-slot="field" className={cn('flex min-w-0 flex-col gap-[5px]', className)} {...props}>
      {label != null && (
        <Label htmlFor={htmlFor} className="flex flex-wrap items-center gap-1">
          {label}
          {required && <span className="text-red">*</span>}
        </Label>
      )}
      {children}
      {hint && <div className="text-[10.8px] leading-snug text-muted">{hint}</div>}
    </div>
  )
}
