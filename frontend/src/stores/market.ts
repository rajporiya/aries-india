import { create } from 'zustand'

export interface TickerQuote {
  symbol: string
  short?: string
  price: number
  change?: number
  change_pct: number
  open?: number
  high?: number
  low?: number
  prev_close?: number
  [key: string]: unknown
}

interface MarketState {
  wsStatus: 'off' | 'connecting' | 'open'
  wsLastMsg: number
  wsTs: string
  wsCount: number
  panelVersion: number | null
  dataFeed: string | null
  prices: TickerQuote[]
  ticker: TickerQuote[]
  marketOpen: boolean
  setTicker: (ticker: TickerQuote[]) => void
  applyWs: (d: {
    ticker?: TickerQuote[]
    prices?: TickerQuote[]
    ts?: string
    count?: number
    market_open?: boolean
    panel_version?: number
    data_feed?: string
  }) => void
  setWsStatus: (s: 'off' | 'connecting' | 'open') => void
}

export const useMarketStore = create<MarketState>((set) => ({
  wsStatus: 'off',
  wsLastMsg: 0,
  wsTs: '',
  wsCount: 0,
  panelVersion: null,
  dataFeed: null,
  prices: [],
  ticker: [],
  marketOpen: true,
  setTicker: (ticker) => set({ ticker }),
  applyWs: (d) =>
    set((state) => ({
      ticker: d.ticker && d.ticker.length ? d.ticker : state.ticker,
      prices: d.prices || [],
      wsTs: d.ts || '',
      wsCount: d.count || (d.prices || []).length,
      wsLastMsg: Date.now(),
      marketOpen: d.market_open !== false,
      panelVersion: d.panel_version != null ? Number(d.panel_version) : state.panelVersion,
      dataFeed: d.data_feed != null ? String(d.data_feed) : state.dataFeed,
    })),
  setWsStatus: (wsStatus) => set({ wsStatus }),
}))

export function wsAlive(): boolean {
  const s = useMarketStore.getState()
  return s.wsStatus === 'open' && Date.now() - s.wsLastMsg < 6000
}

let ws: WebSocket | null = null
let wsRetry = 0
let retryTimer: number | null = null
let pollTimer: number | null = null
let started = false

function currentProto() {
  return window.location.protocol === 'https:' ? 'wss://' : 'ws://'
}

function connect() {
  if (!localStorage.getItem('ap_token')) return
  if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return
  useMarketStore.getState().setWsStatus('connecting')
  try {
    ws = new WebSocket(currentProto() + window.location.host + '/ws/quotes')
  } catch {
    useMarketStore.getState().setWsStatus('off')
    return
  }
  const socket = ws
  socket.onopen = () => {
    if (ws !== socket) return
    wsRetry = 0
    useMarketStore.getState().setWsStatus('open')
  }
  socket.onmessage = (ev) => {
    if (ws !== socket) return
    try {
      const m = JSON.parse(ev.data)
      if (m && m.type === 'quotes') useMarketStore.getState().applyWs(m)
    } catch {
      /* ignore malformed frame */
    }
  }
  socket.onclose = () => {
    if (ws === socket) {
      ws = null
      useMarketStore.getState().setWsStatus('off')
    }
    if (started && localStorage.getItem('ap_token')) {
      const delay = Math.min(5000, 1000 + wsRetry++ * 700)
      retryTimer = window.setTimeout(() => {
        retryTimer = null
        connect()
      }, delay)
    }
  }
  socket.onerror = () => {
    try {
      socket.close()
    } catch {
      /* ignore */
    }
  }
}

async function pollTicker() {
  if (wsAlive()) return
  try {
    const r = await fetch('/backend/liveprices')
    const d = await r.json()
    const parsed = typeof d === 'string' ? JSON.parse(d) : d
    if (parsed?.prices?.length) useMarketStore.getState().setTicker(parsed.prices)
  } catch {
    /* ignore */
  }
}

export function startMarketStream() {
  if (started) return
  started = true
  connect()
  void pollTicker()
  pollTimer = window.setInterval(() => void pollTicker(), 2000)
}

export function stopMarketStream() {
  started = false
  if (retryTimer) window.clearTimeout(retryTimer)
  if (pollTimer) window.clearInterval(pollTimer)
  retryTimer = null
  pollTimer = null
  const socket = ws
  ws = null
  if (socket) {
    try {
      socket.onopen = null
      socket.onmessage = null
      socket.onclose = null
      socket.onerror = null
      socket.close()
    } catch {
      /* ignore */
    }
  }
  wsRetry = 0
  useMarketStore.getState().setWsStatus('off')
}
