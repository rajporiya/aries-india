import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { BookOpen, ExternalLink, FileText, KeyRound } from 'lucide-react'
import { api } from '@/lib/api'
import { shortDT } from '@/lib/utils'
import { useBrokerStore } from '@/stores/broker'
import { confirmDialog, toast } from '@/stores/ui'
import { PageHeader } from '@/components/shared/PageHeader'
import { FormGrid } from '@/components/shared/Primitives'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardSub } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Modal } from '@/components/ui/dialog'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { EmptyRow, LoadingCard, TableCard } from './shared'

const JSON_PRE_CLASS =
  'bg-[#0b1220] text-blue-100 border border-slate-800 rounded-[10px] p-3 font-mono text-xs whitespace-pre overflow-auto max-h-[360px]'

const KEY_PRE_CLASS =
  'bg-[#0b1220] text-blue-100 border border-slate-800 rounded-[10px] p-3 font-mono text-xs whitespace-pre-wrap break-all overflow-auto max-h-[360px]'

const BROKER_ADAPTER: Record<string, { variant: BadgeVariant; label: string }> = {
  live: { variant: 'green', label: 'LIVE' },
  beta: { variant: 'amber', label: 'BETA' },
  paper: { variant: 'indigo', label: 'PAPER' },
}

const GUIDE_ADAPTER: Record<string, { variant: BadgeVariant; label: string }> = {
  live: { variant: 'green', label: 'LIVE adapter enabled' },
  beta: { variant: 'amber', label: 'LIVE adapter (beta) — safe paper fallback' },
  paper: { variant: 'indigo', label: 'Paper execution fallback' },
}

const METHOD_BADGE: Record<string, BadgeVariant> = {
  POST: 'green',
  GET: 'blue',
  WS: 'indigo',
}

function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={
        'mb-1 mt-3 border-b border-line2 pb-1.5 text-[11px] font-extrabold uppercase tracking-[.8px] text-teal-d ' +
        (className || '')
      }
    >
      {children}
    </div>
  )
}

function BrokerGuideModal({
  guide,
  onClose,
}: {
  guide: { info: any; name: string }
  onClose: () => void
}) {
  const info = guide.info || {}
  const ad = GUIDE_ADAPTER[info.adapter] || GUIDE_ADAPTER.paper
  const pdfUrl =
    info.pdf_url || '/backend/broker-guide/' + encodeURIComponent(info.BrokerName || guide.name || 'ANGEL') + '.pdf'
  const steps: any[] = info.steps || []
  const credentials: string[] = info.credentials || []
  const apiNotes: string[] = info.api_notes || []
  const troubleshooting: Array<{ issue: string; fix: string }> = info.troubleshooting || []
  const links: Array<{ label: string; url: string }> = info.links || []

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${info.label || info.BrokerName || guide.name} — Demat / API Connection Guide`}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onClose()
              useBrokerStore.getState().openGuidesList()
            }}
          >
            <BookOpen className="size-3.5" /> All Brokers
          </Button>
          <Button
            variant="teal"
            size="sm"
            onClick={() => {
              onClose()
              useBrokerStore.getState().openBroker()
            }}
          >
            <KeyRound className="size-3.5" /> Set API Key
          </Button>
        </>
      }
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={ad.variant}>{ad.label}</Badge>
          {info.docs ? (
            <a
              className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-cyan hover:underline"
              href={info.docs}
              target="_blank"
              rel="noopener noreferrer"
            >
              Official API docs <ExternalLink className="size-3" />
            </a>
          ) : null}
        </div>
        <Button asChild variant="teal" size="xs">
          <a href={pdfUrl} target="_blank" rel="noopener noreferrer">
            <FileText className="size-3" /> Download PDF Guide
          </a>
        </Button>
      </div>

      {info.summary ? (
        <div className="mb-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200">
          {info.summary}
        </div>
      ) : null}

      <div className="mb-2.5 text-[11.5px] text-muted">
        How to create API keys with <b className="text-ink2">{info.label || guide.name}</b> and connect the demat
        account:
      </div>

      {steps.map((s, i) => (
        <div key={i} className="flex gap-2.5 border-b border-dashed border-line2 py-2 last:border-b-0">
          <div className="brand-gradient flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white">
            {i + 1}
          </div>
          <div className="min-w-0">
            <b className="text-[12.8px] text-ink">{s.title}</b>
            <div className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{s.text}</div>
          </div>
        </div>
      ))}

      {credentials.length > 0 && (
        <>
          <SectionTitle>Credentials required</SectionTitle>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-[11.5px] leading-relaxed text-ink2">
            {credentials.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </>
      )}

      {info.token_validity ? (
        <div className="mt-2 text-[11.5px] text-muted">
          <b className="text-ink2">Token validity:</b> {info.token_validity}
        </div>
      ) : null}

      {apiNotes.length > 0 && (
        <>
          <SectionTitle>API details</SectionTitle>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-[11.5px] leading-relaxed text-ink2">
            {apiNotes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </>
      )}

      {troubleshooting.length > 0 && (
        <>
          <SectionTitle>Troubleshooting</SectionTitle>
          <div className="mt-1 text-[11.5px]">
            {troubleshooting.map((t, i) => (
              <div key={i} className="mb-1.5">
                <b className="text-ink2">{t.issue}</b>
                <div className="leading-relaxed text-muted">{t.fix}</div>
              </div>
            ))}
          </div>
        </>
      )}

      {info.docs ? (
        <div className="mt-2.5 text-[11.5px] text-muted">
          Developer portal:{' '}
          <a
            className="font-semibold text-cyan hover:underline"
            href={info.portal || info.docs}
            target="_blank"
            rel="noopener noreferrer"
          >
            {info.portal || info.docs}
          </a>
        </div>
      ) : null}

      {links.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px]">
          {links.map((l, i) => (
            <a
              key={i}
              className="inline-flex items-center gap-1 font-semibold text-cyan hover:underline"
              href={l.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {l.label} <ExternalLink className="size-3" />
            </a>
          ))}
        </div>
      )}
    </Modal>
  )
}

export function SuperApiInfoPage() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [userId, setUserId] = useState('')
  const [label, setLabel] = useState('Reseller API Key')
  const [generating, setGenerating] = useState(false)
  const [keyResult, setKeyResult] = useState<any | null>(null)
  const [guide, setGuide] = useState<{ info: any; name: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const d = await api('/superadmin/api-info')
    setData(d && d.Status ? d : null)
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const staff: any[] = data?.staff || []
  const keys: any[] = data?.api_keys || []
  const docs: any[] = data?.docs || []
  const brokers: any[] = data?.brokers || []

  async function createKey(e?: FormEvent) {
    e?.preventDefault()
    if (generating) return
    const uid = userId || (staff[0] ? String(staff[0].id) : '')
    if (!uid) {
      toast('Choose an admin account first', 'warn')
      return
    }
    setGenerating(true)
    const d = await api('/superadmin/api-keys', 'POST', {
      user_id: Number(uid),
      label: label || 'Reseller API Key',
    })
    setGenerating(false)
    if (d && d.Status) {
      await load()
      setUserId('')
      setLabel('Reseller API Key')
      setKeyResult(d)
    } else {
      toast((d && d.message) || 'Failed to generate key', 'error')
    }
  }

  function revokeKey(id: number) {
    confirmDialog(
      'Revoke API key?',
      'This key will stop working immediately for future integrations.',
      async () => {
        const d = await api('/superadmin/api-keys/' + id, 'DELETE')
        if (d && d.Status) {
          toast(d.message || 'Revoked', 'success')
          await load()
        } else {
          toast((d && d.message) || 'Failed', 'error')
        }
      },
      'Revoke Key',
    )
  }

  async function openGuide(name: string) {
    const d = await api('/broker-guide/' + encodeURIComponent(name || 'ANGEL'))
    if (!d || !d.Status) {
      toast('Could not load broker guide', 'error')
      return
    }
    setGuide({ info: d.Data || {}, name })
  }

  if (!data) {
    return (
      <>
        <PageHeader title="API Create Info" crumb="API Create Info" />
        <LoadingCard text={loading ? 'Loading API info…' : 'Unable to load API info.'} />
      </>
    )
  }

  const effectiveUserId = userId || (staff[0] ? String(staff[0].id) : '')
  const baseUrl = String(data.base_url || '')

  return (
    <>
      <PageHeader
        title="API Create Info"
        crumb="API Create Info"
        sub="Reseller API access — platform base URL, endpoint reference, API key generation and broker API create guides"
        actions={<Badge variant="indigo">SuperAdmin</Badge>}
      />

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Platform API Credentials</CardTitle>
          </CardHeader>
          <div className="rounded-xl bg-linear-to-br from-[#07111f] via-[#0a3550] to-[#0b4a63] p-3.5 font-mono text-[13px] text-sky-100">
            <div className="text-[11px] font-bold uppercase tracking-[.5px] text-sky-300">Base URL</div>
            <b className="break-all">{baseUrl}/backend</b>
            <div className="mt-1.5 text-[11px] font-bold uppercase tracking-[.5px] text-sky-300">WebSocket</div>
            <b className="break-all">{baseUrl.replace(/^http/, 'ws')}/ws/quotes</b>
          </div>

          <form id="sa-key-form" className="mt-3" onSubmit={createKey}>
            <FormGrid>
              <Field label="Admin / SubAdmin Account" htmlFor="sa-key-user">
                <NativeSelect
                  id="sa-key-user"
                  value={effectiveUserId}
                  onChange={(e) => setUserId(e.target.value)}
                >
                  {staff.length ? (
                    staff.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.name || s.username} (@{s.username}) · {s.role}
                      </option>
                    ))
                  ) : (
                    <option value="">No admins yet</option>
                  )}
                </NativeSelect>
              </Field>
              <Field label="Key Label" htmlFor="sa-key-label">
                <Input
                  id="sa-key-label"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Website CRM integration"
                />
              </Field>
            </FormGrid>
          </form>

          <Button variant="teal" size="sm" className="mt-2.5" onClick={() => void createKey()} disabled={generating}>
            <KeyRound className="size-3.5" /> Generate API Key
          </Button>
          <div className="mt-1.5 text-[11.5px] text-muted">
            The generated key is shown once. Revoke any key instantly from the table below.
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              Reseller Accounts <CardSub>{staff.length} admins / subadmins</CardSub>
            </CardTitle>
          </CardHeader>
          <div className="max-h-[250px] overflow-auto">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>USERNAME</TH>
                  <TH>NAME</TH>
                  <TH>ROLE</TH>
                  <TH>EMAIL</TH>
                </TR>
              </THead>
              <TBody>
                {staff.map((s, i) => (
                  <TR key={`${s.id}-${i}`}>
                    <TD>
                      <b>@{s.username}</b>
                    </TD>
                    <TD>{s.name || ''}</TD>
                    <TD>
                      <Badge variant={s.role === 'admin' ? 'teal' : 'blue'}>{s.role}</Badge>
                    </TD>
                    <TD className="text-[11.5px] text-muted">{s.email || '—'}</TD>
                  </TR>
                ))}
                {staff.length === 0 && <EmptyRow colSpan={4} title="No admin accounts" />}
              </TBody>
            </Table>
          </div>
        </Card>
      </div>

      <TableCard className="mb-4" title="Generated API Keys" right={`${keys.length} keys`}>
        {keys.length ? (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>ACCOUNT</TH>
                <TH>LABEL</TH>
                <TH>API KEY</TH>
                <TH>STATUS</TH>
                <TH>CREATED</TH>
                <TH>ACTION</TH>
              </TR>
            </THead>
            <TBody>
              {keys.map((k, i) => (
                <TR key={`${k.id}-${i}`}>
                  <TD>
                    <b>@{k.username}</b>
                    <div className="text-[11.5px] text-muted">{k.user_name || ''}</div>
                  </TD>
                  <TD>{k.label || ''}</TD>
                  <TD className="font-mono text-[11px]">{k.masked_key}</TD>
                  <TD>
                    <Badge variant={k.status === 'Active' ? 'green' : 'gray'}>{k.status}</Badge>
                  </TD>
                  <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(k.created_at)}</TD>
                  <TD>
                    {k.status === 'Active' ? (
                      <Button variant="dangerSoft" size="xs" onClick={() => revokeKey(k.id)}>
                        Revoke
                      </Button>
                    ) : (
                      <span className="text-[11.5px] text-muted">—</span>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <div className="px-4 py-9 text-center text-muted">
            <div className="mb-1.5 flex justify-center opacity-50 [&_svg]:size-7">
              <KeyRound />
            </div>
            <div className="text-[13.5px] font-bold text-ink2">No API keys generated yet</div>
            <div className="mt-0.5 text-xs">Choose an admin account and click Generate API Key.</div>
          </div>
        )}
      </TableCard>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>
            API Endpoint Reference <CardSub>Use header Authorization: Bearer &lt;token&gt;</CardSub>
          </CardTitle>
        </CardHeader>
        <div className="overflow-auto">
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>METHOD</TH>
                <TH>ENDPOINT</TH>
                <TH>DESCRIPTION</TH>
              </TR>
            </THead>
            <TBody>
              {docs.map((x, i) => (
                <TR key={`${x.path}-${i}`}>
                  <TD>
                    <Badge variant={METHOD_BADGE[x.method] || 'amber'}>{x.method}</Badge>
                  </TD>
                  <TD className="font-mono">
                    <b>{x.path}</b>
                  </TD>
                  <TD className="text-[11.5px] text-muted">{x.desc}</TD>
                </TR>
              ))}
              {docs.length === 0 && <EmptyRow colSpan={3} title="No endpoint reference available" />}
            </TBody>
          </Table>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            Broker API Create Info{' '}
            <CardSub>Reseller &amp; client broker apps — click Guide for step-by-step instructions</CardSub>
          </CardTitle>
        </CardHeader>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {brokers.map((b) => {
            const ad = BROKER_ADAPTER[b.adapter] || { variant: 'gray' as const, label: 'PAPER' }
            const pdf = b.pdf_url || '/backend/broker-guide/' + encodeURIComponent(b.name) + '.pdf'
            return (
              <div
                key={b.name}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line2 bg-soft px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <b className="text-[12.8px] text-ink">{b.label}</b>
                    <Badge variant={ad.variant}>{ad.label}</Badge>
                  </div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-muted">
                    {(b.fields || []).map((f: any) => f.label).join(' · ')}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {b.docs ? (
                    <a
                      className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-cyan hover:underline"
                      href={b.docs}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Docs <ExternalLink className="size-3" />
                    </a>
                  ) : null}
                  <Button asChild variant="teal" size="xs">
                    <a href={pdf} target="_blank" rel="noopener noreferrer">
                      <FileText className="size-3" /> PDF
                    </a>
                  </Button>
                  <Button variant="outline" size="xs" onClick={() => void openGuide(b.name)}>
                    <BookOpen className="size-3" /> Guide
                  </Button>
                </div>
              </div>
            )
          })}
          {brokers.length === 0 && (
            <div className="text-[11.5px] text-muted md:col-span-2">No broker guides configured.</div>
          )}
        </div>
      </Card>

      {keyResult && (
        <Modal
          open
          onClose={() => setKeyResult(null)}
          size="sm"
          title={
            <>
              <KeyRound className="size-4 text-teal" /> API Key Generated
            </>
          }
          footer={
            <Button variant="teal" size="sm" onClick={() => setKeyResult(null)}>
              Done
            </Button>
          }
        >
          <div className="mb-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[12.8px] font-semibold text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200">
            Copy this key now — it is shown only once.
          </div>
          <pre className={KEY_PRE_CLASS}>{keyResult.api_key}</pre>
          <div className="mt-2 text-[11.5px] text-muted">
            Account: <b className="text-ink">@{keyResult.username}</b> · {keyResult.label}
          </div>
        </Modal>
      )}

      {guide && <BrokerGuideModal guide={guide} onClose={() => setGuide(null)} />}
    </>
  )
}
