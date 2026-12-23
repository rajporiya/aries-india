import { useCallback, useEffect, useMemo, useState } from 'react'
import { Braces, Inbox } from 'lucide-react'
import { api } from '@/lib/api'
import { shortDT } from '@/lib/utils'
import { PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, SearchBar, SearchInput } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { EmptyRow, LoadingCard } from './shared'

const JSON_PRE_CLASS =
  'bg-[#0b1220] text-blue-100 border border-slate-800 rounded-[10px] p-3 font-mono text-xs whitespace-pre overflow-auto max-h-[360px]'

function searchBlob(r: any): string {
  return [r.nOrdNo, r.username, r.symbol, r.strategy, r.stat, r.message, r.stCode, r.Orderdetail, r.broker_name, r.side]
    .map((v) => String(v ?? ''))
    .join(' ')
    .toLowerCase()
}

function BrokerJsonModal({ row, onClose }: { row: any; onClose: () => void }) {
  const orderJson = {
    nOrdNo: row.nOrdNo || row.nord_no || row.order_no,
    stat: row.stat || row.status_text,
    stCode: row.stCode || String(row.st_code || row.status_code || ''),
    Orderdetail: row.Orderdetail || row.order_detail || '',
    Response: row.Response || row.response_json || null,
    ExitResponse: row.ExitResponse || null,
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={
        <>
          <Braces className="size-4 text-teal" /> Broker Response JSON — #{row.nOrdNo || row.order_no || ''}
        </>
      }
      footer={
        <Button variant="outline" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="mb-1.5 text-[11px] font-bold uppercase tracking-[.4px] text-muted">
        BROKER ORDER JSON (nOrdNo · stat · stCode · Orderdetail · Response · ExitResponse)
      </div>
      <pre className={JSON_PRE_CLASS}>{JSON.stringify(orderJson, null, 2)}</pre>
      {row.ExitResponse ? (
        <>
          <div className="mb-1.5 mt-2.5 text-[11px] font-bold uppercase tracking-[.4px] text-muted">EXIT RESPONSE</div>
          <pre className={JSON_PRE_CLASS}>{JSON.stringify(row.ExitResponse, null, 2)}</pre>
        </>
      ) : null}
    </Modal>
  )
}

export function SuperBrokerResponsesPage() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [jsonRow, setJsonRow] = useState<any | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const d = await api('/superadmin/broker-responses')
    setData(d && d.Status ? d : null)
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const all: any[] = useMemo(() => (Array.isArray(data?.Data) ? data.Data : []), [data])

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase()
    return all
      .map((r, i) => ({ r, index: i }))
      .filter(({ r }) => !term || searchBlob(r).includes(term))
  }, [all, search])

  if (!data) {
    return (
      <>
        <PageHeader title="Broker Response" crumb="Broker Response" />
        <LoadingCard text={loading ? 'Loading broker responses…' : 'Unable to load broker responses.'} />
      </>
    )
  }

  const s = data.summary || {}

  return (
    <>
      <PageHeader
        title="Broker Response"
        crumb="Broker Response"
        sub="All broker order responses (nOrdNo · stat · stCode · Orderdetail · Response · ExitResponse) across every user & reseller"
        actions={<Badge variant="indigo">SuperAdmin</Badge>}
      />

      <KpiGrid>
        <KpiCard tone="blue" label="Broker Responses" value={s.total || 0} sub="Orders + exits" />
        <KpiCard tone="green" label="Accepted" value={s.accepted || 0} sub="stat = Ok" />
        <KpiCard tone="red" label="Rejected" value={s.rejected || 0} sub="Error responses" />
        <KpiCard
          tone="teal"
          label="Platform Orders"
          value={s.orders_total || 0}
          sub={`${s.live_orders || 0} live routed`}
        />
      </KpiGrid>

      <SearchBar>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search order no, user, symbol, stat..."
          className="max-w-[420px]"
        />
      </SearchBar>

      <div className="overflow-auto rounded-xl border border-line bg-card shadow-card">
        <Table className="min-w-[1250px]">
          <THead>
            <TR className="hover:bg-transparent">
              <TH>#</TH>
              <TH>nOrdNo</TH>
              <TH>stat / stCode</TH>
              <TH>USER</TH>
              <TH>STRATEGY</TH>
              <TH>SYMBOL</TH>
              <TH>Orderdetail</TH>
              <TH>SIDE</TH>
              <TH>MATCH</TH>
              <TH>BROKER</TH>
              <TH>TIME</TH>
              <TH>JSON</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map(({ r, index }) => (
              <TR key={`${r.id ?? index}-${index}`}>
                <TD>{index + 1}</TD>
                <TD>
                  <span className="font-mono">
                    <b>{r.nOrdNo}</b>
                  </span>
                </TD>
                <TD>
                  <Badge variant={r.stat === 'Ok' ? 'green' : 'red'}>{r.stat}</Badge>{' '}
                  <span className="text-[11.5px] text-muted">{r.stCode}</span>
                </TD>
                <TD>
                  <b>@{r.username}</b>
                </TD>
                <TD>{r.strategy}</TD>
                <TD>{r.symbol}</TD>
                <TD className="text-[11.5px]">{r.Orderdetail}</TD>
                <TD>{r.side || '—'}</TD>
                <TD>
                  <Badge variant={r.matched ? 'green' : 'amber'}>{r.matched ? 'Matched' : 'Unmatched'}</Badge>
                </TD>
                <TD>{r.broker_name || '—'}</TD>
                <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(r.created_at)}</TD>
                <TD>
                  <Button variant="outline" size="xs" onClick={() => setJsonRow(r)}>
                    <Braces className="size-3" /> JSON
                  </Button>
                </TD>
              </TR>
            ))}
            {rows.length === 0 && (
              <EmptyRow
                colSpan={12}
                icon={<Inbox />}
                title={search.trim() ? 'No broker responses match your search' : 'No broker responses'}
              />
            )}
          </TBody>
        </Table>
      </div>

      {jsonRow && <BrokerJsonModal row={jsonRow} onClose={() => setJsonRow(null)} />}
    </>
  )
}
