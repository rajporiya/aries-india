import { fmtMoney, fmtNum, useId } from './chartUtils'

export function SignedBars({
  items,
  labelKey,
  valueKey,
  suffix = '',
}: {
  items: Array<Record<string, unknown>>
  labelKey: string
  valueKey: string
  suffix?: string
}) {
  if (!items?.length) return <div className="py-9 text-center text-xs text-muted">No data for this period</div>
  const vals = items.map((x) => Number(x[valueKey]) || 0)
  const maxAbs = Math.max(1, ...vals.map((v) => Math.abs(v)))
  return (
    <div className="flex min-h-[170px] items-end gap-2.5 overflow-x-auto px-1 pt-2">
      {items.map((x, i) => {
        const v = Number(x[valueKey]) || 0
        const lbl = String(x[labelKey] ?? '')
        const height = Math.max(4, Math.round((Math.abs(v) / maxAbs) * 105))
        return (
          <div key={i} className="flex min-w-[44px] flex-1 flex-col items-center gap-1" title={`${lbl}: ${fmtNum(v, 2)}${suffix}`}>
            <div className={`text-[9.5px] font-bold ${v >= 0 ? 'text-green' : 'text-red'}`}>
              {v >= 0 ? '+' : ''}
              {Math.abs(v) >= 1000 ? (v / 1000).toFixed(1) + 'K' : Math.round(v)}
            </div>
            <div
              className={`w-[22px] rounded-t ${v >= 0 ? 'bg-linear-to-b from-emerald-400 to-emerald-600' : 'bg-linear-to-b from-red-400 to-red-600'}`}
              style={{ height }}
            />
            <div className="whitespace-nowrap text-[9.5px] text-muted">{lbl.length > 7 ? lbl.slice(5) : lbl}</div>
          </div>
        )
      })}
    </div>
  )
}

export function FlowBars({ items, labelKey, valueKey }: { items: Array<Record<string, unknown>>; labelKey: string; valueKey: string }) {
  if (!items?.length) return <div className="py-9 text-center text-xs text-muted">No data for this period</div>
  const maxV = Math.max(1, ...items.map((x) => Number(x[valueKey]) || 0))
  return (
    <div className="flex min-h-[170px] items-end gap-2.5 overflow-x-auto px-1 pt-2">
      {items.map((x, i) => {
        const v = Number(x[valueKey]) || 0
        const lbl = String(x[labelKey] ?? '')
        return (
          <div key={i} className="flex min-w-[44px] flex-1 flex-col items-center gap-1" title={`${lbl}: ${fmtMoney(v)}`}>
            <div className="text-[9.5px] font-bold text-ink2">{v >= 1000 ? '₹' + (v / 1000).toFixed(1) + 'K' : '₹' + Math.round(v)}</div>
            <div
              className="w-[22px] rounded-t bg-linear-to-b from-teal to-cyan"
              style={{ height: Math.max(4, Math.round((v / maxV) * 105)) }}
            />
            <div className="whitespace-nowrap text-[9.5px] text-muted">{lbl.length > 7 ? lbl.slice(2) : lbl}</div>
          </div>
        )
      })}
    </div>
  )
}

export function MonthlyBars({ items }: { items: Array<{ label: string; value: number }> }) {
  if (!items?.length) return <span className="text-xs text-muted">No monthly data</span>
  const maxAbs = Math.max(1, ...items.map((x) => Math.abs(Number(x.value) || 0)))
  return (
    <>
      {items.map((x, i) => {
        const v = Number(x.value) || 0
        return (
          <div key={i} className="flex min-w-[44px] flex-1 flex-col items-center gap-1">
            <div className={`text-[9.5px] font-bold ${v >= 0 ? 'text-green' : 'text-red'}`}>
              {v >= 0 ? '+' : ''}
              {Math.round(v).toLocaleString('en-IN')}
            </div>
            <div
              className={`w-[22px] rounded-t ${v >= 0 ? 'bg-linear-to-b from-emerald-400 to-emerald-600' : 'bg-linear-to-b from-red-400 to-red-600'}`}
              style={{ height: Math.max(4, Math.round((Math.abs(v) / maxAbs) * 105)) }}
            />
            <div className="whitespace-nowrap text-[9.5px] text-muted">{x.label}</div>
          </div>
        )
      })}
    </>
  )
}

export function AreaChart({ points, color = '#0d9488' }: { points: Array<{ time?: string; value: number }>; color?: string }) {
  const gid = useId().replace(/:/g, '')
  if (!points?.length) return <div className="py-9 text-center text-xs text-muted">No data</div>
  const W = 640
  const H = 210
  const P = 10
  const vals = points.map((p) => Number(p.value) || 0)
  const mn = Math.min(...vals)
  const mx = Math.max(...vals)
  const span = mx - mn || 1
  const n = points.length
  const xy = vals.map((v, i) => [P + (n === 1 ? 0 : (i / (n - 1)) * (W - P * 2)), P + (1 - (v - mn) / span) * (H - P * 2)])
  const line = xy.map((c) => `${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ')
  const area = `${P},${H - P} ${line} ${W - P},${H - P}`
  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-[210px] w-full">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <polygon points={area} fill={`url(#${gid})`} />
        <polyline
          points={line}
          fill="none"
          stroke={color}
          strokeWidth="2.2"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
      <div className="mt-1 flex justify-between px-0.5 text-[10.5px] text-muted">
        <span>{String(points[0].time || '').slice(0, 10)}</span>
        <span>
          Low {fmtNum(mn)} • High {fmtNum(mx)}
        </span>
        <span>{String(points[n - 1].time || '').slice(0, 10)}</span>
      </div>
    </div>
  )
}
