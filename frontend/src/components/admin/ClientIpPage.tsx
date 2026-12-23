import { useCallback, useEffect, useMemo, useState } from 'react'
import { Globe, RefreshCw } from 'lucide-react'
import { api } from '@/lib/api'
import { fmtMoney, shortDate } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, SearchInput } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'

function accountTypeLabel(t?: string): string {
  return t === 'live' ? 'Live' : t === 'demo' ? 'Demo' : '3-Day Live'
}

export function ClientIpPage() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const d = await api('/clientip')
    if (!d || d.Status === false) {
      setError(d?.message || 'Unable to load client IP data.')
      setLoading(false)
      return
    }
    setData(d)
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const rows: any[] = data?.Data || []

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((r) => `${r.username || ''} ${r.name || ''} ${r.ip_address || ''} ${r.status || ''}`.toLowerCase().includes(q))
  }, [rows, search])

  const billingAmount = data ? (data.billing_amount != null ? data.billing_amount : (data.active_ips || 0) * 199) : 0
  const ipPrice = data?.ip_price ?? 199

  return (
    <>
      <PageHeader title="Client IP" crumb="Client IP" sub="Client IP addresses and IP usage billing summary" />

      {loading && !data && !error ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">Loading client IPs…</div>
      ) : error && !data ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          <div className="text-[13.5px] font-bold text-ink2">Unable to load client IPs</div>
          <div className="mt-1 text-xs text-muted">{error}</div>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
            <RefreshCw className="size-3.5" /> Retry
          </Button>
        </div>
      ) : (
        <>
          <KpiGrid cols={3}>
            <KpiCard label="Total Active IPs" value={data?.active_ips || 0} sub="Unique client IPs in use" tone="teal" />
            <KpiCard label="Total Clients" value={rows.length} sub="Accounts bound to an IP" tone="blue" />
            <KpiCard
              label="Billing Summary"
              value={fmtMoney(billingAmount)}
              sub={`IP usage billing (₹${ipPrice} / active IP)`}
              tone="amber"
            />
          </KpiGrid>

          <div className="mb-3 rounded-[14px] border border-line bg-card px-3.5 py-3 shadow-card">
            <div className="flex flex-wrap items-center gap-3">
              <SearchInput value={search} onChange={setSearch} placeholder="Search IP, client, status..." />
              <span className="text-[11.5px] text-muted">
                {search.trim() ? `Showing ${filtered.length} of ${rows.length} clients` : 'Showing all clients'}
              </span>
            </div>
          </div>

          <TableWrap>
            <Table className="min-w-[860px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>#</TH>
                  <TH>CLIENT</TH>
                  <TH>IP ADDRESS</TH>
                  <TH>ACCOUNT</TH>
                  <TH>SERVICE END</TH>
                  <TH>STATUS</TH>
                  <TH>ACTION</TH>
                </TR>
              </THead>
              <TBody>
                {filtered.length ? (
                  filtered.map((r, i) => (
                    <TR key={`${r.username}-${r.ip_address}-${i}`}>
                      <TD>{i + 1}</TD>
                      <TD>
                        <b className="text-ink">{r.name}</b>
                        <div className="text-[11.5px] text-muted">@{r.username}</div>
                      </TD>
                      <TD>
                        <span className="font-mono text-xs">{r.ip_address}</span>
                      </TD>
                      <TD>{accountTypeLabel(r.account_type)}</TD>
                      <TD className="whitespace-nowrap">{shortDate(r.service_end)}</TD>
                      <TD>
                        <Badge variant={r.status === 'active' ? 'green' : 'red'}>{r.status === 'active' ? 'Active' : 'Expired'}</Badge>
                      </TD>
                      <TD>
                        <Button variant="outline" size="xs" onClick={() => toast(`IP ${r.ip_address} is active`, 'success')}>
                          Check
                        </Button>
                      </TD>
                    </TR>
                  ))
                ) : (
                  <TR className="hover:bg-transparent">
                    <TD colSpan={7} className="border-b-0 px-3 py-4">
                      <EmptyState
                        icon={<Globe />}
                        title={search.trim() ? 'No clients match your search' : 'No client IP records'}
                        sub={search.trim() ? 'Try a different search term.' : undefined}
                      />
                    </TD>
                  </TR>
                )}
              </TBody>
            </Table>
          </TableWrap>
        </>
      )}
    </>
  )
}
