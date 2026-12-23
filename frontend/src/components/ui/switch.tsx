import * as React from 'react'
import * as SwitchPrimitive from '@radix-ui/react-switch'
import { cn } from '@/lib/utils'

export function Switch({
  className,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'peer inline-flex h-[21px] w-[38px] shrink-0 cursor-pointer items-center rounded-full border-0 bg-field p-[3px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-teal/40 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-emerald-500',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-[15px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,.2)] transition-transform data-[state=checked]:translate-x-[17px] data-[state=unchecked]:translate-x-0" />
    </SwitchPrimitive.Root>
  )
}
