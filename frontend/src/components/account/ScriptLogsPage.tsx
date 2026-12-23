import { useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, FileText, ScrollText, Search } from 'lucide-react'
import { api } from '@/lib/api'
import { shortDT } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { PageHeader, EmptyState } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, SearchBar, SearchInput } from '@/components/shared/Primitives'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

function actionVariant(action: unknown): BadgeVariant {
  const a = String(action || '')
  if (/Resumed|Added|Allotted/.test(a)) return 'green'
  if (/Removed|Paused/.test(a)) return 'amber'
  return 'blue'
}

export function ScriptLogsPage() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      const d = await api('/account/script-logs')
      if (cancelled) return
      if (d && d.Status) {
        setData(d)
        setErrorMsg('')
      } else {
        const msg = d?.message || 'Unable to load script logs'
        setErrorMsg(msg)
        toast(msg, 'error')
      }
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const scripts: any[] = Array.isArray(data?.scripts) ? data.scripts : []
  const logs: any[] = Array.isArray(data?.Data) ? data.Data : []
  const summary = data?.summary || {}

  const needle = query.trim().toLowerCase()
  const filteredScripts = useMemo(() => {
    if (!needle) return scripts
    return scripts.filter((x) =>
      `${x.strategy || ''} ${x.main_strategy || ''} ${x.symbol || ''} ${x.execution || ''}`.toLowerCase().includes(needle),
    )
  }, [scripts, needle])
  const filteredLogs = useMemo(() => {
    if (!needle) return logs
    return logs.filter((l) =>
      `${l.strategy || ''} ${l.symbol || ''} ${l.action || ''} ${l.detail || ''}`.toLowerCase().includes(needle),
    )
  }, [logs, needle])

  const header = (
    <PageHeader
      title="User Script Logs"
      sub="Audit log of every strategy script allotted to you, added, paused, resumed or removed — plus currently active scripts"
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to="/user/dashboard">
            My Strategies <ArrowRight className="size-3.5" />
          </Link>
        </Button>
      }
    />
  )

  if (!data) {
    return (
      <>
        {header}
        <div className="rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          {loading ? (
            <div className="text-xs text-muted">Loading script logs…</div>
          ) : (
            <>
              <div className="text-[13px] font-bold text-ink2">{errorMsg || 'Unable to load script logs.'}</div>
              <Button variant="teal" size="sm" className="mt-3" onClick={() => setReloadKey((k) => k + 1)}>
                Retry
              </Button>
            </>
          )}
        </div>
      </>
    )
  }

  const pausedRemoved = Number(summary.actions?.Paused || 0) + Number(summary.actions?.Removed || 0)

  return (
    <>
      {header}

      <KpiGrid>
        <KpiCard
          label="Allotted Scripts"
          tone="blue"
          value={summary.scripts || 0}
          sub="Currently assigned to your account"
        />
        <KpiCard label="Active Scripts" tone="green" value={summary.active || 0} sub="Enabled for the engine" />
        <KpiCard label="Log Entries" tone="teal" value={summary.logs || 0} sub="Latest 300 actions" />
        <KpiCard label="Paused / Removed" tone="amber" value={pausedRemoved} sub="Audit events" />
      </KpiGrid>

      <SearchBar>
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search strategy, symbol, action, detail..."
          className="max-w-none"
        />
      </SearchBar>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <b className="text-[12.5px] text-ink">Current Scripts</b>
            <span className="text-[11.5px] text-muted">
              {needle ? `${filteredScripts.length} of ${scripts.length} scripts` : `${scripts.length} scripts`}
            </span>
          </div>
          {filteredScripts.length ? (
            <div className="max-h-[480px] overflow-auto">
              <Table className="min-w-[860px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>ID</TH>
                    <TH>STRATEGY</TH>
                    <TH>SYMBOL</TH>
                    <TH>ACTIVE</TH>
                    <TH>ENGINE</TH>
                    <TH>EXECUTION</TH>
                    <TH className="text-right">QTY</TH>
                    <TH>ALLOTTED</TH>
                  </TR>
                </THead>
                <TBody>
                  {filteredScripts.map((x: any, i: number) => (
                    <TR key={x.csid ?? x.sid ?? i}>
                      <TD>#{x.sid}</TD>
                      <TD>
                        <b>{x.strategy}</b>
                        <div className="text-[11.5px] text-muted">
                          {x.main_strategy} · {x.group || ''}
                        </div>
                      </TD>
                      <TD>
                        {x.symbol}
                        <div className="text-[11.5px] text-muted">{x.exchange}</div>
                      </TD>
                      <TD>
                        <Badge variant={x.active ? 'green' : 'gray'}>{x.active ? 'Active' : 'Paused'}</Badge>
                      </TD>
                      <TD>
                        <Badge variant={x.trading ? 'green' : 'amber'}>{x.trading ? 'Running' : 'Paused'}</Badge>
                      </TD>
                      <TD>
                        <Badge variant="indigo">{x.execution || 'Mock Trade'}</Badge>
                      </TD>
                      <TD className="text-right">{x.qty != null ? x.qty : '—'}</TD>
                      <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(x.allotted_at)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : scripts.length === 0 ? (
            <EmptyState icon={<ScrollText />} title="No scripts allotted yet" />
          ) : (
            <EmptyState icon={<Search />} title="No matching scripts" sub="Try a different search term." />
          )}
        </Card>

        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <b className="text-[12.5px] text-ink">Script Logs</b>
            <span className="text-[11.5px] text-muted">
              {needle ? `${filteredLogs.length} of ${logs.length} entries` : `${logs.length} entries`}
            </span>
          </div>
          {filteredLogs.length ? (
            <div className="max-h-[480px] overflow-auto">
              <Table className="min-w-[620px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>TIME</TH>
                    <TH>SCRIPT</TH>
                    <TH>ACTION</TH>
                    <TH>DETAIL</TH>
                  </TR>
                </THead>
                <TBody>
                  {filteredLogs.map((l: any, i: number) => (
                    <TR key={l.id ?? i}>
                      <TD className="whitespace-nowrap text-[11.5px]">{shortDT(l.created_at)}</TD>
                      <TD>
                        <b>{l.strategy || 'Script'}</b>
                        <div className="text-[11.5px] text-muted">
                          {l.symbol || ''}
                          {l.script_id ? ` · #${l.script_id}` : ''}
                        </div>
                      </TD>
                      <TD>
                        <Badge variant={actionVariant(l.action)}>{l.action || '—'}</Badge>
                      </TD>
                      <TD className="text-[11.5px]">{l.detail || '—'}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : logs.length === 0 ? (
            <EmptyState icon={<FileText />} title="No script logs yet" />
          ) : (
            <EmptyState icon={<Search />} title="No matching log entries" sub="Try a different search term." />
          )}
        </Card>
      </div>
    </>
  )
}
