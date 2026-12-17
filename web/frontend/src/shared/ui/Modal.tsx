import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { cn } from '@/shared/lib/cn'
import { Icon } from '@/shared/ui/Icon'

interface ModalProps {
  open: boolean
  title?: string
  description?: string
  onClose: () => void
  children: ReactNode
  className?: string
  /** On mobile the modal is a bottom sheet: show a grab handle and allow swipe-down to close. */
  swipeToClose?: boolean
  /** Wider desktop panel for tables and mapping editors. */
  wide?: boolean
}

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  className,
  swipeToClose = false,
  wide = false,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    document.body.style.overflow = 'hidden'

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = ''
    }
  }, [open, onClose])

  useEffect(() => {
    if (!open || !swipeToClose) {
      return
    }

    const panel = panelRef.current
    if (!panel) {
      return
    }

    const isMobileSheet = () => window.matchMedia('(max-width: 639px)').matches

    let startY = 0
    let startedAt = 0
    let tracking = false
    let dragging = false
    let dragEndedAt = 0
    let raf = 0
    let closeTimer = 0
    let settleTimer = 0

    const settle = () => {
      panel.style.transition = ''
      panel.style.transform = ''
    }

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1 || !isMobileSheet()) {
        return
      }
      // Swipe-down only makes sense when the sheet content is scrolled to the top.
      if (panel.scrollTop > 0) {
        return
      }
      tracking = true
      dragging = false
      startY = event.touches[0].clientY
      startedAt = performance.now()
    }

    const onTouchMove = (event: TouchEvent) => {
      if (!tracking) {
        return
      }
      const dy = event.touches[0].clientY - startY

      if (!dragging) {
        if (dy > 8) {
          dragging = true
          window.clearTimeout(settleTimer)
          panel.style.transition = 'none'
          panel.style.animation = 'none'
        } else if (dy < -8) {
          // Swiping up: let the sheet scroll normally.
          tracking = false
          return
        } else {
          return
        }
      }

      if (event.cancelable) {
        event.preventDefault()
      }
      const offset = Math.max(dy, 0)
      if (raf) {
        cancelAnimationFrame(raf)
      }
      raf = requestAnimationFrame(() => {
        panel.style.transform = `translate3d(0, ${offset}px, 0)`
      })
    }

    const finishDrag = (clientY: number | null) => {
      if (!tracking) {
        return
      }
      tracking = false
      if (!dragging) {
        return
      }
      dragging = false
      if (raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
      dragEndedAt = performance.now()

      const dy = clientY === null ? 0 : Math.max(0, clientY - startY)
      const elapsed = Math.max(performance.now() - startedAt, 1)
      const velocity = dy / elapsed
      const height = panel.getBoundingClientRect().height
      const shouldClose = dy > Math.min(140, height * 0.3) || (velocity > 0.55 && dy > 24)

      panel.style.transition = 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)'

      if (shouldClose) {
        panel.style.transform = `translate3d(0, ${height + 32}px, 0)`
        closeTimer = window.setTimeout(() => {
          onCloseRef.current()
        }, 200)
      } else {
        panel.style.transform = 'translate3d(0, 0, 0)'
        panel.addEventListener('transitionend', settle, { once: true })
        settleTimer = window.setTimeout(settle, 260)
      }
    }

    const onTouchEnd = (event: TouchEvent) => {
      finishDrag(event.changedTouches[0]?.clientY ?? null)
    }

    const onTouchCancel = () => {
      finishDrag(null)
    }

    const onClickCapture = (event: MouseEvent) => {
      // A drag ends with a click on some browsers: swallow it so links inside the sheet don't fire.
      if (performance.now() - dragEndedAt < 350) {
        event.preventDefault()
        event.stopPropagation()
      }
    }

    panel.addEventListener('touchstart', onTouchStart, { passive: true })
    panel.addEventListener('touchmove', onTouchMove, { passive: false })
    panel.addEventListener('touchend', onTouchEnd)
    panel.addEventListener('touchcancel', onTouchCancel)
    panel.addEventListener('click', onClickCapture, true)

    return () => {
      if (raf) {
        cancelAnimationFrame(raf)
      }
      window.clearTimeout(closeTimer)
      window.clearTimeout(settleTimer)
      panel.removeEventListener('touchstart', onTouchStart)
      panel.removeEventListener('touchmove', onTouchMove)
      panel.removeEventListener('touchend', onTouchEnd)
      panel.removeEventListener('touchcancel', onTouchCancel)
      panel.removeEventListener('click', onClickCapture, true)
    }
  }, [open, swipeToClose])

  if (!open) {
    return null
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Закрыть"
        className="ui-overlay absolute inset-0 bg-black/70"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        className={cn(
          'ui-panel relative z-10 max-h-[90vh] w-full overflow-y-auto overscroll-contain rounded-t-[14px] border border-line bg-elevated p-5 pb-[calc(1.25rem_+_env(safe-area-inset-bottom))] shadow-[0_16px_48px_rgba(0,0,0,0.5)] sm:rounded-[10px] sm:pb-5',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-lg',
          className,
        )}
      >
        {swipeToClose && (
          <div
            className="-mt-2 flex justify-center pb-3 sm:hidden"
            aria-hidden="true"
            data-modal-handle
          >
            <span className="h-1 w-9 rounded-full bg-white/25" />
          </div>
        )}
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            {title && (
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">{title}</h2>
            )}
            {description && <p className="mt-1 text-[13px] text-muted">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-mr-1 -mt-1 rounded-[6px] p-1.5 text-subtle transition-colors duration-200 hover:bg-white/[0.06] hover:text-fg"
            aria-label="Закрыть"
          >
            <Icon name="close" size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}
