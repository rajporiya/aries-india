import { useCallback, useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Clock, Inbox, Mail, Save, Send, Server } from 'lucide-react'
import { api } from '@/lib/api'
import { toast } from '@/stores/ui'
import { shortDT } from '@/lib/utils'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { FormGrid, StatMini } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

type Row = Record<string, any>

interface SysForm {
  smtp_host: string
  smtp_port: string
  smtp_user: string
  smtp_pass: string
  smtp_from: string
  alert_email: string
  smtp_tls: boolean
  maintenance_mode: boolean
  notify_expiry_days: string
  system_timezone: string
}

function formFromData(s: Row): SysForm {
  return {
    smtp_host: String(s.smtp_host || ''),
    smtp_port: String(s.smtp_port || '587'),
    smtp_user: String(s.smtp_user || ''),
    smtp_pass: '',
    smtp_from: String(s.smtp_from || ''),
    alert_email: String(s.alert_email || ''),
    smtp_tls: s.smtp_tls === '1' || s.smtp_tls === 1 || s.smtp_tls === true,
    maintenance_mode: s.maintenance_mode === '1' || s.maintenance_mode === 1 || s.maintenance_mode === true,
    notify_expiry_days: String(s.notify_expiry_days || '3'),
    system_timezone: String(s.system_timezone || 'Asia/Kolkata'),
  }
}

const BANNER_OK =
  'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200'
const BANNER_WARN =
  'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200'

export function SystemPage() {
  const [data, setData] = useState<Row | null>(null)
  const [logs, setLogs] = useState<Row[]>([])
  const [resets, setResets] = useState<Row[]>([])
  const [form, setForm] = useState<SysForm | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const d = await api('/system/settings')
    if (d && d.Status) {
      const s = d.Data || {}
      setData(s)
      setLogs(d.email_log || [])
      setResets(Array.isArray(d.password_resets) ? d.password_resets : [])
      setForm(formFromData(s))
    } else if (d && d.message) {
      toast(d.message, 'error')
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const patch = (partial: Partial<SysForm>) => {
    setForm((prev) => (prev ? { ...prev, ...partial } : prev))
  }

  const save = async () => {
    if (!form || saving) return
    setSaving(true)
    const body: Record<string, unknown> = {
      smtp_host: form.smtp_host,
      smtp_port: form.smtp_port,
      smtp_user: form.smtp_user,
      smtp_from: form.smtp_from,
      alert_email: form.alert_email,
      notify_expiry_days: form.notify_expiry_days,
      system_timezone: form.system_timezone,
      smtp_tls: form.smtp_tls,
      maintenance_mode: form.maintenance_mode,
    }
    if (form.smtp_pass) body.smtp_pass = form.smtp_pass
    const d = await api('/system/settings', 'PUT', body)
    setSaving(false)
    if (d && d.Status) {
      toast(d.message || 'Settings saved', 'success')
      await load()
    } else {
      toast((d && d.message) || 'Failed to save settings', 'error')
    }
  }

  const testEmail = async () => {
    if (!form || testing) return
    setTesting(true)
    const d = await api('/system/test-email', 'POST', { to: form.alert_email })
    setTesting(false)
    toast((d && d.message) || 'Done', d && d.Status ? 'success' : 'warn')
    const g = await api('/system/settings')
    if (g && g.Status) {
      setData(g.Data || {})
      setLogs(g.email_log || [])
      setResets(Array.isArray(g.password_resets) ? g.password_resets : [])
    }
  }

  const header = (
    <PageHeader
      title="System & SMTP"
      crumb="System & SMTP"
      sub="SMTP mail server, expiry notification settings, timezone, maintenance mode and outbound email log"
      actions={<Badge variant="teal">Admin</Badge>}
    />
  )

  if (!data || !form) {
    return (
      <>
        {header}
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          {loading ? 'Loading system settings…' : 'Unable to load system settings.'}
        </div>
      </>
    )
  }

  const smtpConfigured = !!String(data.smtp_host || '').trim()

  return (
    <>
      {header}

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
          <div className="mb-2.5 flex items-center gap-2 text-sm font-extrabold text-ink">
            <Mail className="size-4 text-teal-d" /> SMTP Mail Settings
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <FormGrid>
              <Field label="SMTP Host" htmlFor="sys-smtp-host">
                <Input
                  id="sys-smtp-host"
                  value={form.smtp_host}
                  onChange={(e) => patch({ smtp_host: e.target.value })}
                  placeholder="smtp.gmail.com"
                />
              </Field>
              <Field label="SMTP Port" htmlFor="sys-smtp-port">
                <Input
                  id="sys-smtp-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={form.smtp_port}
                  onChange={(e) => patch({ smtp_port: e.target.value })}
                />
              </Field>
              <Field label="SMTP Username" htmlFor="sys-smtp-user">
                <Input
                  id="sys-smtp-user"
                  value={form.smtp_user}
                  onChange={(e) => patch({ smtp_user: e.target.value })}
                  placeholder="alerts@yourdomain.com"
                />
              </Field>
              <Field label="SMTP Password / App Password" htmlFor="sys-smtp-pass">
                <Input
                  id="sys-smtp-pass"
                  type="password"
                  autoComplete="new-password"
                  value={form.smtp_pass}
                  onChange={(e) => patch({ smtp_pass: e.target.value })}
                  placeholder={data.smtp_pass_set ? '•••••••• (saved — leave blank to keep)' : 'Not set'}
                />
              </Field>
              <Field label="From Address" htmlFor="sys-smtp-from">
                <Input
                  id="sys-smtp-from"
                  type="text"
                  value={form.smtp_from}
                  onChange={(e) => patch({ smtp_from: e.target.value })}
                  placeholder="Aries Alerts <alerts@yourdomain.com>"
                />
              </Field>
              <Field label="Alert Notification Email" htmlFor="sys-alert-email">
                <Input
                  id="sys-alert-email"
                  type="email"
                  value={form.alert_email}
                  onChange={(e) => patch({ alert_email: e.target.value })}
                  placeholder="ops@yourdomain.com"
                />
              </Field>
              <Field label="Encryption">
                <div className="flex h-[35px] items-center gap-2.5">
                  <Switch
                    id="sys-tls"
                    checked={form.smtp_tls}
                    onCheckedChange={(v) => patch({ smtp_tls: v })}
                  />
                  <label htmlFor="sys-tls" className="cursor-pointer select-none text-[12.5px] font-medium text-ink2">
                    Use STARTTLS (port 587)
                  </label>
                </div>
              </Field>
              <Field label="Maintenance Mode">
                <div className="flex h-[35px] items-center gap-2.5">
                  <Switch
                    id="sys-maint"
                    checked={form.maintenance_mode}
                    onCheckedChange={(v) => patch({ maintenance_mode: v })}
                  />
                  <label htmlFor="sys-maint" className="cursor-pointer select-none text-[12.5px] font-medium text-ink2">
                    Maintenance mode flag (shown to admins)
                  </label>
                </div>
              </Field>
              <Field label="Expiry Notification Window (days)" htmlFor="sys-expiry-days">
                <Input
                  id="sys-expiry-days"
                  type="number"
                  min={1}
                  max={60}
                  value={form.notify_expiry_days}
                  onChange={(e) => patch({ notify_expiry_days: e.target.value })}
                />
              </Field>
              <Field label="System Timezone" htmlFor="sys-timezone">
                <Input
                  id="sys-timezone"
                  value={form.system_timezone}
                  onChange={(e) => patch({ system_timezone: e.target.value })}
                />
              </Field>
            </FormGrid>
          </form>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="teal" size="sm" onClick={() => void save()} disabled={saving}>
              <Save className="size-3.5" /> {saving ? 'Saving…' : 'Save Settings'}
            </Button>
            <Button variant="outline" size="sm" onClick={() => void testEmail()} disabled={testing}>
              <Send className="size-3.5" /> {testing ? 'Sending…' : 'Send Test Email'}
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/reports">
                <Clock className="size-3.5" /> Expiry Alerts
              </Link>
            </Button>
          </div>
          <div className="mt-2 text-[11.5px] leading-relaxed text-muted">
            Test email is sent to the Alert Notification Email (or your account email). Without an SMTP host, delivery
            fails with a clear message and is logged below.
          </div>
        </div>

        <div className="min-w-0 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
          <div className="mb-2.5 flex items-center gap-2 text-sm font-extrabold text-ink">
            <Server className="size-4 text-teal-d" /> Notification Rules &amp; Status
          </div>
          <div
            className={`mb-3 flex items-start gap-2 rounded-xl border px-3.5 py-3 text-[12.8px] font-semibold leading-relaxed ${
              smtpConfigured ? BANNER_OK : BANNER_WARN
            }`}
          >
            <span className="mt-[3px] inline-block size-2 shrink-0 rounded-full bg-current" />
            <span>
              {smtpConfigured ? (
                <>
                  SMTP host configured: <b>{data.smtp_host}</b>:<b>{data.smtp_port}</b>
                </>
              ) : (
                <>
                  SMTP is not configured yet — email alerts (test / expiry) will be logged as FAILED until a host &amp;
                  From address are saved.
                </>
              )}
            </span>
          </div>

          <div className="mb-3 flex flex-wrap gap-2.5">
            <StatMini label="Expiry Alert Window" value={`${form.notify_expiry_days || '3'} days`} />
            <StatMini label="Data Feed" value={data.data_feed || 'Active'} />
            <StatMini
              label="Timezone"
              value={<span className="text-[13px]">{data.system_timezone || 'Asia/Kolkata'}</span>}
            />
          </div>

          <div className="text-[11.5px] leading-[1.7] text-muted">
            • Clients with subscription ending within the alert window are flagged in{' '}
            <b className="text-ink2">Reports &amp; Logs → Expiry Alerts</b> and on the Admin dashboard.
            <br />• <b className="text-ink2">Send Expiry Alerts Now</b> emails those clients (requires SMTP).
            <br />• Company name, logo, favicon &amp; theme are managed on{' '}
            <Link to="/admin/branding" className="font-bold text-teal-d hover:underline">
              Branding &amp; Themes
            </Link>
            .
            <br />• Client login/action history is in <b className="text-ink2">Reports &amp; Logs → User Logs</b>.
          </div>
        </div>
      </div>

      <div className="mb-4 overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-3">
          <b className="text-[12.5px] font-extrabold text-ink">Pending Password Reset Codes (Manual Delivery)</b>
          <span className="text-[11.5px] text-muted">{resets.length} active request{resets.length === 1 ? '' : 's'}</span>
        </div>
        {resets.length ? (
          <div className="overflow-auto">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>USERNAME</TH>
                  <TH>ROLE</TH>
                  <TH>RESET CODE</TH>
                  <TH>CREATED</TH>
                  <TH>EXPIRES</TH>
                  <TH>ATTEMPTS</TH>
                </TR>
              </THead>
              <TBody>
                {resets.map((r) => (
                  <TR key={r.id}>
                    <TD className="font-bold text-ink">@{r.username}</TD>
                    <TD><Badge variant="gray">{r.role}</Badge></TD>
                    <TD>
                      <span className="rounded-md border border-teal/25 bg-teal/10 px-2.5 py-1 font-mono text-[14px] font-extrabold tracking-[.18em] text-teal-d">
                        {r.code}
                      </span>
                    </TD>
                    <TD className="whitespace-nowrap text-[11.5px]">{shortDT(r.created_at)}</TD>
                    <TD className="whitespace-nowrap text-[11.5px]">{shortDT(r.expires_at)}</TD>
                    <TD>{r.attempts}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        ) : (
          <EmptyState
            icon={<Inbox />}
            title="No pending password-reset codes"
            sub="When SMTP is unavailable, active one-time reset codes for clients appear here for the administrator to share securely."
          />
        )}
      </div>

      <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-3">
          <b className="text-[12.5px] font-extrabold text-ink">Outbound Email Log</b>
          <span className="text-[11.5px] text-muted">{logs.length} recent attempts</span>
        </div>
        {logs.length ? (
          <div className="overflow-auto">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>#</TH>
                  <TH>TIME</TH>
                  <TH>TO</TH>
                  <TH>SUBJECT</TH>
                  <TH>KIND</TH>
                  <TH>STATUS</TH>
                  <TH>ERROR / DETAIL</TH>
                </TR>
              </THead>
              <TBody>
                {logs.map((l, i) => (
                  <TR key={`${l.id ?? i}-${i}`}>
                    <TD className="text-muted">{l.id}</TD>
                    <TD className="whitespace-nowrap text-[11.5px]">{shortDT(l.created_at)}</TD>
                    <TD className="text-[11.5px]">{l.to_addr || '—'}</TD>
                    <TD className="text-[11.5px]">{l.subject || ''}</TD>
                    <TD>
                      <Badge variant="gray">{l.kind || 'mail'}</Badge>
                    </TD>
                    <TD>
                      <Badge variant={l.status === 'SENT' ? 'green' : 'red'}>{l.status}</Badge>
                    </TD>
                    <TD className="text-[11.5px] text-muted">{l.error || 'Delivered'}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        ) : (
          <EmptyState
            icon={<Inbox />}
            title="No email attempts yet"
            sub="Test emails and expiry notification attempts are recorded here with status and error details."
          />
        )}
      </div>
    </>
  )
}
