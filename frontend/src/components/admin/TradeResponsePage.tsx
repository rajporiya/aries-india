import { useCallback, useEffect, useMemo, useState } from 'react'
import { Code2, FileSpreadsheet, FileText, Inbox, RefreshCw } from 'lucide-react'
import { api } from '@/lib/api'
import { toast } from '@/stores/ui'
import { fmtNum, shortDT } from '@/lib/utils'
import { exportGenericTable } from '@/lib/export'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, SearchInput } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { NativeSelect } from '@/components/ui/input'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'

type Row = Record<string, any>
type ExportFmt = 'csv' | 'pdf' | 'xlsx'

function sourceLabel(src: string): string {
  if (src === 'engine') return 'Engine'
  if (src === 'legacy') return 'Legacy'
  if (src === 'manual') return 'Manual'
  return src.charAt(0).toUpperCase() + src.slice(1)
}

/** Broker order JSON view (nOrdNo · stat · stCode · Orderdetail · Response · ExitResponse). */
function BrokerJsonView({ r }: { r: Row }) {
  const orderJson = {
    nOrdNo: r.nOrdNo || r.nord_no || r.order_no,
    stat: r.stat || r.status_text,
    stCode: r.stCode || String(r.st_code || r.status_code || ''),
    Orderdetail: r.Orderdetail || r.order_detail || '',
    Response: r.Response || r.response_json || null,
    ExitResponse: r.ExitResponse || null,
  }
  return (
    <>
      <div className="mb-1.5 text-[11.5px] font-bold tracking-[.4px] text-muted">
        BROKER ORDER JSON (nOrdNo · stat · stCode · Orderdetail · Response · ExitResponse)
      </div>
      <pre className="thin-scrollbar max-h-[52vh] overflow-auto rounded-[10px] border border-line bg-soft p-3 font-mono text-[11.5px] leading-relaxed text-ink2">
        {JSON.stringify(orderJson, null, 2)}
      </pre>
      {r.ExitResponse ? (
        <>
          <div className="mb-1.5 mt-3 text-[11.5px] font-bold tracking-[.4px] text-muted">EXIT RESPONSE</div>
          <pre className="thin-scrollbar max-h-[42vh] overflow-auto rounded-[10px] border border-line bg-soft p-3 font-mono text-[11.5px] leading-relaxed text-ink2">
            {JSON.stringify(r.ExitResponse, null, 2)}
          </pre>
        </>
      ) : null}
    </>
  )
}

export function TradeResponsePage() {
  const [rows, setRows] = useState<Row[]>([])
  const [summary, setSummary] = useState<Record<string, any>>({})
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [q, setQ] = useState('')
  const [stat, setStat] = useState('all')
  const [source, setSource] = useState('')
  const [jsonRow, setJsonRow] = useState<Row | null>(null)

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true)
    else setLoading(true)
    const d = await api('/traderesponse')
    if (d && d.Status) {
      setRows(Array.isArray(d.Data) ? d.Data : [])
      setSummary(d.summary || {})
    } else if (d && d.message) {
      toast(d.message, 'error')
    }
    setLoading(false)
    setRefreshing(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const sources = useMemo(() => {
    const set = new Set<string>()
    rows.forEach((r) => {
      const s = String(r.source || '').trim().toLowerCase()
      if (s) set.add(s)
    })
    return Array.from(set).sort()
  }, [rows])

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return rows.filter((r) => {
      if (stat === 'ok' && r.stat !== 'Ok') return false
      if (stat === 'rejected' && r.stat === 'Ok') return false
      if (stat === 'unmatched' && r.matched) return false
      if (source && String(r.source || '').toLowerCase() !== source) return false
      if (needle) {
        const hay = `${r.nOrdNo || ''} ${r.username || ''} ${r.symbol || ''} ${r.strategy || ''} ${r.stat || ''} ${r.message || ''} ${r.Orderdetail || ''} ${r.strategy_family || ''}`.toLowerCase()
        if (!hay.includes(needle)) return false
      }
      return true
    })
  }, [rows, q, stat, source])

  const total = rows.length
  const okCount = summary.accepted != null ? Number(summary.accepted) : rows.filter((r) => r.stat === 'Ok').length
  const rejectedCount = summary.rejected != null ? Number(summary.rejected) : total - okCount
  const matchedCount = summary.matched != null ? Number(summary.matched) : rows.filter((r) => r.matched).length

  const exportRows = (fmt: ExportFmt) => {
    const cols = [
      'nOrdNo',
      'User',
      'Strategy',
      'Symbol',
      'Strategy Family',
      'Stat',
      'stCode',
      'Side',
      'Qty',
      'Price',
      'Mode',
      'Matched',
      'Message',
      'Orderdetail',
      'Source',
      'Time',
    ]
    const data = filtered.map((r) => [
      r.nOrdNo || r.nord_no || r.order_no || '',
      r.username ? '@' + r.username : '',
      r.strategy || '',
      r.symbol || '',
      r.strategy_family || '',
      r.stat || '',
      r.stCode || '',
      r.side || '',
      r.qty ?? '',
      r.price ?? '',
      (r.Response && r.Response.mode) || r.broker_name || '',
      r.matched ? 'Matched' : 'Unmatched',
      r.message || '',
      r.Orderdetail || '',
      r.source || '',
      r.created_at || '',
    ])
    void exportGenericTable('Trade Response', cols, data, fmt)
  }

  return (
    <>
      <PageHeader
        title="Trade Response"
        crumb="Trade Response"
        sub="Broker order responses with real broker JSON fields — nOrdNo, stat, stCode, Orderdetail, Response & ExitResponse"
        actions={
          <>
            <Badge variant="teal">Broker JSON</Badge>
            <Button variant="outline" size="sm" onClick={() => exportRows('csv')}>
              <FileText className="size-3.5" /> CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => exportRows('pdf')}>
              <FileText className="size-3.5" /> PDF
            </Button>
            <Button variant="outline" size="sm" onClick={() => exportRows('xlsx')}>
              <FileSpreadsheet className="size-3.5" /> Excel
            </Button>
            <Button variant="outline" size="sm" onClick={() => void load(true)} disabled={refreshing}>
              <RefreshCw className={refreshing ? 'size-3.5 animate-spin' : 'size-3.5'} /> Refresh
            </Button>
          </>
        }
      />

      <KpiGrid>
        <KpiCard label="Total Responses" value={total} sub="Entry + exit orders" tone="blue" />
        <KpiCard label="Accepted" value={okCount} sub="stat = Ok" tone="green" />
        <KpiCard label="Rejected" value={rejectedCount} sub="Error responses" tone="red" />
        <KpiCard label="Reconciled" value={matchedCount} sub="Matched responses" tone="amber" />
      </KpiGrid>

      <div className="mb-3 rounded-[14px] border border-line bg-card px-3.5 py-3 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder="Search nOrdNo, user, symbol, strategy, message, Orderdetail..."
            className="max-w-none min-w-[220px] flex-1"
          />
          <NativeSelect
            aria-label="Filter by status"
            value={stat}
            onChange={(e) => setStat(e.target.value)}
            className="w-auto"
          >
            <option value="all">All responses</option>
            <option value="ok">Accepted (stat Ok)</option>
            <option value="rejected">Rejected</option>
            <option value="unmatched">Unmatched only</option>
          </NativeSelect>
          <NativeSelect
            aria-label="Filter by data source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="w-auto"
          >
            <option value="">All sources</option>
            {sources.map((s) => (
              <option key={s} value={s}>
                {sourceLabel(s)}
              </option>
            ))}
          </NativeSelect>
          <span className="whitespace-nowrap text-[11.5px] text-muted">
            {filtered.length} of {total} responses
          </span>
        </div>
      </div>

      <TableWrap>
        <Table className="min-w-[1350px]">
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
              <TH className="text-right">QTY</TH>
              <TH className="text-right">PRICE</TH>
              <TH>MODE</TH>
              <TH>MATCH</TH>
              <TH>MESSAGE</TH>
              <TH>TIME</TH>
              <TH>JSON</TH>
            </TR>
          </THead>
          <TBody>
            {filtered.map((r, n) => {
              const mode = (r.Response && r.Response.mode) || r.broker_name || ''
              return (
                <TR key={`${r.id ?? r.nOrdNo ?? n}-${n}`}>
                  <TD>{n + 1}</TD>
                  <TD>
                    <span className="font-mono font-bold text-ink">{r.nOrdNo || r.nord_no || r.order_no || '—'}</span>
                  </TD>
                  <TD>
                    <Badge variant={r.stat === 'Ok' ? 'green' : 'red'}>{r.stat || '—'}</Badge>
                    <div className="mt-0.5 text-[11.5px] text-muted">stCode {r.stCode ?? '—'}</div>
                  </TD>
                  <TD className="font-bold text-ink">@{r.username}</TD>
                  <TD>{r.strategy || '—'}</TD>
                  <TD>
                    <b className="text-ink">{r.symbol || '—'}</b>
                    <div className="text-[11.5px] text-muted">{r.strategy_family || ''}</div>
                  </TD>
                  <TD className="max-w-[260px] text-[11.5px]">
                    <span className="line-clamp-3 break-words">{r.Orderdetail || ''}</span>
                  </TD>
                  <TD>{r.side || '—'}</TD>
                  <TD className="text-right">{fmtNum(r.qty, 0)}</TD>
                  <TD className="text-right">{fmtNum(r.price)}</TD>
                  <TD>
                    <Badge variant={mode === 'LIVE' ? 'green' : 'indigo'}>{mode || '—'}</Badge>
                  </TD>
                  <TD>
                    <Badge variant={r.matched ? 'green' : 'amber'}>{r.matched ? 'Matched' : 'Unmatched'}</Badge>
                  </TD>
                  <TD className="max-w-[200px] text-[11.5px] text-muted">
                    <span className="line-clamp-2">{String(r.message || '').slice(0, 70)}</span>
                  </TD>
                  <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(r.created_at)}</TD>
                  <TD className="whitespace-nowrap">
                    <Button variant="outline" size="xs" onClick={() => setJsonRow(r)}>
                      <Code2 className="size-3" /> JSON
                    </Button>
                  </TD>
                </TR>
              )
            })}
            {filtered.length === 0 && (
              <TR className="hover:bg-transparent">
                <TD colSpan={15} className="border-b-0">
                  <EmptyState
                    icon={<Inbox />}
                    title={loading ? 'Loading trade responses…' : total ? 'No responses match this filter' : 'No trade responses yet'}
                    sub={total ? 'Try a different status, source or search query.' : 'Broker order responses will appear here once orders are sent.'}
                  />
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </TableWrap>

      <Modal
        open={!!jsonRow}
        onClose={() => setJsonRow(null)}
        size="lg"
        title={
          <span className="flex items-center gap-2">
            <Code2 className="size-4 text-teal-d" /> Broker Response JSON — #{jsonRow?.nOrdNo || jsonRow?.order_no || ''}
          </span>
        }
        footer={
          <Button variant="outline" size="sm" onClick={() => setJsonRow(null)}>
            Close
          </Button>
        }
      >
        {jsonRow && <BrokerJsonView r={jsonRow} />}
      </Modal>
    </>
  )
}
