import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  Clock,
  Eye,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Info,
  Loader2,
  Play,
  RefreshCw,
  Settings,
  Trash2,
  Zap,
} from 'lucide-react'
import { api } from '@/lib/api'
import { confirmDialog, toast } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { shortDT } from '@/lib/utils'
import { exportPng, exportReportFile } from '@/lib/export'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { Field } from '@/components/ui/field'
import { FormGrid, TagChip } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

/* ==========================================================================
   Types & constants
   ========================================================================== */

interface AiProvider {
  key: string
  label: string
  key_env?: string
  suggestions?: string[]
  default_model?: string
  key_saved?: boolean
  key_hint?: string
}

interface AiSkill {
  key: string
  label: string
  hint: string
}

interface AiCli {
  available?: boolean
  version?: string
  [k: string]: any
}

interface AiStatus {
  Status?: boolean
  cli?: AiCli
  configured?: boolean
  provider?: string
  provider_label?: string
  model?: string
  base_url?: string
  reasoning?: string
  time_limit?: string
  key_set?: boolean
  key_masked?: string
  env_file?: string
  repo_url?: string
  providers?: AiProvider[]
  skills?: AiSkill[]
  message?: string
  [k: string]: any
}

interface AiSource {
  n?: number | string
  tool?: string
  label?: string
  source?: string
  asOf?: string
  [k: string]: any
}

interface AiJob {
  id: number
  username?: string
  symbol?: string
  skill?: string
  skill_label?: string
  question?: string
  status?: string
  model?: string
  provider?: string
  error?: string
  exit_code?: number | null
  duration_ms?: number | null
  input_tokens?: number | null
  output_tokens?: number | null
  created_at?: string
  completed_at?: string
  sources_count?: number
  sources?: AiSource[]
  answer?: string
  events_count?: number
  agents?: string[]
  [k: string]: any
}

type Tone = 'green' | 'blue' | 'amber' | 'red'

interface CfgForm {
  provider: string
  model: string
  api_key: string
  base_url: string
  reasoning: string
  time_limit: string
}

interface SigForm {
  tsymbol: string
  ttype: string
  segment: string
  strategy_tag: string
  entry_price: string
  sl: string
  target: string
  status: string
}

const AI_QUICK_SYMBOLS: Array<[string, string]> = [
  ['^NSEI', 'NIFTY 50'],
  ['^NSEBANK', 'BANK NIFTY'],
  ['^BSESN', 'SENSEX'],
  ['RELIANCE.NS', 'RELIANCE'],
  ['TCS.NS', 'TCS'],
  ['HDFCBANK.NS', 'HDFCBANK'],
  ['INFY.NS', 'INFY'],
  ['AAPL', 'AAPL'],
  ['MSFT', 'MSFT'],
  ['NVDA', 'NVDA'],
]

const AI_TIME_LIMITS = ['2m', '5m', '10m', '20m', '30m']
const AI_REASONING: Array<[string, string]> = [
  ['', 'Provider default'],
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
]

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

/* ==========================================================================
   Helpers
   ========================================================================== */

function fmtDur(ms: number | null | undefined): string {
  if (ms == null) return '—'
  return ms >= 60000 ? `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s` : `${(ms / 1000).toFixed(1)}s`
}

function jobTone(status?: string): Tone {
  if (status === 'COMPLETED') return 'green'
  if (status === 'RUNNING') return 'blue'
  if (status === 'CAPPED') return 'amber'
  return 'red'
}

function detectDirection(answer?: string): 'BUY' | 'SELL' {
  const m = String(answer || '').match(/\b(SELL|BUY|HOLD)\b/i)
  if (!m) return 'BUY'
  return m[1].toUpperCase() === 'SELL' ? 'SELL' : 'BUY'
}

function cleanSymbol(sym?: string): string {
  const s = String(sym || '').trim()
  const map: Record<string, string> = {
    '^NSEI': 'NIFTY',
    '^NSEBANK': 'BANKNIFTY',
    '^BSESN': 'SENSEX',
    '^INDIAVIX': 'INDIAVIX',
  }
  if (map[s.toUpperCase()]) return map[s.toUpperCase()]
  return s.replace(/\.(NS|BO)$/i, '').toUpperCase() || 'NIFTY'
}

function buildPreview(st: AiStatus, skill: string, symbol: string, question: string): string {
  const q = question.trim()
  if (skill === 'custom') return q || '(type your question below)'
  const skills = st.skills || []
  const sk = skills.find((s) => s.key === skill) || skills[0] || { hint: '{question}' }
  const sym = symbol.trim() || 'the market'
  let p = String(sk.hint || '').replace('<symbol>', sym)
  if (q) p += ' ' + q
  return p
}

/* ==========================================================================
   Safe Markdown -> React renderer
   ========================================================================== */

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

    // Inline code `...`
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

    // Bold **...**
    if (ch === '*' && text[i + 1] === '*') {
      const end = text.indexOf('**', i + 2)
      if (end > i + 2) {
        const inner = text.slice(i + 2, end)
        push(
          <strong key={nextKey()} className="font-extrabold text-ink">
            {renderInline(inner, nextKey())}
          </strong>,
        )
        i = end + 2
        continue
      }
    }

    // Italic *...*
    if (ch === '*' && text[i + 1] !== '*' && i + 1 < text.length && !/\s/.test(text[i + 1])) {
      let end = text.indexOf('*', i + 1)
      while (end !== -1 && text[end + 1] === '*') end = text.indexOf('*', end + 2)
      if (end > i + 1 && !/\s/.test(text[end - 1])) {
        push(<em key={nextKey()} className="italic">{renderInline(text.slice(i + 1, end), nextKey())}</em>)
        i = end + 1
        continue
      }
    }

    // Italic _..._
    if (ch === '_' && (i === 0 || /[\s(]/.test(text[i - 1] || '')) && text[i + 1] && !/\s/.test(text[i + 1])) {
      let end = text.indexOf('_', i + 1)
      while (end !== -1 && text[end + 1] === '_') end = text.indexOf('_', end + 2)
      if (end > i + 1 && !/\s/.test(text[end - 1])) {
        push(<em key={nextKey()} className="italic">{renderInline(text.slice(i + 1, end), nextKey())}</em>)
        i = end + 1
        continue
      }
    }

    // Markdown link [label](https://...)
    if (ch === '[') {
      const close = text.indexOf('](', i + 1)
      if (close > i + 1) {
        const urlEnd = text.indexOf(')', close + 2)
        if (urlEnd > close + 2) {
          const url = text.slice(close + 2, urlEnd)
          if (/^https?:\/\/[^\s)]+$/.test(url)) {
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
    const tag = listType
    const items = listItems
    listType = null
    listItems = []
    if (tag === 'ol') {
      out.push(
        <ol key={nextKey('ol')} className="mb-2.5 mt-1.5 list-decimal space-y-1 pl-5">
          {items}
        </ol>,
      )
    } else {
      out.push(
        <ul key={nextKey('ul')} className="mb-2.5 mt-1.5 list-disc space-y-1 pl-5">
          {items}
        </ul>,
      )
    }
  }

  const isTableStart = (idx: number) => idx + 1 < lines.length && lines[idx].includes('|') && isTableSep(lines[idx + 1])

  let i = 0
  while (i < lines.length) {
    const line = lines[i]

    // Fenced code block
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

    // Markdown table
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

    // Heading # .. ####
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
      if (lvl === 3) {
        out.push(
          <h3 key={key} className={cls}>
            {content}
          </h3>,
        )
      } else if (lvl === 4) {
        out.push(
          <h4 key={key} className={cls}>
            {content}
          </h4>,
        )
      } else {
        out.push(
          <h5 key={key} className={cls}>
            {content}
          </h5>,
        )
      }
      i++
      continue
    }

    // Unordered list
    if (/^\s*([-*•])\s+/.test(line)) {
      if (listType !== 'ul') closeList()
      listType = 'ul'
      listItems.push(
        <li key={nextKey('li')}>{renderInline(line.replace(/^\s*[-*•]\s+/, ''), nextKey('lii'))}</li>,
      )
      i++
      continue
    }

    // Ordered list
    if (/^\s*\d+[.)]\s+/.test(line)) {
      if (listType !== 'ol') closeList()
      listType = 'ol'
      listItems.push(
        <li key={nextKey('li')}>{renderInline(line.replace(/^\s*\d+[.)]\s+/, ''), nextKey('lii'))}</li>,
      )
      i++
      continue
    }

    // Horizontal rule
    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
      closeList()
      out.push(<hr key={nextKey('hr')} className="my-3.5 border-0 border-t border-line" />)
      i++
      continue
    }

    // Blank line
    if (!line.trim()) {
      closeList()
      i++
      continue
    }

    // Paragraph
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

/* ==========================================================================
   Page
   ========================================================================== */

export interface AiResearchPageProps {
  pageTitle?: string
  pageCrumb?: string
  pageSub?: string
  repoLink?: boolean
}

const REPO_URL = 'https://github.com/tauricresearch/tradingagents'

export function AiResearchPage({
  pageTitle = 'AI Research',
  pageCrumb = 'AI Research',
  pageSub = 'TradingAgents multi-agent research — Equity, Macro, Quant & Risk agents with sourced answers',
  repoLink = false,
}: AiResearchPageProps = {}) {
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [jobs, setJobs] = useState<AiJob[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const [symbol, setSymbol] = useState('^NSEI')
  const [skill, setSkill] = useState('full-analysis')
  const [question, setQuestion] = useState('')
  const [timeLimit, setTimeLimit] = useState('')
  const [running, setRunning] = useState(false)

  // Per-run AI selection: any provider / model / key / endpoint for each run.
  const [runProvider, setRunProvider] = useState('')
  const [runModel, setRunModel] = useState('')
  const [runApiKey, setRunApiKey] = useState('')
  const [runBaseUrl, setRunBaseUrl] = useState('')
  const [runReasoning, setRunReasoning] = useState('')

  const [modalJobId, setModalJobId] = useState<number | null>(null)
  const [modalJob, setModalJob] = useState<AiJob | null>(null)
  const [resultLoading, setResultLoading] = useState(false)

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [savingSettings, setSavingSettings] = useState(false)
  const [cfg, setCfg] = useState<CfgForm>({
    provider: '',
    model: '',
    api_key: '',
    base_url: '',
    reasoning: '',
    time_limit: '5m',
  })

  const [signalOpen, setSignalOpen] = useState(false)
  const [signalSaving, setSignalSaving] = useState(false)
  const [sig, setSig] = useState<SigForm>({
    tsymbol: '',
    ttype: 'BUY',
    segment: 'NFO',
    strategy_tag: 'AI Research',
    entry_price: '0',
    sl: '0',
    target: '0',
    status: 'Not Executed',
  })

  const mountedRef = useRef(true)
  const statusRef = useRef<AiStatus | null>(null)
  const jobsRef = useRef<AiJob[]>([])
  const modalIdRef = useRef<number | null>(null)
  const pollBusyRef = useRef(false)
  const runInitRef = useRef(false)

  const applyJobs = (list: AiJob[]) => {
    jobsRef.current = list
    setJobs(list)
  }

  const load = async (spinner = false): Promise<void> => {
    if (spinner) setRefreshing(true)
    else if (!statusRef.current) setLoading(true)
    const [st, jb] = await Promise.all([
      api<AiStatus>('/ai-research/status'),
      api<{ Status?: boolean; Data?: AiJob[] }>('/ai-research/jobs'),
    ])
    if (!mountedRef.current) {
      setRefreshing(false)
      return
    }
    if (st && st.Status) {
      statusRef.current = st
      setStatus(st)
      setTimeLimit((prev) => prev || st.time_limit || '5m')
      if (jb && jb.Status) applyJobs(Array.isArray(jb.Data) ? jb.Data : [])
      if (!runInitRef.current) {
        const provs = st.providers || []
        const initProvider =
          st.provider || (provs.some((p) => p.key === 'openai') ? 'openai' : provs[0]?.key || '')
        setRunProvider(initProvider)
        setRunModel(st.model || '')
        setRunBaseUrl(st.base_url || '')
        setRunReasoning(st.reasoning || '')
        runInitRef.current = true
      }
    }
    setLoading(false)
    setRefreshing(false)
  }

  const pollJobs = async () => {
    if (pollBusyRef.current || !mountedRef.current) return
    if (!statusRef.current || !useAuthStore.getState().token) return
    pollBusyRef.current = true
    try {
      const jb = await api<{ Status?: boolean; Data?: AiJob[] }>('/ai-research/jobs')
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
          setSignalOpen(false)
          return
        }
        const r = await api<{ Status?: boolean; job?: AiJob }>('/ai-research/results/' + mid)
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
    }, 4000)
    return () => {
      mountedRef.current = false
      window.clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const refresh = async () => {
    await load(true)
    if (mountedRef.current) toast('AI Research refreshed', 'success')
  }

  const openSettings = () => {
    const st = statusRef.current
    const providers = (st && st.providers) || []
    if (!st || !providers.length) {
      toast('AI status not loaded yet', 'warn')
      return
    }
    const provider = providers.some((p) => p.key === st.provider)
      ? String(st.provider)
      : providers.some((p) => p.key === 'openai')
        ? 'openai'
        : providers[0].key
    const reasoning = ['', 'low', 'medium', 'high'].includes(st.reasoning || '') ? st.reasoning || '' : ''
    const limit = AI_TIME_LIMITS.includes(st.time_limit || '') ? String(st.time_limit) : '5m'
    setCfg({
      provider,
      model: st.model || '',
      api_key: '',
      base_url: st.base_url || '',
      reasoning,
      time_limit: limit,
    })
    setSettingsOpen(true)
  }

  const saveSettings = async () => {
    if (savingSettings) return
    setSavingSettings(true)
    const payload = {
      provider: cfg.provider,
      model: cfg.model.trim(),
      api_key: cfg.api_key.trim(),
      base_url: cfg.base_url.trim(),
      reasoning: cfg.reasoning || '',
      time_limit: cfg.time_limit || '5m',
    }
    const d = await api<AiStatus>('/ai-research/config', 'PUT', payload)
    setSavingSettings(false)
    if (d && d.Status) {
      toast(d.message || 'AI settings saved', 'success')
      setSettingsOpen(false)
      statusRef.current = d
      setStatus(d)
      setTimeLimit(d.time_limit || '5m')
      setRunProvider(d.provider || cfg.provider)
      setRunModel(d.model || '')
      setRunBaseUrl(d.base_url || '')
      setRunReasoning(d.reasoning || '')
      setRunApiKey('')
    } else {
      toast((d && d.message) || 'Failed to save settings', 'error')
    }
  }

  const closeResult = () => {
    modalIdRef.current = null
    setModalJobId(null)
    setModalJob(null)
    setResultLoading(false)
    setSignalOpen(false)
  }

  const openResult = async (id: number) => {
    modalIdRef.current = id
    setModalJobId(id)
    setModalJob(jobsRef.current.find((j) => j.id === id) || null)
    setResultLoading(true)
    const r = await api<{ Status?: boolean; job?: AiJob }>('/ai-research/results/' + id)
    if (!mountedRef.current || modalIdRef.current !== id) return
    if (r && r.Status && r.job) setModalJob(r.job)
    setResultLoading(false)
  }

  const deleteJob = (id: number) => {
    confirmDialog(
      'Delete research job?',
      'This removes the saved AI report permanently.',
      async () => {
        const d = await api<{ Status?: boolean; message?: string }>('/ai-research/jobs/' + id, 'DELETE')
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

  const openSignal = () => {
    const job = modalJob
    if (!job) return
    setSig({
      tsymbol: cleanSymbol(job.symbol),
      ttype: detectDirection(job.answer),
      segment: 'NFO',
      strategy_tag: 'AI Research',
      entry_price: '0',
      sl: '0',
      target: '0',
      status: 'Not Executed',
    })
    setSignalOpen(true)
  }

  const submitSignal = async () => {
    const job = modalJob
    if (!job || signalSaving) return
    if (!sig.tsymbol.trim()) {
      toast('Symbol is required', 'error')
      return
    }
    setSignalSaving(true)
    const body = {
      ...sig,
      job_id: Number(job.id),
      entry_price: Number(sig.entry_price || 0),
      sl: Number(sig.sl || 0),
      target: Number(sig.target || 0),
    }
    const d = await api<{ Status?: boolean; message?: string }>('/ai-research/to-signal', 'POST', body)
    setSignalSaving(false)
    if (d && d.Status) {
      toast(d.message || 'Signal added', 'success')
      modalIdRef.current = null
      setModalJobId(null)
      setModalJob(null)
      setResultLoading(false)
      setSignalOpen(false)
      await load()
    } else {
      toast((d && d.message) || 'Failed to add signal', 'error')
    }
  }

  const runResearch = async () => {
    const st = statusRef.current
    if (!st || running) return
    if (!st.cli || !st.cli.available) {
      toast('TradingAgents CLI is not available on the server', 'error')
      return
    }
    const provider = runProvider || st.provider || 'openai'
    const pInfo = (st.providers || []).find((p) => p.key === provider)
    const model = runModel.trim()
    const apiKey = runApiKey.trim()
    const baseUrl = runBaseUrl.trim()
    if (provider === 'openai-compatible') {
      if (!baseUrl) {
        toast('Enter the Base URL of your OpenAI-compatible server (e.g. http://localhost:11434/v1)', 'warn')
        return
      }
      if (!model) {
        toast('Enter the model name as your server reports it', 'warn')
        return
      }
    } else if (!apiKey && !(pInfo?.key_saved || (st.provider === provider && st.key_set))) {
      toast(`Enter an API key for ${pInfo?.label || provider} (or save it in Settings)`, 'warn')
      return
    }
    const sym = symbol.trim()
    const sk = skill || 'full-analysis'
    const q = question.trim()
    const limit = timeLimit || '5m'
    if (sk === 'custom' && !q) {
      toast('Please type your research question', 'error')
      return
    }
    if (sk !== 'custom' && !sym) {
      toast('Please enter a symbol (e.g. ^NSEI, RELIANCE.NS, AAPL)', 'error')
      return
    }
    setRunning(true)
    const d = await api<{ Status?: boolean; message?: string; id?: number }>('/ai-research/run', 'POST', {
      symbol: sym,
      skill: sk,
      question: q,
      time_limit: limit,
      provider,
      model,
      api_key: apiKey,
      base_url: provider === 'openai-compatible' ? baseUrl : '',
      reasoning: runReasoning,
    })
    setRunning(false)
    if (d && d.Status) {
      toast(d.message || 'TradingAgents research started', 'success')
      if (apiKey) setRunApiKey('')
      await load()
      if (d.id != null) void openResult(Number(d.id))
    } else {
      const msg = (d && d.message) || 'Failed to start research'
      toast(msg, 'error')
      if (/not configured|Settings/i.test(msg)) openSettings()
    }
  }

  const exportFile = (fmt: 'pdf' | 'xlsx') => {
    const job = modalJob
    if (!job) {
      toast('Open an AI research report first', 'warn')
      return
    }
    void exportReportFile({ type: 'ai', format: fmt, job_id: Number(job.id) }, `AI_Research_${job.symbol || job.id}.${fmt}`)
  }

  const exportPngReport = () => {
    const job = modalJob
    if (!job) {
      toast('Open an AI research report first', 'warn')
      return
    }
    const lines: string[] = [
      '## Question',
      String(job.question || ''),
      '',
      `Symbol: ${job.symbol || ''} · Skill: ${job.skill_label || job.skill || ''} · Provider: ${job.provider || ''} ${job.model || ''} · Status: ${job.status}`,
      '',
      '## Research Report',
    ]
    String(job.answer || '(no answer)')
      .split('\n')
      .forEach((ln) => lines.push(ln.replace(/\r/g, '')))
    if (job.sources && job.sources.length) {
      lines.push('', '## Sources')
      job.sources.forEach((s, i) => lines.push(`[${s.n || i + 1}] ${s.label || s.source || s.tool || ''}`))
    }
    exportPng(
      `AI Research — ${job.symbol || ''}`,
      `${job.skill_label || job.skill || ''} · ${job.provider || ''} ${job.model || ''} · ${shortDT(job.completed_at || job.created_at)}`,
      lines,
      `AI_Research_${job.symbol || job.id}.png`,
    )
  }

  const header = (
    <PageHeader
      title={pageTitle}
      crumb={pageCrumb}
      sub={pageSub}
      actions={
        <>
          {repoLink && (
            <Button variant="outline" size="sm" asChild>
              <a href={status?.repo_url || REPO_URL} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-3.5" /> GitHub Repo
              </a>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={openSettings}>
            <Settings className="size-3.5" /> Settings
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
          Loading AI Research…
        </div>
      </>
    )
  }

  if (!status) {
    return (
      <>
        {header}
        <div className="flex flex-col items-center gap-3 rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          <div className="text-[13px] font-bold text-ink2">Unable to load AI Research status.</div>
          <div className="max-w-[420px] text-[11.5px] leading-relaxed text-muted">
            AI Research is available to admins and superadmins. Check that the server is reachable and try again.
          </div>
          <Button variant="teal" size="sm" onClick={() => void load()}>
            <RefreshCw className="size-3.5" /> Retry
          </Button>
        </div>
      </>
    )
  }

  const st = status
  const cli = st.cli || {}
  const providers = st.providers || []
  const skills = st.skills || []
  const runningCount = jobs.filter((j) => j.status === 'RUNNING').length

  const promptPreview = buildPreview(st, skill, symbol, question)
  const previewText = 'Will ask: “' + (promptPreview.length > 160 ? promptPreview.slice(0, 157) + '…' : promptPreview) + '”'
  const isCustomSkill = skill === 'custom'
  const questionLabel = isCustomSkill
    ? 'Research question (required for Custom question)'
    : 'Extra instructions / Custom question (optional for skills, required for Custom question)'
  const questionPlaceholder = isCustomSkill
    ? 'e.g. Compare NIFTY 50 and BANK NIFTY momentum over the last month and list the key risks'
    : 'e.g. focus on the weekly timeframe and option data…'

  const cfgProvider = providers.find((p) => p.key === cfg.provider) || {
    key: cfg.provider,
    label: cfg.provider,
    suggestions: [] as string[],
    key_env: '',
    key_saved: false,
    key_hint: '',
  }
  const cfgIsCompat = cfg.provider === 'openai-compatible'
  const cfgSavedForKey = !!cfgProvider.key_saved || (st.provider === cfg.provider && !!st.key_set)
  const cfgKeyLabel = (
    <>
      API Key
      {cfgSavedForKey ? (
        <span className="font-medium text-muted">
          {' '}
          (saved: {cfgProvider.key_hint || st.key_masked} — leave blank to keep)
        </span>
      ) : cfgIsCompat ? (
        <span className="font-medium text-muted"> (optional)</span>
      ) : null}
    </>
  )

  // Per-run AI selection derived values
  const runProviderKey = runProvider || st.provider || (providers.some((p) => p.key === 'openai') ? 'openai' : providers[0]?.key || '')
  const runProviderInfo = providers.find((p) => p.key === runProviderKey) || {
    key: runProviderKey,
    label: runProviderKey || 'AI Provider',
    suggestions: [] as string[],
    default_model: '',
    key_saved: false,
    key_hint: '',
    key_env: '',
  }
  const runIsCompat = runProviderKey === 'openai-compatible'
  const runHasSavedKey = !!runProviderInfo.key_saved || (st.provider === runProviderKey && st.key_set)
  const runModelOptions = runProviderInfo.suggestions || []
  const changeRunProvider = (next: string) => {
    setRunProvider(next)
    setRunApiKey('')
    const info = providers.find((p) => p.key === next)
    setRunModel(info?.default_model || '')
    if (next !== 'openai-compatible') setRunBaseUrl('')
  }
  const runKeyLabel = (
    <>
      API Key
      {runHasSavedKey ? (
        <span className="font-medium text-muted">
          {' '}
          (saved: {runProviderInfo.key_hint || st.key_masked} — leave blank to use saved)
        </span>
      ) : runIsCompat ? (
        <span className="font-medium text-muted"> (optional)</span>
      ) : (
        <span className="font-medium text-muted"> (required for this run)</span>
      )}
    </>
  )
  const cfgKeyHint = (
    <>
      Stored only on your server in <code className={INLINE_CODE}>.env</code> and never sent back to the browser.
      {cfgProvider.key_env ? (
        <>
          {' '}
          Sent to the CLI as <code className={INLINE_CODE}>{cfgProvider.key_env}</code>.
        </>
      ) : null}
    </>
  )

  const job = modalJob

  const banner = !cli.available ? (
    <div className={`${BANNER_BASE} ${BANNER_ERR}`}>
      <AlertTriangle className="size-4 shrink-0" />
      <span>
        <b>TradingAgents CLI not found.</b> Expected a local build at{' '}
        <code className="rounded-md bg-black/5 px-1.5 py-px font-mono text-[11.5px] dark:bg-white/10">
          tools/tradingagents/dist/cli/main.js
        </code>{' '}
        — set{' '}
        <code className="rounded-md bg-black/5 px-1.5 py-px font-mono text-[11.5px] dark:bg-white/10">
          TRADINGAGENTS_CMD
        </code>{' '}
        if it is installed elsewhere.
      </span>
    </div>
  ) : !st.configured ? (
    <div className={`${BANNER_BASE} ${BANNER_WARN}`}>
      <Settings className="size-4 shrink-0" />
      <span>
        <b>TradingAgents CLI ready{cli.version ? ' v' + cli.version : ''}</b> — no default AI provider saved yet. Pick
        any provider, model &amp; API key right in the run form below (per run), or save defaults in Settings.
      </span>
      <Button variant="teal" size="sm" className="ml-1.5" onClick={openSettings}>
        <Settings className="size-3.5" /> Save Default Provider
      </Button>
    </div>
  ) : (
    <div className={`${BANNER_BASE} ${BANNER_OK}`}>
      <CheckCircle2 className="size-4 shrink-0" />
      <span>
        <b>TradingAgents ready</b> · CLI v{cli.version || '1.0.3'} · Default: <b>{st.provider_label || st.provider}</b>{' '}
        · <b>{st.model || 'provider default'}</b> — you can override the provider, model &amp; key for every run below.
      </span>
    </div>
  )

  /* ---------- result modal pieces ---------- */

  const resultChips = job ? (
    <div className="mb-2.5 flex flex-wrap items-center gap-2">
      <Badge variant={jobTone(job.status)}>
        {job.status === 'RUNNING' && <Loader2 className="size-3 animate-spin" />}
        {job.status || '—'}
      </Badge>
      <TagChip>{job.skill_label || job.skill || 'Research'}</TagChip>
      <span className={CHIP_GRAY}>Symbol: {job.symbol || '—'}</span>
      <span className={CHIP_GRAY}>
        {job.provider || 'provider'} · {job.model || 'default'}
      </span>
      {job.duration_ms != null && (
        <span className={CHIP_GRAY}>
          <Clock className="size-3" /> {fmtDur(job.duration_ms)}
        </span>
      )}
      {(job.input_tokens || job.output_tokens) && (
        <span className={CHIP_GRAY}>
          {Number(job.input_tokens || 0).toLocaleString('en-IN')} in /{' '}
          {Number(job.output_tokens || 0).toLocaleString('en-IN')} out tokens
        </span>
      )}
    </div>
  ) : null

  const resultQuestion = job ? (
    <div className="mb-3 rounded-[10px] border border-line2 bg-soft px-3 py-2.5">
      <span className="text-[11.5px] font-bold uppercase tracking-[.5px] text-muted">Question asked</span>
      <div className="mt-[3px] break-words text-[12.8px] text-ink2">{job.question || '—'}</div>
    </div>
  ) : null

  let resultBody: ReactNode
  if (resultLoading) {
    resultBody = (
      <div className="flex flex-col items-center gap-2 px-4 py-9 text-center">
        <Loader2 className="size-6 animate-spin text-teal" />
        <div className="text-[13.5px] font-bold text-ink2">Loading research report…</div>
      </div>
    )
  } else if (!job) {
    resultBody = (
      <EmptyState
        icon={<AlertTriangle />}
        title="Research report not available"
        sub="The job could not be loaded or may have been deleted."
      />
    )
  } else if (job.status === 'RUNNING') {
    resultBody = (
      <>
        {resultChips}
        {resultQuestion}
        <div className="flex flex-col items-center gap-2 px-4 py-9 text-center">
          <Loader2 className="size-7 animate-spin text-blue" />
          <div className="mt-1 text-[13.5px] font-bold text-ink2">TradingAgents is researching…</div>
          <div className="max-w-[440px] text-[11.5px] leading-relaxed text-muted">
            Agents are gathering data and writing a sourced report. This can take 1–20 minutes — this dialog updates
            automatically.
          </div>
        </div>
      </>
    )
  } else if (job.status === 'FAILED' && !job.answer) {
    resultBody = (
      <>
        {resultChips}
        {resultQuestion}
        <div className={`${BANNER_BASE} mt-3 ${BANNER_ERR}`}>
          <AlertTriangle className="size-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <b>Research failed{job.exit_code != null ? ` (exit code ${job.exit_code})` : ''}</b>
            <div className="mt-1.5 whitespace-pre-wrap break-words font-medium">{job.error || 'Unknown error'}</div>
          </div>
        </div>
        <div className="mt-2.5 text-[11.5px] text-muted">
          Check your provider API key &amp; model in{' '}
          <button
            type="button"
            onClick={() => {
              closeResult()
              openSettings()
            }}
            className="cursor-pointer font-bold text-teal-d hover:underline"
          >
            AI Settings
          </button>
          , then run again.
        </div>
      </>
    )
  } else {
    resultBody = (
      <>
        {resultChips}
        {resultQuestion}
        {job.agents && job.agents.length > 0 && (
          <div className="mb-1 mt-2.5 text-[11.5px] text-muted">
            <b className="text-ink2">Agents involved:</b> {job.agents.join(' · ')}
            {job.events_count ? ` · ${job.events_count} events` : ''}
          </div>
        )}
        {job.status === 'CAPPED' && (
          <div className={`${BANNER_BASE} mt-2.5 ${BANNER_WARN}`}>
            <Clock className="size-4 shrink-0" />
            <span>
              The time / step limit was reached — this answer is written from what the agents gathered so far.
            </span>
          </div>
        )}
        {job.error && (
          <div className={`${BANNER_BASE} mt-2.5 ${BANNER_WARN}`}>
            <AlertTriangle className="size-4 shrink-0" />
            <span className="break-words">{job.error}</span>
          </div>
        )}
        <div className="mt-2.5 rounded-xl border border-line bg-card px-4 py-3.5 text-[13px] leading-[1.7] text-ink2 [overflow-wrap:anywhere]">
          {job.answer ? <Markdown text={job.answer} /> : <p className="text-muted">No answer text was returned.</p>}
        </div>
        {job.sources && job.sources.length > 0 && (
          <div className="mt-3.5 rounded-xl border border-line2 bg-soft px-3.5 py-3">
            <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-[.6px] text-muted">
              Sources ({job.sources.length})
            </div>
            <ol className="list-decimal space-y-1 pl-[22px]">
              {job.sources.map((s, i) => {
                const txt =
                  s.tool === 'run_agent'
                    ? `${s.source || 'Agent'} report`
                    : `${s.tool || 'source'}${s.label ? ' — ' + s.label : ''} (${[s.source, s.asOf ? 'as of ' + s.asOf : '']
                        .filter(Boolean)
                        .join(', ')})`
                const n = Number(s.n)
                return (
                  <li
                    key={i}
                    value={Number.isFinite(n) && n > 0 ? n : undefined}
                    className="text-[12px] leading-[1.55] text-ink2"
                  >
                    {txt}
                  </li>
                )
              })}
            </ol>
          </div>
        )}
        <div className="mt-3 text-[11.5px] text-muted">
          Research generated by TradingAgents (AI) — for information only, not investment advice. Figures are cited from
          the sources listed.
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
      {job.answer && (job.status === 'COMPLETED' || job.status === 'CAPPED') && (
        <>
          <Button variant="outline" size="sm" onClick={() => exportFile('pdf')}>
            <FileText className="size-3.5" /> PDF
          </Button>
          <Button variant="outline" size="sm" onClick={() => exportFile('xlsx')}>
            <FileSpreadsheet className="size-3.5" /> Excel
          </Button>
          <Button variant="outline" size="sm" onClick={exportPngReport}>
            <ImageIcon className="size-3.5" /> PNG
          </Button>
          <Button variant="teal" size="sm" onClick={openSignal}>
            <Zap className="size-3.5" /> Send as Signal
          </Button>
        </>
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
          New Research Run
          <span className="text-[11.5px] font-medium text-muted">
            Runs TradingAgents CLI in the background · research only, not investment advice
          </span>
        </div>

        <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-2">
          <Field
            label="AI Provider"
            htmlFor="ai-run-provider"
            hint="Choose any AI provider for this run — rows remember what each run used."
          >
            <NativeSelect
              id="ai-run-provider"
              value={runProviderKey}
              onChange={(e) => changeRunProvider(e.target.value)}
            >
              {providers.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field
            label="AI Model"
            htmlFor="ai-run-model"
            hint="Pick a suggested model or type any model id for the chosen provider; blank uses its default."
          >
            <Input
              id="ai-run-model"
              list="ai-run-model-list"
              value={runModel}
              onChange={(e) => setRunModel(e.target.value)}
              placeholder={
                runIsCompat
                  ? 'Model name as your server reports it, e.g. llama3.1:8b'
                  : `${runProviderInfo.default_model || 'Provider default'} (leave blank for default)`
              }
            />
            <datalist id="ai-run-model-list">
              {runModelOptions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>

          {runIsCompat && (
            <Field
              label="Base URL (OpenAI-compatible server)"
              htmlFor="ai-run-base"
              hint="Point this at Ollama, vLLM, LM Studio or any OpenAI-style server for this run."
              className="md:col-span-2"
            >
              <Input
                id="ai-run-base"
                value={runBaseUrl}
                onChange={(e) => setRunBaseUrl(e.target.value)}
                placeholder="e.g. http://localhost:11434/v1 (Ollama) or https://your-vllm/v1"
              />
            </Field>
          )}

          <Field
            label={runKeyLabel}
            htmlFor="ai-run-key"
            hint={
              <>
                Used for this run only unless saved in Settings. Keys are never sent back to the browser
                {runProviderInfo.key_env ? (
                  <>
                    {' '}
                    and reach the CLI as{' '}
                    <code className={INLINE_CODE}>{runProviderInfo.key_env}</code>.
                  </>
                ) : (
                  '.'
                )}
              </>
            }
          >
            <Input
              id="ai-run-key"
              type="password"
              autoComplete="off"
              value={runApiKey}
              onChange={(e) => setRunApiKey(e.target.value)}
              placeholder={
                runHasSavedKey
                  ? `•••••••• (saved ${runProviderInfo.key_hint || st.key_masked} — leave blank to use saved)`
                  : runIsCompat
                    ? 'Optional key for your server'
                    : 'Paste your provider API key'
              }
            />
          </Field>

          <Field label="Reasoning Effort" htmlFor="ai-run-reasoning" hint="How hard the chosen model should reason.">
            <NativeSelect
              id="ai-run-reasoning"
              value={runReasoning}
              onChange={(e) => setRunReasoning(e.target.value)}
            >
              {AI_REASONING.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field label="Symbol" htmlFor="ai-symbol">
            <Input
              id="ai-symbol"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              placeholder="e.g. ^NSEI, RELIANCE.NS, AAPL"
            />
            <div className="mt-1.5 flex flex-wrap gap-[5px]">
              {AI_QUICK_SYMBOLS.map(([sym, label]) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setSymbol(sym)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-line bg-soft px-2.5 py-[3px] text-[10.8px] font-bold text-ink2 transition-colors hover:border-teal/40 hover:bg-teal/5 hover:text-teal-d"
                >
                  {label} <span className="text-[10px] font-medium text-muted">{sym}</span>
                </button>
              ))}
            </div>
          </Field>

          <Field
            label="Research Skill"
            htmlFor="ai-skill"
            hint="Each skill briefs the Quant / Equity / Macro / Risk agents with a proven research method."
          >
            <NativeSelect id="ai-skill" value={skill} onChange={(e) => setSkill(e.target.value)}>
              {skills.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field
            label="Time Limit"
            htmlFor="ai-limit"
            hint="Research stops at the limit and writes the answer from what it gathered."
          >
            <NativeSelect id="ai-limit" value={timeLimit || '5m'} onChange={(e) => setTimeLimit(e.target.value)}>
              {AI_TIME_LIMITS.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>

        <Field label={questionLabel} htmlFor="ai-question" className="mt-3">
          <Textarea
            id="ai-question"
            rows={2}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={questionPlaceholder}
            className="min-h-[62px]"
          />
        </Field>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="teal" onClick={() => void runResearch()} disabled={running}>
            {running ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}{' '}
            {running ? 'Starting…' : 'Run TradingAgents Research'}
          </Button>
          <span className="text-[11.5px] text-muted">{previewText}</span>
        </div>
      </div>

      <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            <b className="text-[12.5px] font-extrabold text-ink">Research Jobs</b>{' '}
            <span className="text-[11.5px] text-muted">
              · {jobs.length} job{jobs.length === 1 ? '' : 's'}
              {runningCount ? ` · ${runningCount} running` : ''}
            </span>
          </div>
          <span className="text-[11.5px] text-muted">
            Auto-refresh every 4s while on this page · click a job to open its report
          </span>
        </div>

        {jobs.length === 0 ? (
          <EmptyState
            icon={<Bot />}
            title="No AI research runs yet"
            sub="Pick an AI provider & model, enter your requirement above and click “Run TradingAgents Research”."
            className="py-10"
          />
        ) : (
          <div className="overflow-auto">
            <Table className="min-w-[980px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>#</TH>
                  <TH>SYMBOL / SKILL</TH>
                  <TH>QUESTION</TH>
                  <TH>STATUS</TH>
                  <TH>MODEL / SOURCES</TH>
                  <TH>STARTED</TH>
                  <TH className="text-right">DURATION</TH>
                  <TH>ACTION</TH>
                </TR>
              </THead>
              <TBody>
                {jobs.map((j) => {
                  const q = j.question || ''
                  return (
                    <TR
                      key={j.id}
                      className="cursor-pointer hover:bg-teal/5"
                      onClick={() => void openResult(j.id)}
                      title="Click to open the research report"
                    >
                      <TD>#{j.id}</TD>
                      <TD>
                        <b className="text-ink">{j.symbol || '—'}</b>
                        <div className="text-[11.5px] text-muted">{j.skill_label || j.skill}</div>
                      </TD>
                      <TD className="max-w-[320px] text-[12px] text-ink2">
                        {q.slice(0, 105)}
                        {q.length > 105 ? '…' : ''}
                      </TD>
                      <TD>
                        <Badge variant={jobTone(j.status)}>
                          {j.status === 'RUNNING' && <Loader2 className="size-3 animate-spin" />}
                          {j.status}
                        </Badge>
                      </TD>
                      <TD>
                        {j.model || '—'}
                        <div className="text-[11.5px] text-muted">
                          {j.sources_count || 0} source{(j.sources_count || 0) === 1 ? '' : 's'}
                        </div>
                      </TD>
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

      {/* ---------- Result modal ---------- */}
      <Modal
        open={modalJobId != null && !signalOpen}
        onClose={closeResult}
        size="xl"
        title={
          <span className="flex items-center gap-2">
            <Bot className="size-4 text-teal-d" />
            {job
              ? `AI Research #${job.id}${job.symbol ? ` — ${job.symbol}` : ''}`
              : `AI Research #${modalJobId ?? ''}`}
          </span>
        }
        footer={resultFooter}
      >
        {resultBody}
      </Modal>

      {/* ---------- Send as signal modal ---------- */}
      <Modal
        open={signalOpen && !!job}
        onClose={() => setSignalOpen(false)}
        size="lg"
        title={
          <span className="flex items-center gap-2">
            <Zap className="size-4 text-teal-d" /> Send AI Research as Signal
          </span>
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setSignalOpen(false)}>
              <ArrowLeft className="size-3.5" /> Back
            </Button>
            <Button variant="teal" size="sm" onClick={() => void submitSignal()} disabled={signalSaving}>
              {signalSaving ? 'Saving…' : 'Add to Signals'}
            </Button>
          </>
        }
      >
        {job && (
          <>
            <div className={`${BANNER_BASE} ${BANNER_OK}`}>
              <Info className="size-4 shrink-0" />
              <span>
                From research #{job.id} · {job.symbol || ''} — review &amp; edit the levels before saving to your Admin
                Signals page.
              </span>
            </div>
            <FormGrid>
              <Field label="Symbol *" htmlFor="ai-sig-symbol">
                <Input
                  id="ai-sig-symbol"
                  value={sig.tsymbol}
                  onChange={(e) => setSig((p) => ({ ...p, tsymbol: e.target.value }))}
                />
              </Field>
              <Field label="Type" htmlFor="ai-sig-type">
                <NativeSelect
                  id="ai-sig-type"
                  value={sig.ttype}
                  onChange={(e) => setSig((p) => ({ ...p, ttype: e.target.value }))}
                >
                  {['BUY', 'SELL'].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Segment" htmlFor="ai-sig-segment">
                <NativeSelect
                  id="ai-sig-segment"
                  value={sig.segment}
                  onChange={(e) => setSig((p) => ({ ...p, segment: e.target.value }))}
                >
                  {['NFO', 'Cash', 'BFO', 'MCX'].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Strategy Tag" htmlFor="ai-sig-tag">
                <Input
                  id="ai-sig-tag"
                  value={sig.strategy_tag}
                  onChange={(e) => setSig((p) => ({ ...p, strategy_tag: e.target.value }))}
                />
              </Field>
              <Field label="Entry Price" htmlFor="ai-sig-entry">
                <Input
                  id="ai-sig-entry"
                  type="number"
                  value={sig.entry_price}
                  onChange={(e) => setSig((p) => ({ ...p, entry_price: e.target.value }))}
                />
              </Field>
              <Field label="Stop Loss" htmlFor="ai-sig-sl">
                <Input
                  id="ai-sig-sl"
                  type="number"
                  value={sig.sl}
                  onChange={(e) => setSig((p) => ({ ...p, sl: e.target.value }))}
                />
              </Field>
              <Field label="Target" htmlFor="ai-sig-target">
                <Input
                  id="ai-sig-target"
                  type="number"
                  value={sig.target}
                  onChange={(e) => setSig((p) => ({ ...p, target: e.target.value }))}
                />
              </Field>
              <Field label="Status" htmlFor="ai-sig-status">
                <NativeSelect
                  id="ai-sig-status"
                  value={sig.status}
                  onChange={(e) => setSig((p) => ({ ...p, status: e.target.value }))}
                >
                  {['Not Executed', 'Close'].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </FormGrid>
          </>
        )}
      </Modal>

      {/* ---------- Settings modal ---------- */}
      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        size="lg"
        title={
          <span className="flex items-center gap-2">
            <Settings className="size-4 text-teal-d" /> AI Research Settings — TradingAgents
          </span>
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setSettingsOpen(false)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" onClick={() => void saveSettings()} disabled={savingSettings}>
              {savingSettings ? 'Saving…' : 'Save Settings'}
            </Button>
          </>
        }
      >
        {cli.available ? (
          <div className={`${BANNER_BASE} ${BANNER_OK}`}>
            <CheckCircle2 className="size-4 shrink-0" />
            <span>Local TradingAgents CLI ready (v{cli.version || '1.0.3'})</span>
          </div>
        ) : (
          <div className={`${BANNER_BASE} ${BANNER_ERR}`}>
            <AlertTriangle className="size-4 shrink-0" />
            <span>TradingAgents CLI not found on this server</span>
          </div>
        )}

        <FormGrid>
          <Field label="AI Provider" htmlFor="ai-cfg-provider">
            <NativeSelect
              id="ai-cfg-provider"
              value={cfg.provider}
              onChange={(e) => setCfg((p) => ({ ...p, provider: e.target.value }))}
            >
              {providers.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field label="Model" htmlFor="ai-cfg-model">
            <Input
              id="ai-cfg-model"
              list="ai-model-list"
              value={cfg.model}
              onChange={(e) => setCfg((p) => ({ ...p, model: e.target.value }))}
              placeholder={
                cfgIsCompat
                  ? 'Model name as your server reports it, e.g. llama3.1:8b'
                  : 'Provider default (leave blank to auto-pick)'
              }
            />
            <datalist id="ai-model-list">
              {(cfgProvider.suggestions || []).map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>

          <Field label={cfgKeyLabel} htmlFor="ai-cfg-key" hint={cfgKeyHint} className="md:col-span-2">
            <Input
              id="ai-cfg-key"
              type="password"
              autoComplete="off"
              value={cfg.api_key}
              onChange={(e) => setCfg((p) => ({ ...p, api_key: e.target.value }))}
              placeholder={
                cfgSavedForKey
                  ? '•••••••• (leave blank to keep existing key)'
                  : cfgIsCompat
                    ? 'Optional key for your server'
                    : 'Paste your provider API key'
              }
            />
          </Field>

          {cfgIsCompat && (
            <Field
              label="Base URL (OpenAI-compatible server)"
              htmlFor="ai-cfg-base"
              hint="Point this at Ollama, vLLM, LM Studio or any OpenAI-style server."
              className="md:col-span-2"
            >
              <Input
                id="ai-cfg-base"
                value={cfg.base_url}
                onChange={(e) => setCfg((p) => ({ ...p, base_url: e.target.value }))}
                placeholder="e.g. http://localhost:11434/v1 (Ollama) or https://your-vllm/v1"
              />
            </Field>
          )}

          <Field label="Reasoning Effort" htmlFor="ai-cfg-reasoning">
            <NativeSelect
              id="ai-cfg-reasoning"
              value={cfg.reasoning}
              onChange={(e) => setCfg((p) => ({ ...p, reasoning: e.target.value }))}
            >
              {AI_REASONING.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field label="Default Time Limit" htmlFor="ai-cfg-limit">
            <NativeSelect
              id="ai-cfg-limit"
              value={cfg.time_limit}
              onChange={(e) => setCfg((p) => ({ ...p, time_limit: e.target.value }))}
            >
              {AI_TIME_LIMITS.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </FormGrid>

        <div className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
          Use an API key from OpenAI, Anthropic, Google AI Studio, DeepSeek, OpenRouter or Tauric (tauric.ai). A Tauric
          key also unlocks filings, statements &amp; news data. Prices via Yahoo Finance work with any provider. Keys
          stay in <code className={INLINE_CODE}>aries-web/.env</code> on your server only.
        </div>
      </Modal>
    </>
  )
}
