import React, { useCallback, useRef } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { isThemeTransitioning } from '@/app/theme'
import { cn } from '@/shared/lib/utils'

export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close

function isPointInsideElement(event: Event, el: HTMLElement | null): boolean {
  if (!el) return false
  const original = (event as CustomEvent<{ originalEvent?: Event }>).detail?.originalEvent
  if (!original || !('clientX' in original) || !('clientY' in original)) return false
  const { clientX, clientY } = original as MouseEvent
  if (typeof clientX !== 'number' || typeof clientY !== 'number') return false
  const rect = el.getBoundingClientRect()
  return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom
}

export const DialogContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    hideClose?: boolean
  }
>(({ className, children, hideClose, onPointerDownOutside, onFocusOutside, onInteractOutside, ...props }, ref) => {
  const contentRef = useRef<HTMLDivElement | null>(null)

  const setRefs = useCallback(
    (node: HTMLDivElement | null) => {
      contentRef.current = node
      if (typeof ref === 'function') {
        ref(node)
      } else if (ref) {
        ref.current = node
      }
    },
    [ref]
  )

  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
      <DialogPrimitive.Content
        ref={setRefs}
        onPointerDownOutside={(event) => {
          if (isThemeTransitioning() || isPointInsideElement(event, contentRef.current)) {
            event.preventDefault()
            return
          }
          onPointerDownOutside?.(event)
        }}
        onFocusOutside={(event) => {
          if (isThemeTransitioning()) {
            event.preventDefault()
            return
          }
          onFocusOutside?.(event)
        }}
        onInteractOutside={(event) => {
          if (isThemeTransitioning() || isPointInsideElement(event, contentRef.current)) {
            event.preventDefault()
            return
          }
          onInteractOutside?.(event)
        }}
        className={cn(
          'fixed top-1/2 left-1/2 z-50 flex max-h-[84vh] w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--ink-1)] shadow-xl focus:outline-none',
          className
        )}
        {...props}
      >
        {children}
        {!hideClose && (
          <DialogPrimitive.Close className="absolute top-3 right-3 flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-2)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)]">
            <X className="h-4 w-4" />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
})
DialogContent.displayName = 'DialogContent'

export const DialogTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title ref={ref} className={cn('text-sm font-semibold text-[var(--ink-1)]', className)} {...props} />
))
DialogTitle.displayName = 'DialogTitle'

export const DialogDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn('text-xs text-[var(--ink-2)]', className)} {...props} />
))
DialogDescription.displayName = 'DialogDescription'
