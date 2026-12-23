import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import { useUiStore, type ToastType } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'

const toastBorder: Record<ToastType, string> = {
  '': 'border-l-sky-400',
  success: 'border-l-emerald-500',
  error: 'border-l-red-500',
  warn: 'border-l-amber-500',
}

const toastIcon: Record<ToastType, React.ReactNode> = {
  '': <Info className="size-4 text-sky-300" />,
  success: <CircleCheck className="size-4 text-emerald-400" />,
  error: <CircleAlert className="size-4 text-red-400" />,
  warn: <TriangleAlert className="size-4 text-amber-400" />,
}

export function Toaster() {
  const toasts = useUiStore((s) => s.toasts)
  const dismiss = useUiStore((s) => s.dismissToast)
  return (
    <div className="pointer-events-none fixed right-[18px] top-16 z-[200] flex w-[min(360px,calc(100vw-36px))] flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`animate-pop pointer-events-auto flex items-start gap-2 rounded-[10px] border-l-4 bg-navy px-3.5 py-2.5 text-[12.5px] font-semibold text-white shadow-[0_8px_24px_rgba(15,23,42,.25)] ${toastBorder[t.type]}`}
        >
          <span className="mt-0.5 shrink-0">{toastIcon[t.type]}</span>
          <span className="flex-1 leading-snug">{t.message}</span>
          <button type="button" aria-label="Dismiss" className="mt-0.5 shrink-0 text-white/50 hover:text-white" onClick={() => dismiss(t.id)}>
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  )
}

export function GlobalDialogs() {
  const dialog = useUiStore((s) => s.dialog)
  const close = useUiStore((s) => s.closeDialog)

  return (
    <Modal
      open={!!dialog}
      onClose={close}
      size="sm"
      title={dialog?.title}
      footer={
        dialog?.kind === 'confirm' ? (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const cb = dialog.onCancel
                close()
                cb?.()
              }}
            >
              Cancel
            </Button>
            <Button
              variant="dangerSoft"
              size="sm"
              onClick={() => {
                const cb = dialog.onConfirm
                close()
                void cb?.()
              }}
            >
              {dialog.confirmLabel || 'Yes, confirm'}
            </Button>
          </>
        ) : (
          <Button
            variant="teal"
            size="sm"
            onClick={() => {
              const cb = dialog?.onClose
              close()
              cb?.()
            }}
          >
            OK
          </Button>
        )
      }
    >
      <div className="text-[13px] leading-[1.55] text-ink2">{dialog?.text}</div>
    </Modal>
  )
}
