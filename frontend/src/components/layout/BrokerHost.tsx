import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Copy, ExternalLink, FileText, KeyRound } from 'lucide-react'
import { api } from '@/lib/api'
import { buildBrokerPayload, clientBrokerRedirectUrls, type BrokerDef, type BrokerDetail, type BrokerFieldDef } from '@/lib/broker'
import { copyText, shortDT } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth'
import { useBrokerStore } from '@/stores/broker'
import { toast } from '@/stores/ui'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Modal } from '@/components/ui/dialog'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { EmptyState } from '@/components/shared/PageHeader'

export function adapterBadge(adapter?: string): [BadgeVariant, string] {
  return ({ live: ['green', 'LIVE adapter'], beta: ['amber', 'LIVE adapter (beta)'], paper: ['indigo', 'Paper execution'] } as Record<string, [BadgeVariant, string]>)[adapter || 'paper'] || ['gray', 'Paper execution']
}

function fieldDefaults(def: BrokerDef | undefined, detail: BrokerDetail | null, secretValues: Record<string, string>) {
  const out: Record<string, string> = {}
  const staff = ['admin', 'subadmin', 'superadmin'].includes(useAuthStore.getState().user?.role || '')
  for (const f of def?.fields || []) {
    const revealDhan = staff && def?.name === 'DHAN' && (f.key === 'pwd' || f.key === 'api_key')
    const rev = revealDhan ? secretValues[f.key] ?? '' : ''
    if (f.secret) out[f.key] = rev
    else out[f.key] = detail?.values?.[f.key] || ''
  }
  return out
}

export function BrokerHost() {
  const target = useBrokerStore((s) => s.brokerTarget)
  const closeBroker = useBrokerStore((s) => s.closeBroker)
  const refresh = useBrokerStore((s) => s.refresh)
  const bump = useBrokerStore((s) => s.bump)

  const [brokers, setBrokers] = useState<BrokerDef[]>([])
  const [detail, setDetail] = useState<BrokerDetail | null>(null)
  const [secretValues, setSecretValues] = useState<Record<string, string>>({})
  const [brokerName, setBrokerName] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!target) return
    let cancelled = false
    // Never show the previous client's broker/fields while the new target is loading.
    setBrokers([])
    setDetail(null)
    setSecretValues({})
    setBrokerName('')
    setFields({})
    setSaving(false)
    setLoading(true)
    ;(async () => {
      const [bl, bd] = await Promise.all([api('/Brokernamelist'), api('/Broker/' + encodeURIComponent(target))])
      if (cancelled) return
      if (!bl || !bl.Status) {
        toast('Could not load broker list', 'error')
        setLoading(false)
        closeBroker()
        return
      }
      const list: BrokerDef[] = bl.brokers || []
      const dt: BrokerDetail | null = bd?.BrokerDetail?.[0] || null
      let secrets: Record<string, string> = {}
      if (dt && dt.broker_name === 'DHAN' && ['admin', 'subadmin', 'superadmin'].includes(useAuthStore.getState().user?.role || '')) {
        try {
          const dc = await api('/BrokerDhanCredentials/' + encodeURIComponent(target))
          if (dc?.Status && dc.has_dhan) secrets = { api_key: dc.api_key || '', pwd: dc.pwd || '' }
        } catch {
          /* ignore */
        }
      }
      if (cancelled) return
      const initial = dt?.broker_name || list[0]?.name || ''
      setBrokers(list)
      setDetail(dt)
      setSecretValues(secrets)
      setBrokerName(initial)
      setFields(fieldDefaults(list.find((b) => b.name === initial), dt, secrets))
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [target])

  const def = useMemo(() => brokers.find((b) => b.name === brokerName), [brokers, brokerName])
  const activeDetail = detail && detail.broker_name === brokerName ? detail : null

  function changeBroker(name: string) {
    setBrokerName(name)
    setFields(fieldDefaults(brokers.find((b) => b.name === name), detail && detail.broker_name === name ? detail : null, secretValues))
  }

  async function save() {
    if (!def) return
    const cleaned: Record<string, string> = {}
    for (const f of def.fields || []) cleaned[f.key] = (fields[f.key] || '').trim()
    const res = buildBrokerPayload(def, cleaned, activeDetail)
    if (res.error) {
      toast(res.error, 'error')
      return
    }
    setSaving(true)
    const d = await api('/Broker', 'POST', { ...(res.payload || {}), Username: target || '' })
    setSaving(false)
    if (d?.Status) {
      toast(d.message || 'Broker key updated successfully.', 'success')
      closeBroker()
      await refresh()
      bump()
    } else toast(d?.message || 'Failed to update broker key', 'error')
  }

  const staff = ['admin', 'subadmin', 'superadmin'].includes(useAuthStore.getState().user?.role || '')
  const [adVariant, adLabel] = adapterBadge(def?.adapter)
  const savedSecrets = activeDetail?.saved_secrets || []

  return (
    <Modal
      open={!!target}
      onClose={closeBroker}
      size="lg"
      title={
        <>
          <KeyRound className="size-4 text-teal" /> Set API Key — @{target}
        </>
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={closeBroker}>
            Cancel
          </Button>
          <Button variant="outline" size="sm" onClick={() => useBrokerStore.getState().openGuidesList()}>
            <FileText className="size-3.5" /> All Broker Guides
          </Button>
          <Button variant="teal" size="sm" onClick={save} disabled={saving || loading || !def}>
            {saving ? 'Saving…' : 'Save API Key'}
          </Button>
        </>
      }
    >
      {loading ? (
        <div className="py-8 text-center text-xs text-muted">Loading broker details…</div>
      ) : (
        <>
          <div className={`mb-3 rounded-xl border px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed ${detail?.connected ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200' : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200'}`}>
            {detail ? (
              detail.connected ? (
                <>
                  <CheckCircle2 className="mr-1 inline size-4" /> Connected to <b>{detail.broker_label}</b>
                  {detail.connected_at ? ` • since ${shortDT(detail.connected_at)}` : ''} — Live Trading is ON.
                </>
              ) : (
                <>
                  Saved broker: <b>{detail.broker_label}</b> — not connected. Save any changes, then turn ON the Live Trading toggle.
                </>
              )
            ) : (
              "No broker API key saved yet. Choose your broker below, paste the API credentials from your broker's developer portal and press Save."
            )}
          </div>

          <Field label="Broker Name" className="mb-3">
            <NativeSelect value={brokerName} onChange={(e) => changeBroker(e.target.value)}>
              {brokers.map((b) => (
                <option key={b.name} value={b.name}>
                  {b.label} ({b.name})
                </option>
              ))}
            </NativeSelect>
          </Field>

          {def && (
            <div className="mb-3 rounded-xl border border-line2 bg-soft px-3 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <b className="text-[12.5px]">{def.label} — Demat / API connection guide</b>{' '}
                  <Badge variant={adVariant}>{adLabel}</Badge>
                  <div className="mt-1 text-[11.5px] text-muted">Fields marked * are required. See the full step-by-step guide to create API keys in {def.label}.</div>
                  {def.name === 'DHAN' && (
                    <div className="mt-1 text-[11.5px] leading-relaxed text-teal-d">
                      <b>Dhan login:</b> save your Client ID, API Key and API Secret, then turn ON Live Trading — Dhan's secure login page opens and the 24-hour access token is generated automatically after login + 2FA.
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button variant="outline" size="xs" onClick={() => useBrokerStore.getState().openGuide(def.name)}>
                    View Guide
                  </Button>
                  <Button variant="outline" size="xs" asChild>
                    <a href={def.pdf_url || `/backend/broker-guide/${encodeURIComponent(def.name)}.pdf`} target="_blank" rel="noopener noreferrer">
                      PDF Guide
                    </a>
                  </Button>
                  {def.docs && (
                    <a className="text-[11.5px] font-bold text-cyan hover:underline" href={def.docs} target="_blank" rel="noopener noreferrer">
                      Official docs <ExternalLink className="inline size-3" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-x-3.5 gap-y-3 md:grid-cols-2">
            {(def?.fields || []).map((f: BrokerFieldDef) => {
              const revealDhan = staff && def?.name === 'DHAN' && f.secret && (f.key === 'pwd' || f.key === 'api_key') && !!(secretValues[f.key] || '')
              const savedMark = f.secret && savedSecrets.includes(f.key) && !revealDhan
              return (
                <Field
                  key={`${def?.name}-${f.key}`}
                  label={
                    <>
                      {f.label}
                      {f.required ? ' *' : ''}
                      {savedMark && <span className="font-medium text-muted"> (saved — leave blank to keep)</span>}
                      {revealDhan && <span className="font-medium text-muted"> (visible to Admin / SubAdmin)</span>}
                    </>
                  }
                >
                  <Input
                    value={fields[f.key] || ''}
                    onChange={(e) => setFields((p) => ({ ...p, [f.key]: e.target.value }))}
                    placeholder={f.ph || f.label}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </Field>
              )
            })}
          </div>
          <div className="mt-3 text-[11.5px] leading-relaxed text-muted">
            Credentials are stored encrypted on your server only and are used for your broker / demat connection &amp; live-trading status. For Dhan, the saved API Key &amp; API Secret stay visible to Admin / SubAdmins; other secret fields are never shown again after saving. Each broker has a step-by-step guide and downloadable PDF (see the guide box above).
          </div>
        </>
      )}
    </Modal>
  )
}

export function BrokerGuideHost() {
  const guideName = useBrokerStore((s) => s.guideName)
  const closeGuide = useBrokerStore((s) => s.closeGuide)
  const guidesOpen = useBrokerStore((s) => s.guidesOpen)
  const closeGuidesList = useBrokerStore((s) => s.closeGuidesList)
  const [guide, setGuide] = useState<any>(null)
  const [guides, setGuides] = useState<any[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!guideName) return
    let cancelled = false
    setLoading(true)
    setGuide(null)
    api('/broker-guide/' + encodeURIComponent(guideName)).then((d) => {
      if (cancelled) return
      if (d?.Status) setGuide(d.Data || {})
      else toast('Could not load broker guide', 'error')
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [guideName])

  useEffect(() => {
    if (!guidesOpen) return
    let cancelled = false
    api('/broker/guides').then((d) => {
      if (cancelled) return
      if (d?.Status) setGuides(d.guides || [])
    })
    return () => {
      cancelled = true
    }
  }, [guidesOpen])

  const adVariant: BadgeVariant = guide ? adapterBadge(guide.adapter)[0] : 'gray'
  const adText = guide ? (guide.adapter === 'live' ? 'LIVE adapter enabled' : guide.adapter === 'beta' ? 'LIVE adapter (beta) — safe paper fallback' : 'Paper execution fallback') : ''

  return (
    <>
      <Modal
        open={!!guideName}
        onClose={closeGuide}
        size="lg"
        title={guide ? `${guide.label || guide.BrokerName || guideName} — Demat / API Connection Guide` : 'Broker Guide'}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={closeGuide}>
              Close
            </Button>
            <Button variant="outline" size="sm" onClick={() => useBrokerStore.getState().openGuidesList()}>
              All Brokers
            </Button>
            <Button
              variant="teal"
              size="sm"
              onClick={() => {
                closeGuide()
                useBrokerStore.getState().openBroker()
              }}
            >
              <KeyRound className="size-3.5" /> Set API Key
            </Button>
          </>
        }
      >
        {loading || !guide ? (
          <div className="py-8 text-center text-xs text-muted">Loading guide…</div>
        ) : (
          <>
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <Badge variant={adVariant}>{adText}</Badge>
                {guide.docs && (
                  <a className="ml-2 text-[11.5px] font-bold text-cyan hover:underline" href={guide.docs} target="_blank" rel="noopener noreferrer">
                    Official API docs <ExternalLink className="inline size-3" />
                  </a>
                )}
              </div>
              <Button variant="teal" size="xs" asChild>
                <a href={guide.pdf_url || `/backend/broker-guide/${encodeURIComponent(guideName || 'ANGEL')}.pdf`} target="_blank" rel="noopener noreferrer">
                  Download PDF Guide
                </a>
              </Button>
            </div>
            {guide.summary && (
              <div className="mb-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200">
                {guide.summary}
              </div>
            )}
            <div className="mb-2.5 text-[11.5px] text-muted">
              How to create API keys with <b>{guide.label || guideName}</b> and connect the demat account:
            </div>
            {(guide.steps || []).map((s: any, i: number) => (
              <div key={i} className="flex items-start gap-2.5 border-b border-dashed border-line2 py-2 last:border-b-0">
                <div className="brand-gradient flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white">{i + 1}</div>
                <div>
                  <b className="text-[12.5px] text-ink">{s.title}</b>
                  <div className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{s.text}</div>
                </div>
              </div>
            ))}
            {(guide.credentials || []).length > 0 && (
              <>
                <div className="mt-3 border-b border-line2 pb-1 text-[11px] font-extrabold uppercase tracking-[.8px] text-teal-d">Credentials required</div>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-[11.5px] leading-relaxed text-ink2">
                  {guide.credentials.map((c: string, i: number) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </>
            )}
            {guide.token_validity && (
              <div className="mt-2 text-[11.5px] text-muted">
                <b>Token validity:</b> {guide.token_validity}
              </div>
            )}
            {(guide.api_notes || []).length > 0 && (
              <>
                <div className="mt-3 border-b border-line2 pb-1 text-[11px] font-extrabold uppercase tracking-[.8px] text-teal-d">API details</div>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-[11.5px] leading-relaxed text-ink2">
                  {guide.api_notes.map((n: string, i: number) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </>
            )}
            {(guide.troubleshooting || []).length > 0 && (
              <>
                <div className="mt-3 border-b border-line2 pb-1 text-[11px] font-extrabold uppercase tracking-[.8px] text-teal-d">Troubleshooting</div>
                <div className="mt-1 space-y-1.5">
                  {guide.troubleshooting.map((t: any, i: number) => (
                    <div key={i}>
                      <b className="text-[12px]">{t.issue}</b>
                      <div className="text-[11.5px] leading-relaxed text-muted">{t.fix}</div>
                    </div>
                  ))}
                </div>
              </>
            )}
            {guide.portal && (
              <div className="mt-2.5 text-[11.5px] text-muted">
                Developer portal:{' '}
                <a className="font-bold text-cyan hover:underline" href={guide.portal} target="_blank" rel="noopener noreferrer">
                  {guide.portal}
                </a>
              </div>
            )}
            {(guide.links || []).length > 0 && (
              <div className="mt-2 flex flex-wrap gap-3 text-[11.5px]">
                {guide.links.map((l: any, i: number) => (
                  <a key={i} className="font-bold text-cyan hover:underline" href={l.url} target="_blank" rel="noopener noreferrer">
                    {l.label} <ExternalLink className="inline size-3" />
                  </a>
                ))}
              </div>
            )}
          </>
        )}
      </Modal>

      <Modal
        open={guidesOpen}
        onClose={closeGuidesList}
        size="lg"
        title="Broker / Demat Connection Guides — all platforms"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={closeGuidesList}>
              Close
            </Button>
            <Button
              variant="teal"
              size="sm"
              onClick={() => {
                closeGuidesList()
                useBrokerStore.getState().openBroker()
              }}
            >
              <KeyRound className="size-3.5" /> Set API Key
            </Button>
          </>
        }
      >
        <div className="mb-2.5 text-[11.5px] text-muted">
          Step-by-step instructions to create API keys in each broker app / portal, connect your demat account and enable Live Trading. Download the PDF guide for any platform.
        </div>
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {guides.map((g) => {
            const [av, al] = adapterBadge(g.adapter)
            return (
              <div key={g.name} className="flex items-center justify-between gap-2.5 rounded-xl border border-line2 bg-soft px-3 py-2.5">
                <div className="min-w-0">
                  <b className="text-[12.5px]">{g.label}</b> <Badge variant={av}>{al}</Badge>
                  <div className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-muted">{(g.summary || '').slice(0, 150)}{(g.summary || '').length > 150 ? '…' : ''}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button variant="outline" size="xs" onClick={() => useBrokerStore.getState().openGuide(g.name)}>
                    Guide
                  </Button>
                  <Button variant="teal" size="xs" asChild>
                    <a href={g.pdf_url} target="_blank" rel="noopener noreferrer">
                      PDF
                    </a>
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      </Modal>
    </>
  )
}

/** Reusable broker accounts table used by pages (currently exported for potential reuse). */
export function BrokerAccountsTable({ items }: { items: any[] }) {
  const bump = useBrokerStore((s) => s.bump)
  if (!items.length) return <EmptyState icon={<KeyRound />} title="No broker API keys saved yet" sub="Clients can save their own broker credentials from Set API Key." />
  return (
    <TableWrap className="rounded-none border-0 shadow-none">
      <Table className="min-w-[900px]">
        <THead>
          <TR className="hover:bg-transparent">
            <TH>USER</TH>
            <TH>BROKER</TH>
            <TH>CLIENT ID / API KEY</TH>
            <TH>STATUS</TH>
            <TH>UPDATED</TH>
            <TH>REDIRECT URL</TH>
            <TH>API GUIDE</TH>
          </TR>
        </THead>
        <TBody>
          {items.map((x) => {
            const urls = clientBrokerRedirectUrls(x.username)
            return (
              <TR key={x.username}>
                <TD>
                  <b>@{x.username}</b>
                  <div className="text-[11.5px] text-muted">{x.name} • {x.role}{x.account_type === 'demo' ? ' • Demo' : ''}</div>
                </TD>
                <TD>
                  <b>{x.broker_label || x.broker_name}</b>
                  <div className="text-[11.5px] text-muted">{x.broker_name}</div>
                </TD>
                <TD>
                  {x.userid || '-'}
                  <div className="text-[11.5px] text-muted">Key {x.api_key_masked || '-'}</div>
                </TD>
                <TD>
                  {x.connected ? (
                    <>
                      <Badge variant="green">Connected</Badge>
                      <div className="text-[11.5px] text-muted">Live Trading ON</div>
                    </>
                  ) : (
                    <Badge variant="gray">Not connected</Badge>
                  )}
                </TD>
                <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(x.updated_at || x.connected_at)}</TD>
                <TD>
                  <div className="flex items-center gap-1.5">
                    <code className="inline-block max-w-[250px] truncate align-middle font-mono text-[11.5px]" title={urls.primary}>
                      {urls.primary}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      title="Copy Redirect URL"
                      aria-label="Copy Redirect URL"
                      onClick={() => {
                        void copyText(urls.primary).then((ok) => toast(ok ? 'Redirect URL copied' : 'Copy failed', ok ? 'success' : 'error'))
                      }}
                    >
                      <Copy className="size-3" />
                    </Button>
                  </div>
                </TD>
                <TD className="whitespace-nowrap">
                  <div className="flex gap-1.5">
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        useBrokerStore.getState().openBroker(x.username)
                        bump()
                      }}
                    >
                      Set API Key
                    </Button>
                    <Button variant="outline" size="xs" onClick={() => useBrokerStore.getState().openGuide(x.broker_name)}>
                      API Create Info
                    </Button>
                  </div>
                </TD>
              </TR>
            )
          })}
        </TBody>
      </Table>
    </TableWrap>
  )
}
