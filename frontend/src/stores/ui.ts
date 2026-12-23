import type { ReactNode } from 'react'
import { create } from 'zustand'

export type ToastType = '' | 'success' | 'error' | 'warn'
export interface ToastItem {
  id: number
  message: string
  type: ToastType
}

export interface DialogState {
  title: string
  text: ReactNode
  kind: 'confirm' | 'alert'
  confirmLabel?: string
  onConfirm?: () => void | Promise<void>
  onCancel?: () => void
  onClose?: () => void
}

interface UiState {
  toasts: ToastItem[]
  dialog: DialogState | null
  addToast: (message: string, type?: ToastType) => void
  dismissToast: (id: number) => void
  openDialog: (dialog: DialogState) => void
  closeDialog: () => void
}

let toastSeq = 0

export const useUiStore = create<UiState>((set, get) => ({
  toasts: [],
  dialog: null,
  addToast: (message, type = '') => {
    const id = ++toastSeq
    set((s) => ({ toasts: [...s.toasts, { id, message: String(message ?? ''), type }] }))
    window.setTimeout(() => get().dismissToast(id), 3000)
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),
}))

/** Global toast helper (same role as legacy toast()). */
export function toast(message: string, type: ToastType = '') {
  useUiStore.getState().addToast(message, type)
}

/** Global confirm dialog helper (same role as legacy confirmDialog()). */
export function confirmDialog(
  title: string,
  text: ReactNode,
  onYes: () => void | Promise<void>,
  yesLabel = 'Yes, confirm',
  onCancel?: () => void,
) {
  useUiStore.getState().openDialog({ title, text, kind: 'confirm', confirmLabel: yesLabel, onConfirm: onYes, onCancel })
}

/** Global alert dialog helper (same role as legacy alertDialog()). */
export function alertDialog(title: string, text: ReactNode, after?: () => void) {
  useUiStore.getState().openDialog({ title, text, kind: 'alert', onClose: after })
}
