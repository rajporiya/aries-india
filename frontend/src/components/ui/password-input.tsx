import * as React from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Input } from './input'

export const PasswordInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => {
    const [show, setShow] = React.useState(false)
    return (
      <div className="relative block w-full">
        <Input ref={ref} type={show ? 'text' : 'password'} className={cn('pr-10', className)} {...props} />
        <button
          type="button"
          aria-label={show ? 'Hide password' : 'Show password'}
          title={show ? 'Hide password' : 'Show password'}
          onClick={() => setShow((s) => !s)}
          className="absolute right-[5px] top-1/2 inline-flex size-[30px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-[7px] border-0 bg-transparent p-0 text-muted transition-colors hover:bg-slate-400/20 hover:text-ink focus-visible:outline-2 focus-visible:outline-teal"
        >
          {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
        </button>
      </div>
    )
  },
)
PasswordInput.displayName = 'PasswordInput'
