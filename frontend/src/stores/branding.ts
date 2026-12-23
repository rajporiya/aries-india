import { create } from 'zustand'
import { safeJson } from '@/lib/utils'

export interface BrandingTheme {
  id: string
  name: string
  desc: string
  swatches: string[]
}

export interface BrandingData {
  Status?: boolean
  active: string
  active_theme?: string
  company_name: string
  logo_url: string
  favicon_url: string
  brand_color: string
  themes: BrandingTheme[]
}

export const THEME_FALLBACK: BrandingData = {
  Status: true,
  active: 'default',
  company_name: 'Aries India Research',
  logo_url: '',
  favicon_url: '',
  brand_color: '',
  themes: [
    { id: 'default', name: 'Default', desc: 'Aries teal & slate — original light panel', swatches: ['#0d9488', '#0891b2', '#f1f5f9', '#0f172a'] },
    { id: 'deepmind', name: 'DeepMind', desc: 'Dark navy with violet & cyan accents', swatches: ['#818cf8', '#22d3ee', '#0b1020', '#e5e7ff'] },
    { id: 'tradedesk', name: 'TradeDesk', desc: 'Bright broker-desk blue & white', swatches: ['#1d4ed8', '#0ea5e9', '#eef4fb', '#0b2545'] },
    { id: 'quantdesk', name: 'QuantDesk', desc: 'Dark terminal with emerald signals', swatches: ['#10b981', '#34d399', '#0a0f0d', '#e6f2ee'] },
  ],
}

const BRAND_KEY = 'ap_branding'

export function normalizeBranding(raw: Partial<BrandingData> | null | undefined): BrandingData {
  const b = { ...THEME_FALLBACK, ...(raw || {}) }
  const active = b.active_theme || b.active
  return {
    ...b,
    active: THEME_FALLBACK.themes.some((t) => t.id === active) ? active : 'default',
    company_name: b.company_name || 'Aries India Research',
    logo_url: b.logo_url || '',
    favicon_url: b.favicon_url || '',
    brand_color: b.brand_color || '',
    themes: b.themes && b.themes.length ? b.themes : THEME_FALLBACK.themes,
  }
}

export function applyBrandingToDocument(input: BrandingData) {
  const b = normalizeBranding(input)
  const html = document.documentElement
  html.setAttribute('data-theme', b.active)
  if (b.brand_color) {
    html.style.setProperty('--color-teal', b.brand_color)
    html.style.setProperty('--color-teal-d', b.brand_color)
  } else {
    html.style.removeProperty('--color-teal')
    html.style.removeProperty('--color-teal-d')
  }
  try {
    let link = document.getElementById('brand-favicon') as HTMLLinkElement | null
    if (!link) {
      link = document.createElement('link')
      link.id = 'brand-favicon'
      link.rel = 'icon'
      document.head.appendChild(link)
    }
    link.href =
      b.favicon_url ||
      'data:image/svg+xml,' +
        encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0d9488"/><text x="32" y="42" font-size="30" font-family="Arial" font-weight="bold" fill="#fff" text-anchor="middle">${String(b.company_name || 'A').slice(0, 1).toUpperCase()}</text></svg>`,
        )
  } catch {
    /* ignore */
  }
  document.title = `${b.company_name || 'Aries India Research'} — Strategy Automation Panel`
}

interface BrandingState {
  branding: BrandingData
  setBranding: (data: Partial<BrandingData>) => void
  previewBranding: (data: Partial<BrandingData>) => void
  fetchBranding: () => Promise<BrandingData>
  init: () => Promise<void>
}

const cached = typeof window !== 'undefined' ? safeJson<BrandingData>(localStorage.getItem(BRAND_KEY)) : null
const initialBranding = normalizeBranding(cached)

export const useBrandingStore = create<BrandingState>((set) => ({
  branding: initialBranding,
  setBranding: (data) => {
    const next = normalizeBranding(data)
    try {
      localStorage.setItem(BRAND_KEY, JSON.stringify(next))
    } catch {
      /* ignore */
    }
    applyBrandingToDocument(next)
    set({ branding: next })
  },
  /** Live in-app preview: updates React-rendered brand name/logo/theme without persisting. */
  previewBranding: (data) => {
    const next = normalizeBranding(data)
    applyBrandingToDocument(next)
    set({ branding: next })
  },
  fetchBranding: async () => {
    try {
      const r = await fetch('/backend/GetTheme')
      const d = await r.json()
      if (d && (d.Status || d.status)) {
        const next = normalizeBranding(d)
        try {
          localStorage.setItem(BRAND_KEY, JSON.stringify(next))
        } catch {
          /* ignore */
        }
        applyBrandingToDocument(next)
        set({ branding: next })
        return next
      }
    } catch {
      /* ignore */
    }
    return initialBranding
  },
  init: async () => {
    applyBrandingToDocument(initialBranding)
    await useBrandingStore.getState().fetchBranding()
  },
}))

applyBrandingToDocument(initialBranding)
