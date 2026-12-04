import React from 'react'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { cn } from '@/shared/lib/utils'

export const TooltipProvider = TooltipPrimitive.Provider

export const Tooltip: React.FC<{
  content: string
  children: React.ReactNode
  side?: 'top' | 'right' | 'bottom' | 'left'
}> = ({ content, children, side = 'bottom' }) => (
  <TooltipPrimitive.Root delayDuration={280}>
    <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        side={side}
        sideOffset={5}
        className={cn(
          'z-50 rounded-[4px] bg-[var(--ink-1)] px-2 py-1 text-[11px] font-medium text-[var(--bg-panel)] shadow-md select-none'
        )}
      >
        {content}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  </TooltipPrimitive.Root>
)
