import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { PageHeader } from '@/components/shared/PageHeader'
import { StatMini } from '@/components/shared/Primitives'
import { Card, CardSub, CardTitle } from '@/components/ui/card'

export function DescriptionPage() {
  const user = useAuthStore((s) => s.user)
  const [st, setSt] = useState<Record<string, any> | null>(null)
  const [plans, setPlans] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [settingsRes, plansRes] = await Promise.all([
        api<any>('/settings'),
        api<any>('/plans').catch(() => null),
      ])
      if (cancelled) return
      if (settingsRes && settingsRes.Data) setSt(settingsRes.Data)
      else if (settingsRes) setSt({})
      if (plansRes && Array.isArray(plansRes.Data)) setPlans(plansRes.Data)
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const planName =
    plans.find((p: any) => p.id === user?.plan_id)?.name || (user?.plan_name as string | undefined) || '—'

  return (
    <>
      <PageHeader title="Description" crumb="Description" sub="Platform information and risk disclaimer" />

      {!st ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          {loading ? 'Loading description…' : 'Unable to load platform description.'}
        </div>
      ) : (
        <>
          <Card className="mb-4 px-[18px] py-4">
            <CardTitle className="justify-between">
              <span>{st.company_name || 'Aries India Research'}</span> <CardSub>Strategy Automation Panel</CardSub>
            </CardTitle>
            <p className="text-[13px] leading-[1.75] text-ink2">{st.disclaimer || ''}</p>
          </Card>

          <Card className="px-[18px] py-4">
            <CardTitle>System Information</CardTitle>
            <div className="flex flex-wrap gap-2.5">
              <StatMini label="Data Feed" value={st.data_feed || 'Active'} />
              <StatMini label="Data Start" value={st.data_start_time || '—'} valueClassName="text-[13.5px]" />
              <StatMini label="My Plan" value={planName} valueClassName="text-[13.5px]" />
            </div>
          </Card>
        </>
      )}
    </>
  )
}
