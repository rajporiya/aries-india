import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CalendarDays, CheckCircle2, Code2, Inbox, Play, RefreshCw, Scale, Search } from 'lucide-react'
import { api } from '@/lib/api'
import { toast } from '@/stores/ui'
import { fmtMoney, fmtNum, istNowTimeStr, shortDT } from '@/lib/utils'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, SearchInput } from '@/components/shared/Primitives'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'

type Row = Record<string, any>
type MatchResult = Record<string, any> | null

/** Broker order JSON view shared with the reconciliation row modal. */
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

function brokerStatusVariant(status: unknown): BadgeVariant {
  if (status === 'ok') return 'green'
  if (status === 'mismatch') return 'red'
  return 'amber'
}

export function ReconciliationPage() {
  const [recData, setRecData] = useState<Record<string, any> | null>(null)
  const [recDate, setRecDate] = useState('')
  const [appliedDate, setAppliedDate] = useState('')
  const [search, setSearch] = useState('')
  const [checkBroker, setCheckBroker] = useState(false)
  const [match, setMatch] = useState<MatchResult>(null)
  const [matchedAt, setMatchedAt] = useState('')
  const [jsonRow, setJsonRow] = useState<Row | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [matching, setMatching] = useState(false)
  const matchCardRef = useRef<HTMLDivElement | null>(null)
  const reqRef = useRef(0)

  const fetchReconciliation = useCallback(async (date: string, mode: 'initial' | 'refresh' | 'silent' = 'refresh'): Promise<boolean> => {
    const req = ++reqRef.current
    if (mode === 'initial') setLoading(true)
    if (mode === 'refresh') setRefreshing(true)
    const q = date ? '?date=' + encodeURIComponent(date) : ''
    const d = await api('/reconciliation' + q)
    if (req !== reqRef.current) return false
    setLoading(false)
    setRefreshing(false)
    if (d && d.Status) {
      setRecData(d)
      return true
    }
    if (d && d.message) toast(d.message, 'error')
    return false
  }, [])

  useEffect(() => {
    void fetchReconciliation('', 'initial')
    return () => {
      reqRef.current++
    }
  }, [fetchReconciliation])

  const applyDate = async () => {
    const date = recDate.trim()
    setAppliedDate(date)
    setMatch(null)
    setMatchedAt('')
    const ok = await fetchReconciliation(date, 'refresh')
    if (ok) toast(date ? 'Reconciliation filtered to ' + date : 'Showing all dates', 'success')
  }

  const refresh = async () => {
    await fetchReconciliation(appliedDate, 'refresh')
  }

  const runMatch = async () => {
    if (matching) return
    setMatching(true)
    const d = await api('/reconciliation/match', 'POST', { check_broker: checkBroker })
    setMatching(false)
    if (d && d.Status) {
      setMatch(d)
      setMatchedAt(istNowTimeStr())
      toast(d.message || 'MatchPosition complete', 'success')
      window.requestAnimationFrame(() => {
        matchCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    } else {
      toast((d && d.message) || 'MatchPosition failed', 'error')
    }
  }

  const d = recData || {}
  const s = d.summary || {}
  const rows: Row[] = Array.isArray(d.rows) ? d.rows : []

  const filteredRows = useMemo(() => {
    const needle = search.trim().toLowerCase()
    if (!needle) return rows
    return rows.filter((x) => {
      const hay = `${x.order_no || ''} ${x.username || ''} ${x.symbol || ''} ${x.reason || ''} ${x.source || ''}`.toLowerCase()
      return hay.includes(needle)
    })
  }, [rows, search])

  const m = match
  const ms = (m && m.summary) || {}
  const matchRows: Row[] = (m && Array.isArray(m.rows) && m.rows) || []
  const brokerChecks: Row[] = (m && Array.isArray(m.broker_checks) && m.broker_checks) || []
  const reconciled = (Number(s.unmatched) || 0) === 0

  return (
    <>
      <PageHeader
        title="Order Book Reconciliation"
        crumb="Reconciliation"
        sub="Real order-book reconciliation — compares platform orders with broker responses (qty, price, status) and checks positions against filled orders & live broker holdings"
        actions={
          <>
            <Input
              type="date"
              aria-label="Filter reconciliation by date"
              value={recDate}
              onChange={(e) => setRecDate(e.target.value)}
              className="w-auto"
              title="Filter by date"
            />
            <Button variant="outline" size="sm" onClick={() => void applyDate()} disabled={refreshing}>
              <CalendarDays className="size-3.5" /> Apply Date
            </Button>
            <Button variant="teal" size="sm" onClick={() => void runMatch()} disabled={matching}>
              <Play className="size-3.5" /> {matching ? 'Matching…' : 'MatchPosition'}
            </Button>
            <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={refreshing}>
              <RefreshCw className={refreshing ? 'size-3.5 animate-spin' : 'size-3.5'} /> Refresh
            </Button>
          </>
        }
      />

      {m && (
        <div
          ref={matchCardRef}
          className="mb-4 scroll-mt-4 rounded-[14px] border border-line border-l-4 border-l-teal bg-card px-[18px] py-4 shadow-card"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5 text-sm font-extrabold text-ink">
              <Scale className="size-4 text-teal-d" />
              MatchPosition Result
              <span className="text-[11.5px] font-medium text-muted">
                {m.message || ''}
                {matchedAt ? ` · ${matchedAt}` : ''}
              </span>
            </div>
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                setMatch(null)
                setMatchedAt('')
              }}
            >
              Close
            </Button>
          </div>

          <KpiGrid className="mb-3">
            <KpiCard
              label="Positions Checked"
              value={ms.total || 0}
              sub={`${ms.open_checks || 0} open · ${ms.closed_checks || 0} closed`}
              tone="blue"
            />
            <KpiCard label="Matched" value={ms.matched || 0} sub="Order book ↔ positions agree" tone="green" />
            <KpiCard label="Mismatched" value={ms.mismatched || 0} sub="Needs review" tone="red" />
            <KpiCard
              label="Broker Holdings"
              value={ms.broker_checked || 0}
              sub={`${ms.broker_ok || 0} matched live broker`}
              tone="teal"
            />
          </KpiGrid>

          {matchRows.length > 0 ? (
            <div className="mb-2.5 overflow-auto rounded-xl border border-line">
              <Table>
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>POSITION</TH>
                    <TH>USER</TH>
                    <TH>STRATEGY</TH>
                    <TH>SYMBOL</TH>
                    <TH>TYPE</TH>
                    <TH className="text-right">QTY</TH>
                    <TH>STATUS</TH>
                    <TH className="text-right">FILLED ORDERS</TH>
                    <TH className="text-right">NET QTY</TH>
                    <TH className="text-right">EXPECTED</TH>
                    <TH>CHECK</TH>
                  </TR>
                </THead>
                <TBody>
                  {matchRows.map((c, i) => (
                    <TR key={`${c.position_id ?? i}`}>
                      <TD>#{c.position_id}</TD>
                      <TD className="font-bold text-ink">@{c.username}</TD>
                      <TD>
                        {c.strategy}
                        <div className="text-[11.5px] text-muted">{c.family || ''}</div>
                      </TD>
                      <TD>{c.symbol}</TD>
                      <TD>
                        <Badge variant={c.trade_type === 'BUY' ? 'green' : 'red'}>{c.trade_type}</Badge>
                      </TD>
                      <TD className="text-right">{fmtNum(c.qty, 0)}</TD>
                      <TD>
                        <Badge variant={c.status === 'OPEN' ? 'amber' : 'gray'}>{c.status}</Badge>
                      </TD>
                      <TD className="text-right">{c.orders}</TD>
                      <TD className="text-right">{c.net_qty}</TD>
                      <TD className="text-right">{c.expected_net}</TD>
                      <TD>
                        <Badge variant={c.matched ? 'green' : 'red'}>{c.matched ? 'Matched' : 'Mismatch'}</Badge>
                        {c.issue ? <div className="mt-0.5 max-w-[260px] text-[11.5px] text-amber">{c.issue}</div> : null}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : (
            <div className="mb-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-[12.8px] font-semibold leading-relaxed text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200">
              No positions to check yet — place a trade from the Engine Worker or Option Chain terminal, then run MatchPosition
              again.
            </div>
          )}

          {brokerChecks.length > 0 && (
            <>
              <div className="mb-1.5 text-[11.5px] font-bold text-muted">LIVE BROKER HOLDINGS CHECK</div>
              <div className="overflow-auto rounded-xl border border-line">
                <Table>
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>USER</TH>
                      <TH>BROKER</TH>
                      <TH>STATUS</TH>
                      <TH>DETAIL</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {brokerChecks.map((b, i) => {
                      const detail =
                        b.message ||
                        (Array.isArray(b.mismatches)
                          ? b.mismatches
                              .map(
                                (x: Row) =>
                                  `${x.symbol}: platform ${x.platform_qty || 0} vs broker ${x.broker_qty || 0}`,
                              )
                              .join('; ')
                          : '')
                      return (
                        <TR key={`${b.username ?? 'b'}-${i}`}>
                          <TD className="font-bold text-ink">@{b.username}</TD>
                          <TD>{b.broker || '—'}</TD>
                          <TD>
                            <Badge variant={brokerStatusVariant(b.status)}>{b.status}</Badge>
                          </TD>
                          <TD className="text-[11.5px]">{detail}</TD>
                        </TR>
                      )
                    })}
                  </TBody>
                </Table>
              </div>
            </>
          )}
        </div>
      )}

      <KpiGrid>
        <KpiCard
          label="Order-Book Records"
          value={s.total || 0}
          sub={`${s.platform_orders || 0} platform orders · ${s.broker_responses || 0} broker responses`}
          tone="blue"
        />
        <KpiCard label="Matched" value={s.matched || 0} sub={`Value ${fmtMoney(s.matched_value || 0)}`} tone="green" />
        <KpiCard
          label="Unmatched"
          value={s.unmatched || 0}
          sub={`${s.order_only || 0} order-only · ${s.response_only || 0} response-only · ${s.value_mismatch || 0} value mismatch`}
          tone="red"
        />
        <KpiCard
          label="Status"
          tone={reconciled ? 'green' : 'amber'}
          value={
            <span className="inline-flex items-center gap-1.5 text-[15px]">
              {reconciled ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}
              {reconciled ? 'Reconciled' : 'Needs Review'}
            </span>
          }
          sub={`Generated ${String(d.generated_at || '').slice(11)} IST`}
        />
      </KpiGrid>

      <div className="mb-3 rounded-[14px] border border-line bg-card px-3.5 py-3 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search order no, user, symbol, reason..."
            className="max-w-none min-w-[220px] flex-1"
          />
          <div className="flex items-center gap-2">
            <Switch id="rec-broker" checked={checkBroker} onCheckedChange={setCheckBroker} />
            <label htmlFor="rec-broker" className="cursor-pointer select-none whitespace-nowrap text-[11.5px] text-muted">
              Also check live broker holdings (MatchPosition)
            </label>
          </div>
        </div>
      </div>

      <TableWrap>
        <Table className="min-w-[1150px]">
          <THead>
            <TR className="hover:bg-transparent">
              <TH>#</TH>
              <TH>ORDER NO</TH>
              <TH>SOURCE</TH>
              <TH>USER</TH>
              <TH>SYMBOL</TH>
              <TH>SIDE</TH>
              <TH className="text-right">QTY</TH>
              <TH className="text-right">PRICE</TH>
              <TH>MODE</TH>
              <TH>PLATFORM</TH>
              <TH>BROKER (stat/stCode)</TH>
              <TH>RECONCILIATION</TH>
              <TH>TIME</TH>
              <TH>JSON</TH>
            </TR>
          </THead>
          <TBody>
            {filteredRows.map((x, i) => (
              <TR key={x.key || i}>
                <TD>{i + 1}</TD>
                <TD>
                  <span className="font-mono font-bold text-ink">{x.order_no || '—'}</span>
                </TD>
                <TD>
                  <Badge variant={x.source === 'platform' ? 'teal' : 'indigo'}>
                    {x.source === 'platform' ? 'Platform' : 'Broker'}
                  </Badge>
                </TD>
                <TD className="font-bold text-ink">@{x.username}</TD>
                <TD>{x.symbol || '—'}</TD>
                <TD>
                  {x.side ? <Badge variant={x.side === 'BUY' ? 'green' : 'red'}>{x.side}</Badge> : '—'}
                </TD>
                <TD className="text-right">{fmtNum(x.qty, 0)}</TD>
                <TD className="text-right">{fmtNum(x.price)}</TD>
                <TD>{x.mode ? <Badge variant={x.mode === 'LIVE' ? 'green' : 'indigo'}>{x.mode}</Badge> : '—'}</TD>
                <TD>{x.order_status || '—'}</TD>
                <TD>
                  <Badge
                    variant={x.broker_status === 'Ok' ? 'green' : x.broker_status === 'Missing' ? 'red' : 'gray'}
                  >
                    {x.broker_status || '—'}
                  </Badge>
                </TD>
                <TD>
                  <Badge variant={x.matched ? 'green' : 'red'}>{x.matched ? 'Matched' : 'Unmatched'}</Badge>
                  {x.reason && !x.matched ? (
                    <div className="mt-0.5 max-w-[220px] text-[11.5px] text-amber">{x.reason}</div>
                  ) : x.reason && x.source === 'broker' ? (
                    <div className="mt-0.5 max-w-[220px] text-[11.5px] text-muted">{x.reason}</div>
                  ) : null}
                </TD>
                <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(x.created_at)}</TD>
                <TD>
                  {x.response ? (
                    <Button variant="outline" size="xs" onClick={() => setJsonRow(x)}>
                      <Code2 className="size-3" /> JSON
                    </Button>
                  ) : (
                    '—'
                  )}
                </TD>
              </TR>
            ))}
            {filteredRows.length === 0 && (
              <TR className="hover:bg-transparent">
                <TD colSpan={14} className="border-b-0">
                  <EmptyState
                    icon={loading ? <Search /> : <Inbox />}
                    title={loading ? 'Loading reconciliation…' : 'No order-book records for this filter'}
                    sub="Reconciliation records appear here from the Orders and Trade Response tables. Use MatchPosition to verify open positions against filled orders."
                  />
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </TableWrap>

      <div className="mt-2 text-[11.5px] leading-relaxed text-muted">
        Matching rules: same nOrdNo + username; broker stat must be Ok; quantity must match exactly; filled price within 2%.
        Legacy broker records (pre-order-book history marked matched) are shown as reconciled broker records. Value mismatch /
        order-only / response-only rows are flagged Unmatched.
      </div>

      <Modal
        open={!!jsonRow}
        onClose={() => setJsonRow(null)}
        size="lg"
        title={
          <span className="flex items-center gap-2">
            <Code2 className="size-4 text-teal-d" /> Reconciliation JSON — #
            {(jsonRow?.response && (jsonRow.response.nOrdNo || jsonRow.response.order_no)) || jsonRow?.order_no || ''}
          </span>
        }
        footer={
          <Button variant="outline" size="sm" onClick={() => setJsonRow(null)}>
            Close
          </Button>
        }
      >
        {jsonRow?.response && (
          <>
            <BrokerJsonView r={jsonRow.response} />
            <div className="mt-2 text-[11.5px] text-muted">
              Source: {jsonRow.source} · {jsonRow.reason || ''}
            </div>
          </>
        )}
      </Modal>
    </>
  )
}
