import { useBrandingStore } from '@/stores/branding'
import { cn } from '@/lib/utils'

export function BrandLogo({ className, logoClassName }: { className?: string; logoClassName?: string }) {
  const b = useBrandingStore((s) => s.branding)
  let inner: React.ReactNode
  if (b.logo_url) {
    inner = <img src={b.logo_url} alt="logo" className="size-full object-cover" />
  } else {
    const nm = String(b.company_name || 'AR').trim()
    const words = nm.split(/\s+/)
    const ini = words.length > 1 ? words.slice(0, 2).map((w) => w[0]).join('').toUpperCase() : nm.slice(0, 2).toUpperCase()
    inner = <span>{ini || 'AR'}</span>
  }
  return (
    <div className={cn('brand-gradient flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] text-[13px] font-black text-white shadow-[0_6px_18px_rgba(13,148,136,.45)]', logoClassName)}>
      {inner}
    </div>
  )
}

export function BrandName({ className }: { className?: string }) {
  const name = useBrandingStore((s) => s.branding.company_name)
  return <span className={className}>{name}</span>
}
