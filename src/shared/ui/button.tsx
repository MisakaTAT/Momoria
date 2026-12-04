import React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/shared/lib/utils'

const buttonVariants = cva(
  'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[6px] text-xs font-medium whitespace-nowrap transition-colors duration-150 select-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 focus-visible:outline-none active:translate-y-[0.5px] disabled:pointer-events-none disabled:opacity-40',
  {
    variants: {
      variant: {
        primary: 'bg-[var(--accent)] font-semibold text-white hover:bg-[var(--accent-hover)] dark:text-[#14161d]',
        ink: 'bg-[var(--ink-1)] font-semibold text-[var(--bg-panel)] hover:opacity-90',
        secondary:
          'border border-[var(--border-line)] bg-[var(--bg-panel)] text-[var(--ink-1)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]',
        ghost: 'text-[var(--ink-2)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)]',
        danger:
          'border border-[var(--border-line)] bg-[var(--bg-panel)] text-[var(--danger)] hover:border-[var(--danger)]/50 hover:bg-[var(--danger-soft)]',
        dangerSolid: 'bg-[var(--danger)] font-semibold text-white hover:opacity-90',
      },
      size: {
        sm: 'h-7 px-2.5 text-[11px]',
        md: 'h-8 px-3 text-xs',
        lg: 'h-9 px-4 text-xs',
        icon: 'h-8 w-8 p-0',
        iconSm: 'h-7 w-7 p-0',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  )
)
Button.displayName = 'Button'
