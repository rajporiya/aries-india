import { create } from 'zustand'
import { api } from '@/lib/api'
import { useAuthStore } from './auth'
import { alertDialog, confirmDialog, toast } from './ui'

export interface BrokerInfo {
  Status?: boolean
  connected?: boolean
  Brokername?: string
  broker_label?: string
  has_broker?: boolean
  account_type?: string
  live_trading?: boolean
  [k: string]: unknown
}

interface BrokerUiState {
  info: BrokerInfo
  loaded: boolean
  version: number
  brokerTarget: string | null
  guideName: string | null
  guidesOpen: boolean
  refresh: () => Promise<void>
  reset: () => void
  bump: () => void
  openBroker: (target?: string) => void
  closeBroker: () => void
  openGuide: (name: string) => void
  closeGuide: () => void
  openGuidesList: () => void
  closeGuidesList: () => void
}

export const useBrokerStore = create<BrokerUiState>((set, get) => ({
  info: {},
  loaded: false,
  version: 0,
  brokerTarget: null,
  guideName: null,
  guidesOpen: false,
  refresh: async () => {
    const u = useAuthStore.getState().user
    if (!localStorage.getItem('ap_token') || !u) {
      set({ loaded: true })
      return
    }
    try {
      const d = await api<BrokerInfo>('/TradingStatus/' + encodeURIComponent(u.username))
      if (d && !(d as { error?: string }).error) set({ info: d, loaded: true })
      else set({ loaded: true })
    } catch {
      set({ loaded: true })
    }
  },
  reset: () =>
    set({
      info: {},
      loaded: false,
      version: 0,
      brokerTarget: null,
      guideName: null,
      guidesOpen: false,
    }),
  bump: () => set((s) => ({ version: s.version + 1 })),
  openBroker: (target) => {
    const u = useAuthStore.getState().user
    const t = target || u?.username || ''
    if (!canManageBrokerKeys(t)) {
      toast('You can manage broker API keys only for your own account', 'error')
      return
    }
    // Legacy uses one modal root: opening one dialog replaces any other broker dialog.
    set({ brokerTarget: t, guideName: null, guidesOpen: false })
  },
  closeBroker: () => set({ brokerTarget: null }),
  openGuide: (name) => set({ guideName: name, guidesOpen: false, brokerTarget: null }),
  closeGuide: () => set({ guideName: null }),
  openGuidesList: () => set({ guidesOpen: true, guideName: null, brokerTarget: null }),
  closeGuidesList: () => set({ guidesOpen: false }),
}))

export function canManageBrokerKeys(target?: string | null): boolean {
  const u = useAuthStore.getState().user
  if (!u) return false
  if (['admin', 'subadmin', 'superadmin'].includes(u.role)) return true
  if (!target) return true
  return String(target).toLowerCase() === String(u.username || '').toLowerCase()
}

export async function toggleLiveTrading() {
  const u = useAuthStore.getState().user
  if (!u) return
  let bi = useBrokerStore.getState().info
  if (!bi || Object.keys(bi).length === 0) {
    await useBrokerStore.getState().refresh()
    bi = useBrokerStore.getState().info
  }
  if ((u.account_type || bi.account_type || 'live') === 'demo') {
    alertDialog('Warning!', "You are using a demo account. You Can't enable Live Trading.")
    return
  }
  const nowOn = !!bi.connected
  if (!nowOn && !bi.has_broker) {
    if (canManageBrokerKeys(u.username)) {
      confirmDialog(
        'Set API Key first',
        <>
          No broker / demat account is connected yet. Open <b>Set API Key</b> to add your broker credentials?
        </>,
        () => useBrokerStore.getState().openBroker(),
        'Set API Key',
      )
    } else {
      alertDialog('Broker API Key Required', 'No broker API key has been assigned to your account. Contact your Admin or SubAdmin.')
    }
    return
  }
  const enabling = !nowOn
  const brokerCode = String(bi.Brokername || bi.broker_name || '').toUpperCase()
  if (enabling && brokerCode === 'DHAN') {
    const dl = await api<{ Api?: string; error?: string; message?: string }>('/Dhan/' + encodeURIComponent(u.username))
    if (dl && dl.Api) {
      toast('Opening Dhan secure login…', 'success')
      window.location.href = dl.Api
      return
    }
    alertDialog('Dhan login', dl?.error || dl?.message || 'Could not start Dhan login. Save Client ID, API Key and API Secret first.')
    return
  }
  const d = await api<{ Status?: boolean; message?: string; need_broker?: boolean }>('/ConnectBroker', 'POST', {
    Username: u.username,
    enable: enabling,
    action: enabling ? 'connect' : 'disconnect',
  })
  if (d && d.Status) {
    toast(d.message || (enabling ? 'Live Trading ON' : 'Live Trading OFF'), enabling ? 'success' : 'warn')
    await useBrokerStore.getState().refresh()
    useBrokerStore.getState().bump()
  } else if (d && d.need_broker) {
    if (canManageBrokerKeys(u.username)) {
      confirmDialog('Set API Key required', d.message || 'Please set your broker API key first.', () => useBrokerStore.getState().openBroker(), 'Set API Key')
    } else {
      alertDialog('Broker API Key Required', d.message || 'Please contact your Admin or SubAdmin to assign broker credentials.')
    }
  } else {
    toast(d?.message || 'Could not change Live Trading', 'error')
  }
}
