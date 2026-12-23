import { useAuthStore } from '@/stores/auth'
import { alertDialog, toast } from '@/stores/ui'

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'

/**
 * Legacy-compatible API client for the Aries Python backend.
 * Mirrors the original app.js `api(path, method, body)` helper, including
 * Bearer auth, 401 session handling and PASSWORD_CHANGE_REQUIRED redirects.
 */
export async function api<T = any>(path: string, method: HttpMethod = 'GET', body: unknown = null): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = localStorage.getItem('ap_token') || ''
  if (token) headers.Authorization = 'Bearer ' + token

  let res: Response
  try {
    res = await fetch('/backend' + path, {
      method,
      headers,
      body: body !== null && body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    toast('Network error — is the server running?', 'error')
    return { Status: false, status: false, message: 'Network error' } as T
  }

  let data: any = {}
  try {
    data = await res.json()
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data)
      } catch {
        data = {}
      }
    }
  } catch {
    data = {}
  }

  if (res.status === 401 && !path.startsWith('/login')) {
    const msg = data?.message || 'Session expired'
    useAuthStore.getState().clearSession()
    alertDialog('Logged Out', msg)
    return null as T
  }

  if (res.status === 403 && data?.code === 'PASSWORD_CHANGE_REQUIRED') {
    const current = useAuthStore.getState().user
    if (current) {
      useAuthStore.getState().updateUser({ ...current, must_change_password: true })
    }
    if (window.location.pathname !== '/user/change-password') {
      const notice = data?.message || 'You must change your default password before continuing'
      toast(notice, 'warn')
      try {
        // Survives the full reload so ChangePasswordPage can show the same warning.
        sessionStorage.setItem('ap_pw_notice', notice)
      } catch {
        /* ignore */
      }
      window.location.assign('/user/change-password')
    }
    return data as T
  }

  if (res.status === 403) {
    toast(data?.message || 'Not allowed', 'error')
  }

  return data as T
}

export const get = <T = any>(path: string) => api<T>(path, 'GET')
export const post = <T = any>(path: string, body: unknown = {}) => api<T>(path, 'POST', body)
export const put = <T = any>(path: string, body: unknown = {}) => api<T>(path, 'PUT', body)
export const del = <T = any>(path: string, body: unknown = {}) => api<T>(path, 'DELETE', body)
