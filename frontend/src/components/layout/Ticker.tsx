import { useNavigate } from '@tanstack/react-router'
import { useMarketStore } from '@/stores/market'
import { useAuthStore } from '@/stores/auth'
import { fmtNum } from '@/lib/utils'

const MARKET_PATH: Record<string, string> = {
  admin: '/admin/market',
  superadmin: '/admin/market',
  subadmin: '/subadmin/market',
  user: '/user/market',
}

export function Ticker() {
  const ticker = useMarketStore((s) => s.ticker)
  const role = useAuthStore((s) => s.user?.role || 'user')
  const navigate = useNavigate()
  const list = ticker.slice(0, 14)
  if (!list.length) return <div className="min-w-0 flex-1" />

  const group = (suffix: string) =>
    list.map((p) => {
      const up = Number(p.change_pct) >= 0
      return (
        <button
          key={`${suffix}-${p.symbol}`}
          type="button"
          tabIndex={suffix === 'b' ? -1 : undefined}
          onClick={() => void navigate({ to: MARKET_PATH[role] || '/user/market' })}
          title={`${p.symbol} — live NSE • click to open Live Market`}
          className="inline-flex cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-lg bg-navy px-2.5 py-[5px] text-[11px] font-bold tracking-[.2px] text-white"
        >
          <span>{p.short || p.symbol}</span>
          <span className={`font-mono text-[11.5px] ${up ? 'text-emerald-300' : 'text-red-300'}`}>{fmtNum(p.price, 2)}</span>
          <span className={`font-mono text-[10px] ${up ? 'text-emerald-200/85' : 'text-red-200/85'}`}>
            {Number(p.change ?? 0) >= 0 ? '+' : ''}
            {fmtNum(p.change ?? 0, 2)}
          </span>
          <span className={`text-[10px] font-semibold ${up ? 'text-emerald-100/85' : 'text-red-100/85'}`}>
            {up ? '+' : ''}
            {Number(p.change_pct || 0).toFixed(2)}%
          </span>
        </button>
      )
    })

  return (
    <div className="ticker-host relative min-w-0 flex-1 overflow-hidden">
      <div className="ticker-marquee inline-flex w-max">
        <div className="inline-flex items-center gap-2 pr-2">{group('a')}</div>
        <div className="inline-flex items-center gap-2 pr-2" aria-hidden="true">{group('b')}</div>
      </div>
    </div>
  )
}
