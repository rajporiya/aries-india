import { create } from 'zustand'
import type { User } from '@/lib/utils'
import { safeJson } from '@/lib/utils'

const TOKEN_KEY = 'ap_token'
const USER_KEY = 'ap_user'

interface AuthState {
  token: string
  user: User | null
  setSession: (token: string, user: User) => void
  updateUser: (user: User) => void
  clearSession: () => void
}

const initialToken = typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) || '' : ''
const initialUser = typeof window !== 'undefined' ? safeJson<User>(localStorage.getItem(USER_KEY)) : null

export const useAuthStore = create<AuthState>((set) => ({
  token: initialToken,
  user: initialUser,
  setSession: (token, user) => {
    localStorage.setItem(TOKEN_KEY, token)
    localStorage.setItem(USER_KEY, JSON.stringify(user))
    set({ token, user })
  },
  updateUser: (user) => {
    localStorage.setItem(USER_KEY, JSON.stringify(user))
    set({ user })
  },
  clearSession: () => {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    set({ token: '', user: null })
  },
}))
