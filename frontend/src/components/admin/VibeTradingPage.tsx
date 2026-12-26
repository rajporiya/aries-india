import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Eye,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  Settings,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react'
import { api } from '@/lib/api'
import { confirmDialog, toast } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { shortDT } from '@/lib/utils'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { Field } from '@/components/ui/field'
import { FormGrid } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

interface VtProvider {
  name: string
  key?: string
  label: string
  api_key_env?: string
  base_url_env?: string
  default_model?: string
  default_base_url?: string
  api_key_required?: boolean
  auth_type?: string
  login_command?: string
  suggestions?: string[]
}

interface VtCli {
  available?: boolean
  version?: string
  path?: string
  [k: string]: any
}

interface VtStatus {
  Status?: boolean
  cli?: VtCli
  configured?: boolean
  provider?: string
  provider_label?: string
  model?: string
  base_url?: string
  reasoning?: string
  timeout?: number
  max_iter?: number
  key_set?: boolean
  key_masked?: string
  env_file?: string
  home?: string
  repo_url?: string
  providers?: VtProvider[]
  sample_prompts?: Array<{ label: string; prompt: string }>
  reasoning_choices?: string[]
  message?: string
  [k: string]: any
}

interface VtTool {
  tool?: string
  status?: string
  arguments?: string
  preview?: string
  elapsed_ms?: number
  [k: string]: any
}

interface VtJob {
  id: number
  username?: string
  prompt?: string
  status?: string
  provider?: string
  model?: string
  error?: string
  answer?: string
  run_id?: string
  session_id?: string
  run_dir?: string
  exit_code?: number | null
  duration_ms?: number | null
  input_tokens?: number | null
  output_tokens?: number | null
  created_at?: string
  completed_at?: string
  tools_count?: number
  tools?: VtTool[]
  usage?: Record<string, any>
  [k: string]: any
}

type Tone = 'green' | 'blue' | 'amber' | 'red'

interface VtForm {
  provider: string
  model: string
  api_key: string
  base_url: string
  reasoning: string
  timeout: string
  max_iter: string
}

const REPO_URL = 'https://github.com/HKUDS/Vibe-Trading'
const BANNER_BASE =
  'mb-4 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl border px-3.5 py-3 text-[12.8px] font-semibold leading-relaxed'
const BANNER_OK =
  'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200'
const BANNER_WARN =
  'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200'
const BANNER_ERR =
  'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-400/25 dark:bg-rose-400/10 dark:text-rose-200'
const INLINE_CODE =
  'rounded-md border border-line2 bg-soft px-1.5 py-px font-mono text-[11.5px] text-ink2'
const CHIP_GRAY =
  'inline-flex items-center gap-1 rounded-full border border-line bg-soft px-2.5 py-[3px] text-[10.8px] font-bold text-ink2'

function fmtDur(ms: number | null | undefined): string {
  if (ms == null) return '—'
  return ms >= 60000 ? `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s` : `${(ms / 1000).toFixed(1)}s`
}

function jobTone(status?: string): Tone {
  if (status === 'COMPLETED') return 'green'
  if (status === 'RUNNING' || status === 'WAITING') return 'blue'
  if (status === 'CANCELLED') return 'amber'
  return 'red'
}

function prettyLabel(key: string): string {
  const map: Record<string, string> = {
    '': 'Provider default',
    none: 'None',
    minimal: 'Minimal',
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    xhigh: 'Extra High',
    max: 'Max',
  }
  return map[key] || key
}

/* ---------- minimal safe Markdown renderer ---------- */

function renderInline(text: string, keyBase = 'in'): ReactNode[] {
  const out: ReactNode[] = []
  let buf = ''
  let i = 0
  let seq = 0
  const flush = () => {
    if (buf) {
      out.push(buf)
      buf = ''
    }
  }
  const nextKey = () => `${keyBase}-${seq++}`
  const push = (node: ReactNode) => {
    flush()
    out.push(node)
  }
  while (i < text.length) {
    const ch = text[i]
    if (ch === '`') {
      const end = text.indexOf('`', i + 1)
      if (end > i + 1) {
        push(
          <code key={nextKey()} className={INLINE_CODE}>
            {text.slice(i + 1, end)}
          </code>,
        )
        i = end + 1
        continue
      }
    }
    if (ch === '*' && text[i + 1] === '*') {
      const end = text.indexOf('**', i + 2)
      if (end > i + 2) {
        push(
          <strong key={nextKey()} className="font-bold text-ink">
            {renderInline(text.slice(i + 2, end), nextKey())}
          </strong>,
        )
        i = end + 2
        continue
      }
    }
    if (ch === '[') {
      const close = text.indexOf(']', i + 1)
      if (close > i + 1 && text[close + 1] === '(') {
        const urlEnd = text.indexOf(')', close + 2)
        if (urlEnd > close + 2) {
          const url = text.slice(close + 2, urlEnd)
          if (/^https?:\/\//i.test(url)) {
            push(
              <a
                key={nextKey()}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-cyan underline underline-offset-2 hover:text-teal-d"
              >
                {renderInline(text.slice(i + 1, close), nextKey())}
              </a>,
            )
            i = urlEnd + 1
            continue
          }
        }
      }
    }
    buf += ch
    i++
  }
  flush()
  return out
}

function isTableSep(ln: string): boolean {
  return /^\s*\|?[\s:\-|]+\|[\s:\-|]*$/.test(ln) && ln.includes('-')
}

function splitTableRow(r: string): string[] {
  return r
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())
}

function Markdown({ text }: { text: string }) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const out: ReactNode[] = []
  let listType: 'ul' | 'ol' | null = null
  let listItems: ReactNode[] = []
  let seq = 0
  const nextKey = (p: string) => `${p}-${seq++}`
  const closeList = () => {
    if (!listType) return
    const Tag = listType === 'ol' ? 'ol' : 'ul'
    const items = listItems
    listType = null
    listItems = []
    out.push(
      <Tag
        key={nextKey(Tag)}
        className={`mb-2.5 mt-1.5 space-y-1 pl-5 ${Tag === 'ol' ? 'list-decimal' : 'list-disc'}`}
      >
        {items}
      </Tag>,
    )
  }
  const isTableStart = (idx: number) => idx + 1 < lines.length && lines[idx].includes('|') && isTableSep(lines[idx + 1])
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (/^```/.test(line.trim())) {
      closeList()
      const buf: string[] = []
      i++
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        buf.push(lines[i])
        i++
      }
      i++
      out.push(
        <pre
          key={nextKey('pre')}
          className="thin-scrollbar my-2.5 overflow-auto rounded-[10px] bg-navy px-3.5 py-3 font-mono text-[12px] leading-[1.55] text-slate-100"
        >
          <code>{buf.join('\n')}</code>
        </pre>,
      )
      continue
    }
    if (isTableStart(i)) {
      closeList()
      const head = splitTableRow(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitTableRow(lines[i]))
        i++
      }
      out.push(
        <div key={nextKey('tbl')} className="my-2.5 mb-3 overflow-x-auto rounded-[10px] border border-line">
          <Table className="min-w-0">
            <THead>
              <TR className="hover:bg-transparent">
                {head.map((c, ci) => (
                  <TH key={ci}>{renderInline(c, `th-${ci}`)}</TH>
                ))}
              </TR>
            </THead>
            <TBody>
              {rows.map((r, ri) => (
                <TR key={ri}>
                  {r.map((c, ci) => (
                    <TD key={ci}>{renderInline(c, `td-${ri}-${ci}`)}</TD>
                  ))}
                </TR>
              ))}
            </TBody>
          </Table>
        </div>,
      )
      continue
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/)
    if (h) {
      closeList()
      const lvl = Math.min(h[1].length + 2, 5)
      const cls =
        lvl === 3
          ? 'mb-2 mt-3.5 text-[16.5px] font-extrabold leading-[1.35] text-ink'
          : lvl === 4
            ? 'mb-2 mt-3.5 text-[14.5px] font-extrabold leading-[1.35] text-ink'
            : 'mb-2 mt-3.5 text-[13px] font-extrabold uppercase leading-[1.35] tracking-[.5px] text-ink2'
      const key = nextKey('h')
      const content = renderInline(h[2], nextKey('hi'))
      out.push(
        lvl === 3 ? (
          <h3 key={key} className={cls}>
            {content}
          </h3>
        ) : lvl === 4 ? (
          <h4 key={key} className={cls}>
            {content}
          </h4>
        ) : (
          <h5 key={key} className={cls}>
            {content}
          </h5>
        ),
      )
      i++
      continue
    }
    if (/^\s*([-*•])\s+/.test(line)) {
      if (listType !== 'ul') closeList()
      listType = 'ul'
      listItems.push(<li key={nextKey('li')}>{renderInline(line.replace(/^\s*[-*•]\s+/, ''), nextKey('lii'))}</li>)
      i++
      continue
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      if (listType !== 'ol') closeList()
      listType = 'ol'
      listItems.push(<li key={nextKey('li')}>{renderInline(line.replace(/^\s*\d+[.)]\s+/, ''), nextKey('lii'))}</li>)
      i++
      continue
    }
    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
      closeList()
      out.push(<hr key={nextKey('hr')} className="my-3.5 border-0 border-t border-line" />)
      i++
      continue
    }
    if (!line.trim()) {
      closeList()
      i++
      continue
    }
    closeList()
    const para: string[] = [line]
    i++
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4})\s|^\s*([-*•]|\d+[.)])\s+|^```/.test(lines[i]) &&
      !isTableStart(i)
    ) {
      para.push(lines[i])
      i++
    }
    out.push(
      <p key={nextKey('p')} className="mb-2.5 last:mb-0">
        {para.map((ln, idx) => (
          <Fragment key={idx}>
            {idx > 0 ? <br /> : null}
            {renderInline(ln, `pi-${idx}`)}
          </Fragment>
        ))}
      </p>,
    )
  }
  closeList()
  return <>{out}</>
}

/* ---------- Page ---------- */

export function VibeTradingPage() {
  const [status, setStatus] = useState<VtStatus | null>(null)
  const [jobs, setJobs] = useState<VtJob[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const [prompt, setPrompt] = useState('')
  const [running, setRunning] = useState(false)
  const [testing, setTesting] = useState(false)
  const [savingCfg, setSavingCfg] = useState(false)

  const [cfg, setCfg] = useState<VtForm>({
    provider: 'openrouter',
    model: '',
    api_key: '',
    base_url: '',
    reasoning: '',
    timeout: '300',
    max_iter: '25',
  })
  const [cfgTouched, setCfgTouched] = useState(false)

  const [modalJobId, setModalJobId] = useState<number | null>(null)
  const [modalJob, setModalJob] = useState<VtJob | null>(null)
  const [resultLoading, setResultLoading] = useState(false)

  const mountedRef = useRef(true)
  const statusRef = useRef<VtStatus | null>(null)
  const jobsRef = useRef<VtJob[]>([])
  const modalIdRef = useRef<number | null>(null)
  const pollBusyRef = useRef(false)
  const cfgTouchedRef = useRef(false)

  const applyJobs = (list: VtJob[]) => {
    jobsRef.current = list
    setJobs(list)
  }

  const fillCfgFromStatus = (st: VtStatus) => {
    const provs = st.providers || []
    const provider =
      st.provider ||
      (provs.some((p) => p.name === 'openrouter') ? 'openrouter' : provs.some((p) => p.name === 'openai') ? 'openai' : provs[0]?.name || '')
    const entry = provs.find((p) => p.name === provider)
    setCfg({
      provider,
      model: st.model || entry?.default_model || '',
      api_key: '',
      base_url: st.base_url || entry?.default_base_url || '',
      reasoning: st.reasoning || '',
      timeout: String(st.timeout || 300),
      max_iter: String(st.max_iter || 25),
    })
  }

  const load = async (spinner = false): Promise<void> => {
    if (spinner) setRefreshing(true)
    else if (!statusRef.current) setLoading(true)
    const [st, jb] = await Promise.all([
      api<VtStatus>('/vibe-trading/status'),
      api<{ Status?: boolean; Data?: VtJob[] }>('/vibe-trading/jobs'),
    ])
    if (!mountedRef.current) {
      setRefreshing(false)
      return
    }
    if (st && st.Status) {
      statusRef.current = st
      setStatus(st)
      if (jb && jb.Status) applyJobs(Array.isArray(jb.Data) ? jb.Data : [])
      if (!cfgTouchedRef.current) fillCfgFromStatus(st)
    }
    setLoading(false)
    setRefreshing(false)
  }

  const pollJobs = async () => {
    if (pollBusyRef.current || !mountedRef.current) return
    if (!statusRef.current || !useAuthStore.getState().token) return
    pollBusyRef.current = true
    try {
      const jb = await api<{ Status?: boolean; Data?: VtJob[] }>('/vibe-trading/jobs')
      if (!mountedRef.current || !jb || !jb.Status) return
      const list = Array.isArray(jb.Data) ? jb.Data : []
      applyJobs(list)
      const mid = modalIdRef.current
      if (mid != null) {
        if (!list.some((j) => j.id === mid)) {
          modalIdRef.current = null
          setModalJobId(null)
          setModalJob(null)
          setResultLoading(false)
          return
        }
        const r = await api<{ Status?: boolean; job?: VtJob }>('/vibe-trading/results/' + mid)
        if (!mountedRef.current || modalIdRef.current !== mid) return
        if (r && r.Status && r.job) {
          setModalJob(r.job)
          setResultLoading(false)
        }
      }
    } finally {
      pollBusyRef.current = false
    }
  }

  useEffect(() => {
    mountedRef.current = true
    void load()
    const timer = window.setInterval(() => {
      void pollJobs()
    }, 3500)
    return () => {
      mountedRef.current = false
      window.clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const refresh = async () => {
    await load(true)
    if (mountedRef.current) toast('Vibe Trading refreshed', 'success')
  }

  const providers = status?.providers || []
  const selectedProvider = providers.find((p) => p.name === cfg.provider)
  const apiKeyRequired = selectedProvider ? selectedProvider.api_key_required !== false : true
  const savedForSameProvider = !!status && status.provider === cfg.provider && !!status.key_set
  const isCustom = cfg.provider === 'custom'
  const isLocalAuth = ['copilot', 'claude-cli', 'openai-codex'].includes(cfg.provider)
  const baseUrlNeeded = isCustom || cfg.provider === 'ollama' || isLocalAuth

  const onProviderChange = (name: string) => {
    cfgTouchedRef.current = true
    setCfgTouched(true)
    const p = providers.find((x) => x.name === name)
    setCfg((prev) => ({
      ...prev,
      provider: name,
      model: p?.default_model || '',
      api_key: '',
      base_url: p?.default_base_url || '',
      reasoning: '',
    }))
  }

  const cfgPayload = () => ({
    provider: cfg.provider,
    model: cfg.model.trim(),
    api_key: cfg.api_key.trim(),
    base_url: cfg.base_url.trim(),
    reasoning: cfg.reasoning || '',
    timeout: Number(cfg.timeout || 300),
    max_iter: Number(cfg.max_iter || 25),
  })

  const validateLocal = (): string | null => {
    if (!cfg.provider) return 'Please select an AI provider'
    if (isCustom && !cfg.base_url.trim()) return 'Base URL is required for a custom OpenAI-compatible endpoint'
    if (!cfg.model.trim()) return 'Please enter a model name'
    if (apiKeyRequired && !cfg.api_key.trim() && !savedForSameProvider) return `API key is required for ${selectedProvider?.label || cfg.provider}`
    return null
  }

  const saveConfig = async () => {
    if (savingCfg) return
    const err = validateLocal()
    if (err) {
      toast(err, 'warn')
      return
    }
    setSavingCfg(true)
    const d = await api<VtStatus>('/vibe-trading/config', 'PUT', cfgPayload())
    setSavingCfg(false)
    if (d && d.Status) {
      toast(d.message || 'Vibe Trading AI settings saved', 'success')
      statusRef.current = d
      setStatus(d)
      if (d.provider === cfg.provider) {
        setCfg((prev) => ({ ...prev, model: d.model || prev.model, base_url: d.base_url || prev.base_url, api_key: '' }))
      }
    } else {
      toast((d && d.message) || 'Failed to save settings', 'error')
    }
  }

  const testAi = async () => {
    if (testing) return
    const err = validateLocal()
    if (err) {
      toast(err, 'warn')
      return
    }
    setTesting(true)
    const d = await api<VtStatus & { answer?: string; duration_ms?: number }>('/vibe-trading/test', 'POST', cfgPayload())
    setTesting(false)
    if (d && d.Status) {
      toast(d.message || 'AI connection works', 'success')
      if (d.cli) {
        statusRef.current = d
        setStatus(d)
      }
      if (d.provider === cfg.provider) setCfg((prev) => ({ ...prev, api_key: '' }))
    } else {
      toast((d && d.message) || 'AI test failed', 'error')
    }
  }

  const runPrompt = async () => {
    if (running) return
    if (!prompt.trim()) {
      toast('Please type a requirement / prompt for Vibe-Trading', 'warn')
      return
    }
    const err = validateLocal()
    if (err) {
      toast(err, 'warn')
      return
    }
    setRunning(true)
    const d = await api<{ Status?: boolean; message?: string; id?: number }>('/vibe-trading/run', 'POST', {
      ...cfgPayload(),
      prompt: prompt.trim(),
    })
    setRunning(false)
    if (d && d.Status) {
      toast(d.message || 'Vibe Trading started', 'success')
      setCfg((prev) => ({ ...prev, api_key: '' }))
      await load()
      if (d.id != null) void openResult(Number(d.id))
    } else {
      toast((d && d.message) || 'Failed to start Vibe Trading', 'error')
    }
  }

  const openResult = async (id: number) => {
    modalIdRef.current = id
    setModalJobId(id)
    setModalJob(jobsRef.current.find((j) => j.id === id) || null)
    setResultLoading(true)
    const r = await api<{ Status?: boolean; job?: VtJob }>('/vibe-trading/results/' + id)
    if (!mountedRef.current || modalIdRef.current !== id) return
    if (r && r.Status && r.job) setModalJob(r.job)
    setResultLoading(false)
  }

  const closeResult = () => {
    modalIdRef.current = null
    setModalJobId(null)
    setModalJob(null)
    setResultLoading(false)
  }

  const deleteJob = (id: number) => {
    confirmDialog(
      'Delete Vibe Trading job?',
      'This removes the saved Vibe-Trading report permanently.',
      async () => {
        const d = await api<{ Status?: boolean; message?: string }>('/vibe-trading/jobs/' + id, 'DELETE')
        if (d && d.Status) {
          toast(d.message || 'Job deleted', 'success')
          if (modalIdRef.current === id) closeResult()
          await load()
        } else {
          toast((d && d.message) || 'Failed to delete job', 'error')
        }
      },
      'Delete Job',
    )
  }

  const header = (
    <PageHeader
      title="Vibe Trading Git Repo"
      crumb="Vibe Trading Git Repo"
      sub="HKUDS Vibe-Trading (github.com/HKUDS/Vibe-Trading) — pick any AI provider & model, enter your requirement and run backtests / market research"
      actions={
        <>
          <Button variant="outline" size="sm" asChild>
            <a href={status?.repo_url || REPO_URL} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="size-3.5" /> Git Repo
            </a>
          </Button>
          <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={refreshing}>
            <RefreshCw className={refreshing ? 'size-3.5 animate-spin' : 'size-3.5'} /> Refresh
          </Button>
        </>
      }
    />
  )

  if (loading && !status) {
    return (
      <>
        {header}
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          Loading Vibe Trading…
        </div>
      </>
    )
  }

  if (!status) {
    return (
      <>
        {header}
        <div className="flex flex-col items-center gap-3 rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          <div className="text-[13px] font-bold text-ink2">Unable to load Vibe Trading status.</div>
          <div className="max-w-[430px] text-[11.5px] leading-relaxed text-muted">
            Vibe Trading is available to admins and superadmins. Check that the server is reachable and try again.
          </div>
          <Button variant="teal" size="sm" onClick={() => void load()}>
            <RefreshCw className="size-3.5" /> Retry
          </Button>
        </div>
      </>
    )
  }

  const cli = status.cli || {}
  const runningCount = jobs.filter((j) => j.status === 'RUNNING').length

  const banner = !cli.available ? (
    <div className={`${BANNER_BASE} ${BANNER_ERR}`}>
      <AlertTriangle className="size-4 shrink-0" />
      <span>
        <b>Vibe-Trading CLI not found.</b> Install it into{' '}
        <code className="rounded-md bg-black/5 px-1.5 py-px font-mono text-[11.5px] dark:bg-white/10">
          backend/tools/vibe-trading-venv
        </code>{' '}
        (<code className="rounded-md bg-black/5 px-1.5 py-px font-mono text-[11.5px] dark:bg-white/10">pip install vibe-trading-ai</code>) or
        set <code className="rounded-md bg-black/5 px-1.5 py-px font-mono text-[11.5px] dark:bg-white/10">VIBE_TRADING_CMD</code>.
      </span>
    </div>
  ) : !status.configured ? (
    <div className={`${BANNER_BASE} ${BANNER_WARN}`}>
      <Settings className="size-4 shrink-0" />
      <span>
        <b>Vibe-Trading CLI ready{cli.version ? ' v' + cli.version : ''}</b> — choose any AI provider, model and enter the
        required API key below, then click <b>Save AI Settings</b> or start directly.
      </span>
    </div>
  ) : (
    <div className={`${BANNER_BASE} ${BANNER_OK}`}>
      <CheckCircle2 className="size-4 shrink-0" />
      <span>
        <b>Vibe-Trading ready</b> · CLI v{cli.version || '0.1.21'} · Provider: <b>{status.provider_label || status.provider}</b> ·
        Model: <b>{status.model || 'default'}</b> — every run is saved below with its report and tool trail.
      </span>
    </div>
  )

  const job = modalJob

  const resultChips = job ? (
    <div className="mb-2.5 flex flex-wrap items-center gap-2">
      <Badge variant={jobTone(job.status)}>
        {job.status === 'RUNNING' && <Loader2 className="size-3 animate-spin" />}
        {job.status || '—'}
      </Badge>
      <span className={CHIP_GRAY}>
        {job.provider || 'provider'} · {job.model || 'default'}
      </span>
      {job.duration_ms != null && (
        <span className={CHIP_GRAY}>
          <Clock className="size-3" /> {fmtDur(job.duration_ms)}
        </span>
      )}
      {!!(job.input_tokens || job.output_tokens) && (
        <span className={CHIP_GRAY}>
          {Number(job.input_tokens || 0).toLocaleString('en-IN')} in / {Number(job.output_tokens || 0).toLocaleString('en-IN')} out tokens
        </span>
      )}
      {job.tools_count ? <span className={CHIP_GRAY}>{job.tools_count} tool call{job.tools_count === 1 ? '' : 's'}</span> : null}
      {job.run_id ? <span className={CHIP_GRAY}>Run {job.run_id}</span> : null}
    </div>
  ) : null

  const resultPrompt = job ? (
    <div className="mb-3 rounded-[10px] border border-line2 bg-soft px-3 py-2.5">
      <span className="text-[11.5px] font-bold uppercase tracking-[.5px] text-muted">Requirement / Prompt</span>
      <div className="mt-[3px] whitespace-pre-wrap break-words text-[12.8px] text-ink2">{job.prompt || '—'}</div>
    </div>
  ) : null

  let resultBody: ReactNode
  if (resultLoading) {
    resultBody = (
      <div className="flex flex-col items-center gap-2 px-4 py-9 text-center">
        <Loader2 className="size-6 animate-spin text-teal" />
        <div className="text-[13.5px] font-bold text-ink2">Loading Vibe Trading report…</div>
      </div>
    )
  } else if (!job) {
    resultBody = (
      <EmptyState icon={<AlertTriangle />} title="Report not available" sub="The job could not be loaded or may have been deleted." />
    )
  } else if (job.status === 'RUNNING') {
    resultBody = (
      <>
        {resultChips}
        {resultPrompt}
        <div className="flex flex-col items-center gap-2 px-4 py-9 text-center">
          <Loader2 className="size-7 animate-spin text-blue" />
          <div className="mt-1 text-[13.5px] font-bold text-ink2">Vibe-Trading is working on your request…</div>
          <div className="max-w-[460px] text-[11.5px] leading-relaxed text-muted">
            The agent is gathering market data, running tools and writing the report. This can take 1–20 minutes — this
            dialog updates automatically.
          </div>
        </div>
      </>
    )
  } else if ((job.status === 'FAILED' || job.status === 'CANCELLED') && !job.answer) {
    resultBody = (
      <>
        {resultChips}
        {resultPrompt}
        <div className={`${BANNER_BASE} mt-3 ${BANNER_ERR}`}>
          <AlertTriangle className="size-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <b>{job.status === 'CANCELLED' ? 'Run cancelled' : 'Vibe Trading failed'}{job.exit_code != null && job.exit_code >= 0 ? ` (exit code ${job.exit_code})` : ''}</b>
            <div className="mt-1.5 whitespace-pre-wrap break-words font-medium">{job.error || 'Unknown error'}</div>
          </div>
        </div>
        <div className="mt-2.5 text-[11.5px] text-muted">
          Check the provider, model, API key / base URL and login requirement above, then run again.
        </div>
      </>
    )
  } else {
    resultBody = (
      <>
        {resultChips}
        {resultPrompt}
        {job.error && (
          <div className={`${BANNER_BASE} mt-2.5 ${BANNER_WARN}`}>
            <AlertTriangle className="size-4 shrink-0" />
            <span className="break-words">{job.error}</span>
          </div>
        )}
        <div className="mt-2.5 rounded-xl border border-line bg-card px-4 py-3.5 text-[13px] leading-[1.7] text-ink2 [overflow-wrap:anywhere]">
          {job.answer ? <Markdown text={job.answer} /> : <p className="text-muted">No answer text was returned.</p>}
        </div>
        {job.tools && job.tools.length > 0 && (
          <div className="mt-3.5 rounded-xl border border-line2 bg-soft px-3.5 py-3">
            <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-[.6px] text-muted">
              Tool calls ({job.tools.length})
            </div>
            <div className="space-y-1.5">
              {job.tools.map((t, i) => (
                <div key={i} className="flex flex-wrap items-start gap-2 text-[12px] leading-[1.55] text-ink2">
                  <Badge variant={t.status === 'ok' ? 'green' : t.status === 'running' ? 'blue' : 'red'}>{t.status || 'tool'}</Badge>
                  <span className="font-bold">{t.tool || 'tool'}</span>
                  {t.elapsed_ms != null && <span className="text-[11px] text-muted">{fmtDur(t.elapsed_ms)}</span>}
                  {t.preview && <span className="block w-full break-words font-mono text-[11px] text-muted">{String(t.preview).slice(0, 300)}</span>}
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="mt-3 text-[11.5px] text-muted">
          Generated by HKUDS Vibe-Trading (AI) — for information / research only, not investment advice.
        </div>
      </>
    )
  }

  const resultFooter = job ? (
    <>
      <Button variant="outline" size="sm" onClick={closeResult}>
        Close
      </Button>
      {job.status !== 'RUNNING' && (
        <Button variant="dangerSoft" size="sm" onClick={() => deleteJob(job.id)}>
          <Trash2 className="size-3.5" /> Delete
        </Button>
      )}
    </>
  ) : (
    <Button variant="outline" size="sm" onClick={closeResult}>
      Close
    </Button>
  )

  return (
    <>
      {header}
      {banner}

      <div className="mb-4 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
        <div className="mb-2.5 flex flex-wrap items-center gap-2.5 text-sm font-extrabold text-ink">
          <Bot className="size-4 text-teal-d" />
          Choose AI Provider &amp; Start Vibe-Trading
          <span className="text-[11.5px] font-medium text-muted">
            Dynamic provider / model — any supported AI, enter the required key or endpoint and run
          </span>
        </div>

        <FormGrid>
          <Field label="AI Provider" htmlFor="vt-provider" hint="Any provider supported by Vibe-Trading.">
            <NativeSelect id="vt-provider" value={cfg.provider} onChange={(e) => onProviderChange(e.target.value)}>
              {providers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.label}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field
            label="Model"
            htmlFor="vt-model"
            hint={
              selectedProvider?.suggestions && selectedProvider.suggestions.length
                ? 'Pick a suggestion or type any model ID.'
                : 'Enter the model ID exactly as your provider expects.'
            }
          >
            <Input
              id="vt-model"
              list="vt-model-list"
              value={cfg.model}
              onChange={(e) => {
                cfgTouchedRef.current = true
                setCfgTouched(true)
                setCfg((p) => ({ ...p, model: e.target.value }))
              }}
              placeholder={selectedProvider?.default_model || 'Model name / ID'}
            />
            <datalist id="vt-model-list">
              {(selectedProvider?.suggestions || []).map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>

          <Field
            label={
              <>
                API Key
                {savedForSameProvider ? (
                  <span className="font-medium text-muted"> (saved: {status.key_masked} — leave blank to keep)</span>
                ) : apiKeyRequired ? (
                  <span className="font-medium text-muted"> (required)</span>
                ) : (
                  <span className="font-medium text-muted"> (optional)</span>
                )}
              </>
            }
            htmlFor="vt-key"
            hint={
              selectedProvider?.auth_type === 'oauth' || selectedProvider?.auth_type === 'gh_cli' || selectedProvider?.auth_type === 'claude_cli'
                ? `May need local login: ${selectedProvider.login_command || 'provider login'}`
                : 'Stored only on your server in backend/vibe-trading.env.'
            }
          >
            <Input
              id="vt-key"
              type="password"
              autoComplete="off"
              value={cfg.api_key}
              onChange={(e) => {
                cfgTouchedRef.current = true
                setCfgTouched(true)
                setCfg((p) => ({ ...p, api_key: e.target.value }))
              }}
              placeholder={savedForSameProvider ? '•••••••• (leave blank to keep existing key)' : apiKeyRequired ? 'Paste provider API key' : 'Optional for this provider'}
            />
          </Field>

          <Field
            label={
              <>
                Base URL
                {baseUrlNeeded ? <span className="font-medium text-muted"> ({isCustom ? 'required' : 'optional override'})</span> : (
                  <span className="font-medium text-muted"> (optional)</span>
                )}
              </>
            }
            htmlFor="vt-base"
            hint="Leave blank for the provider's default endpoint, or point to a proxy / local server."
          >
            <Input
              id="vt-base"
              value={cfg.base_url}
              onChange={(e) => {
                cfgTouchedRef.current = true
                setCfgTouched(true)
                setCfg((p) => ({ ...p, base_url: e.target.value }))
              }}
              placeholder={isCustom ? 'e.g. http://localhost:11434/v1' : selectedProvider?.default_base_url || 'Provider default endpoint'}
            />
          </Field>

          <Field label="Reasoning Effort" htmlFor="vt-reasoning">
            <NativeSelect
              id="vt-reasoning"
              value={cfg.reasoning}
              onChange={(e) => {
                cfgTouchedRef.current = true
                setCfgTouched(true)
                setCfg((p) => ({ ...p, reasoning: e.target.value }))
              }}
            >
              {(status.reasoning_choices || ['', 'low', 'medium', 'high', 'max']).map((r) => (
                <option key={r} value={r}>
                  {prettyLabel(r)}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field label="Run Timeout (seconds)" htmlFor="vt-timeout" hint="Hard limit for one Vibe-Trading run.">
            <Input
              id="vt-timeout"
              type="number"
              min={30}
              max={3600}
              value={cfg.timeout}
              onChange={(e) => {
                cfgTouchedRef.current = true
                setCfg((p) => ({ ...p, timeout: e.target.value }))
              }}
            />
          </Field>

          <Field label="Max Agent Iterations" htmlFor="vt-iter" hint="Higher allows deeper research; uses more tokens.">
            <Input
              id="vt-iter"
              type="number"
              min={1}
              max={100}
              value={cfg.max_iter}
              onChange={(e) => {
                cfgTouchedRef.current = true
                setCfg((p) => ({ ...p, max_iter: e.target.value }))
              }}
            />
          </Field>
        </FormGrid>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void saveConfig()} disabled={savingCfg}>
            {savingCfg ? <Loader2 className="size-3.5 animate-spin" /> : <Settings className="size-3.5" />}
            {savingCfg ? 'Saving…' : 'Save AI Settings'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void testAi()} disabled={testing}>
            {testing ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />}
            {testing ? 'Testing AI…' : 'Test AI'}
          </Button>
          <span className={`${CHIP_GRAY}`}>
            Status:{' '}
            {status.configured ? (
              <span className="text-emerald-700 dark:text-emerald-300">
                Ready · {status.provider_label || status.provider} · {status.model}
              </span>
            ) : (
              <span className="text-amber-700 dark:text-amber-300">Not configured</span>
            )}
          </span>
          {cfgTouched && <span className="text-[11px] text-muted">Unsaved changes — running also saves them.</span>}
        </div>

        <div className="mt-4 border-t border-line pt-3">
          <Field
            label="Your Requirement / Prompt"
            htmlFor="vt-prompt"
            hint="Ask for a backtest, market research, comparison, risk review — anything Vibe-Trading can research."
          >
            <Textarea
              id="vt-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Backtest a BTC-USDT 20/50 moving-average crossover for 2024, compare with buy-and-hold and report max drawdown."
              className="min-h-[82px]"
            />
          </Field>
          <div className="mt-2 flex flex-wrap gap-[5px]">
            {(status.sample_prompts || []).map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => setPrompt(s.prompt)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-line bg-soft px-2.5 py-[3px] text-[10.8px] font-bold text-ink2 transition-colors hover:border-teal/40 hover:bg-teal/5 hover:text-teal-d"
              >
                <Zap className="size-3" /> {s.label}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="teal" onClick={() => void runPrompt()} disabled={running}>
              {running ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
              {running ? 'Starting…' : 'Start Vibe-Trading'}
            </Button>
            <span className="text-[11.5px] text-muted">
              Runs the real HKUDS Vibe-Trading CLI in the background · provider: <b>{cfg.provider || '—'}</b> · model:{' '}
              <b>{cfg.model || '—'}</b>
            </span>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            <b className="text-[12.5px] font-extrabold text-ink">Vibe Trading Jobs</b>{' '}
            <span className="text-[11.5px] text-muted">
              · {jobs.length} job{jobs.length === 1 ? '' : 's'}
              {runningCount ? ` · ${runningCount} running` : ''}
            </span>
          </div>
          <span className="text-[11.5px] text-muted">Auto-refresh every 3.5s while on this page · click a job to open its report</span>
        </div>

        {jobs.length === 0 ? (
          <EmptyState
            icon={<Bot />}
            title="No Vibe Trading runs yet"
            sub="Choose your AI provider & model above, type a requirement and click “Start Vibe-Trading”."
            className="py-10"
          />
        ) : (
          <div className="overflow-auto">
            <Table className="min-w-[980px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>#</TH>
                  <TH>PROMPT</TH>
                  <TH>STATUS</TH>
                  <TH>PROVIDER / MODEL</TH>
                  <TH>TOOLS</TH>
                  <TH>STARTED</TH>
                  <TH className="text-right">DURATION</TH>
                  <TH>ACTION</TH>
                </TR>
              </THead>
              <TBody>
                {jobs.map((j) => {
                  const p = j.prompt || ''
                  return (
                    <TR key={j.id} className="cursor-pointer hover:bg-teal/5" onClick={() => void openResult(j.id)} title="Click to open the report">
                      <TD>#{j.id}</TD>
                      <TD className="max-w-[380px] text-[12px] text-ink2">
                        {p.slice(0, 130)}
                        {p.length > 130 ? '…' : ''}
                      </TD>
                      <TD>
                        <Badge variant={jobTone(j.status)}>
                          {j.status === 'RUNNING' && <Loader2 className="size-3 animate-spin" />}
                          {j.status}
                        </Badge>
                      </TD>
                      <TD>
                        {j.model || '—'}
                        <div className="text-[11.5px] text-muted">{j.provider || ''}</div>
                      </TD>
                      <TD>{j.tools_count || 0}</TD>
                      <TD className="whitespace-nowrap">{shortDT(j.created_at)}</TD>
                      <TD className="text-right">{fmtDur(j.duration_ms)}</TD>
                      <TD className="whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="teal"
                            size="xs"
                            onClick={(e) => {
                              e.stopPropagation()
                              void openResult(j.id)
                            }}
                          >
                            <Eye className="size-3" /> View Report
                          </Button>
                          {j.status !== 'RUNNING' && (
                            <Button
                              variant="dangerSoft"
                              size="xs"
                              onClick={(e) => {
                                e.stopPropagation()
                                deleteJob(j.id)
                              }}
                            >
                              <Trash2 className="size-3" /> Delete
                            </Button>
                          )}
                        </div>
                      </TD>
                    </TR>
                  )
                })}
              </TBody>
            </Table>
          </div>
        )}
      </div>

      <Modal
        open={modalJobId != null}
        onClose={closeResult}
        size="xl"
        title={
          <span className="flex items-center gap-2">
            <Bot className="size-4 text-teal-d" />
            Vibe Trading #{job?.id ?? modalJobId ?? ''}
          </span>
        }
        footer={resultFooter}
      >
        {resultBody}
      </Modal>
    </>
  )
}
