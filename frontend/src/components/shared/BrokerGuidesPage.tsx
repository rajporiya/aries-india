import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { BookOpen, ExternalLink, FileText, KeyRound, List } from 'lucide-react'
import { api } from '@/lib/api'
import { useBrokerStore } from '@/stores/broker'
import { adapterBadge } from '@/components/layout/BrokerHost'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

const CONNECTION_STEPS: ReactNode[] = [
  <>
    Open your broker's official developer / API portal and create an API app using the Redirect URL shown in <b>Set API Key</b> (for OAuth brokers).
  </>,
  <>Generate the API Key / Secret / Access Token or TOTP as described in the broker guide below.</>,
  <>
    In the panel top bar click <b>Set API Key</b>, choose your broker, paste the credentials and press <b>Save API Key</b>.
  </>,
  <>
    Turn ON the <b>Live Trading</b> toggle — the panel verifies your credentials with the broker. Tokens of most Indian brokers expire daily (around 6:00 AM
    IST), so regenerate the token each trading morning.
  </>,
]

export function BrokerGuidesPage() {
  const [guides, setGuides] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    api('/broker/guides')
      .then((d) => {
        if (cancelled) return
        setGuides((d && d.Status && d.guides) || [])
        setLoading(false)
      })
      .catch(() => {
        if (cancelled) return
        setGuides([])
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <>
      <PageHeader
        title="Broker Guides"
        crumb="Broker / Demat Connection Guides"
        sub="How to create API keys in each broker app / developer portal and connect your demat account to the algo platform — full guide + downloadable PDF per broker"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => useBrokerStore.getState().openGuidesList()}>
              <List className="size-3.5" /> Quick List
            </Button>
            <Button variant="teal" size="sm" onClick={() => useBrokerStore.getState().openBroker()}>
              <KeyRound className="size-3.5" /> Set API Key
            </Button>
          </>
        }
      />

      <div className="mb-3.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.8px] font-semibold leading-[1.6] text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
        <div className="font-extrabold">Connection steps in short:</div>
        <ol className="mt-1.5 space-y-1.5">
          {CONNECTION_STEPS.map((step, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="brand-gradient mt-px flex size-[18px] shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold text-white">
                {i + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </div>

      {loading ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">Loading broker guides…</div>
      ) : guides.length ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {guides.map((g, i) => {
            const [av, al] = adapterBadge(g.adapter)
            return (
              <div key={g.name || i} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line2 bg-soft p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-[13.5px] text-ink">{g.label}</b>
                    <Badge variant={av}>{al}</Badge>
                  </div>
                  <span className="font-mono text-[11.5px] text-muted">{g.name}</span>
                </div>
                <div className="text-[11.5px] leading-[1.6] text-muted">{g.summary || ''}</div>
                <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
                  <Button variant="teal" size="xs" onClick={() => useBrokerStore.getState().openGuide(g.name)}>
                    <BookOpen className="size-3" /> Full Guide
                  </Button>
                  <Button variant="outline" size="xs" asChild>
                    <a
                      href={g.pdf_url || `/backend/broker-guide/${encodeURIComponent(g.name || 'ANGEL')}.pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <FileText className="size-3" /> PDF Guide
                    </a>
                  </Button>
                  {g.docs && (
                    <Button variant="outline" size="xs" asChild>
                      <a href={g.docs} target="_blank" rel="noopener noreferrer">
                        Official Docs <ExternalLink className="size-3" />
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="rounded-[14px] border border-line bg-card shadow-card">
          <EmptyState
            icon={<BookOpen />}
            title="Broker guides could not be loaded"
            sub="Refresh the page or restart the server to regenerate the guides."
          />
        </div>
      )}

      <div className="mt-3 text-[11.5px] text-muted">
        PDF guides are also generated in the project at{' '}
        <code className="rounded bg-soft px-1.5 py-0.5 font-mono text-[11px]">public/docs/brokers/</code> and are downloadable from the guide modal or this
        page.
      </div>
    </>
  )
}
