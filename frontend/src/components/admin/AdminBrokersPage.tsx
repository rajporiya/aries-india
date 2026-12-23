import { useCallback, useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { BookOpen, KeyRound, RefreshCw } from 'lucide-react'
import { api } from '@/lib/api'
import { useBrokerStore } from '@/stores/broker'
import { PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { BrokerAccountsTable } from '@/components/layout/BrokerHost'
import { Button } from '@/components/ui/button'

export function AdminBrokersPage() {
  const version = useBrokerStore((s) => s.version)
  const [items, setItems] = useState<any[]>([])
  const [summary, setSummary] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const d = await api('/AdminBroker')
    if (!d || d.Status === false) {
      setError(d?.message || 'Unable to load broker accounts.')
      setLoading(false)
      return
    }
    setItems(d.Data || [])
    setSummary(d.summary || {})
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load, version])

  const header = (
    <PageHeader
      title="Broker Accounts"
      crumb="Broker Accounts"
      sub="Demat / broker API accounts saved by clients & admins, with live-trading connection status"
      actions={
        <>
          <Button variant="outline" size="sm" asChild>
            <Link to="/broker-guides">
              <BookOpen className="size-3.5" /> All Broker Guides
            </Link>
          </Button>
          <Button variant="teal" size="sm" onClick={() => useBrokerStore.getState().openBroker()}>
            <KeyRound className="size-3.5" /> Set My API Key
          </Button>
        </>
      }
    />
  )

  if (loading && !items.length && !error) {
    return (
      <>
        {header}
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">Loading broker accounts…</div>
      </>
    )
  }

  if (error && !items.length) {
    return (
      <>
        {header}
        <div className="rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          <div className="text-[13.5px] font-bold text-ink2">Unable to load broker accounts</div>
          <div className="mt-1 text-xs text-muted">{error}</div>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
            <RefreshCw className="size-3.5" /> Retry
          </Button>
        </div>
      </>
    )
  }

  return (
    <>
      {header}

      <KpiGrid>
        <KpiCard label="Broker Accounts" value={summary.accounts || 0} sub="Saved API keys" tone="blue" />
        <KpiCard label="Connected" value={summary.connected || 0} sub="Live Trading ON" tone="green" />
        <KpiCard label="Brokers Used" value={summary.brokers || 0} sub="Different brokers" tone="teal" />
        <KpiCard
          label="How it works"
          value={<span className="text-[13.5px] font-extrabold leading-[1.4]">Save API Key → Toggle Live</span>}
          sub="Users save their own keys; Admin/SubAdmin can also manage clients"
          tone="amber"
        />
      </KpiGrid>

      <div className="min-w-0 overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            <b className="text-[12.5px] text-ink">Connected Broker / Demat Accounts</b>{' '}
            <span className="text-[11.5px] text-muted">· {items.length} saved</span>
          </div>
          <span className="text-[11.5px] text-muted">
            Users can save their own API keys &amp; toggle Live Trading; Admin/SubAdmin can also set keys for clients
          </span>
        </div>
        <BrokerAccountsTable items={items} />
      </div>
    </>
  )
}
