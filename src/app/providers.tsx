import { useState, type ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { THEME_STORAGE_KEY, useTheme } from '@/app/theme'
import { ThemeProvider } from '@/app/theme-provider'
import { createQueryClient } from '@/shared/api/query-client'
import { TooltipProvider } from '@/shared/ui/tooltip'

interface AppProvidersProps {
  children: ReactNode
}

function ThemedToaster() {
  const { darkMode } = useTheme()

  return (
    <Toaster
      position="bottom-right"
      theme={darkMode ? 'dark' : 'light'}
      toastOptions={{
        style: {
          borderRadius: '6px',
          border: '1px solid var(--border-strong)',
          background: 'var(--bg-panel)',
          color: 'var(--ink-1)',
        },
      }}
    />
  )
}

export function AppProviders({ children }: AppProvidersProps) {
  const [queryClient] = useState(() => createQueryClient())

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      storageKey={THEME_STORAGE_KEY}
    >
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          {children}
          <ThemedToaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}
