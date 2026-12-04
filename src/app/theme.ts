import { useCallback } from 'react'
import { useTheme as useNextTheme } from 'next-themes'

export const THEME_STORAGE_KEY = 'nikki_theme'

export type ThemePreference = 'system' | 'light' | 'dark'

export interface ThemeTransitionOrigin {
  x: number
  y: number
}

interface ViewTransitionHandle {
  ready: Promise<void>
  finished: Promise<void>
  skipTransition?: () => void
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => ViewTransitionHandle
}

let activeTransition: ViewTransitionHandle | null = null
let transitionGuardUntil = 0
let detachPointerSkip: (() => void) | null = null

export function isThemeTransitioning(): boolean {
  return activeTransition !== null || Date.now() < transitionGuardUntil
}

function armTransitionGuard(ms = 220) {
  transitionGuardUntil = Math.max(transitionGuardUntil, Date.now() + ms)
}

function clearPointerSkip() {
  detachPointerSkip?.()
  detachPointerSkip = null
}

export function runThemeTransition(origin: ThemeTransitionOrigin | null, apply: () => void) {
  const doc = document as DocumentWithViewTransition

  if (!doc.startViewTransition || !origin) {
    apply()
    return
  }

  if (activeTransition) {
    armTransitionGuard()
    activeTransition.skipTransition?.()
    activeTransition = null
    clearPointerSkip()
  }

  const { x, y } = origin
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))

  const root = document.documentElement
  root.style.setProperty('--theme-x', `${x}px`)
  root.style.setProperty('--theme-y', `${y}px`)
  root.style.setProperty('--theme-r', `${radius}px`)

  armTransitionGuard(600)
  const transition = doc.startViewTransition(apply)
  activeTransition = transition

  const onEarlyPointerDown = () => {
    if (activeTransition === transition) {
      armTransitionGuard()
      transition.skipTransition?.()
      activeTransition = null
      clearPointerSkip()
    }
  }
  window.addEventListener('pointerdown', onEarlyPointerDown, { capture: true, once: true })
  detachPointerSkip = () => {
    window.removeEventListener('pointerdown', onEarlyPointerDown, { capture: true })
  }

  void transition.finished.finally(() => {
    armTransitionGuard()
    if (activeTransition === transition) {
      activeTransition = null
      clearPointerSkip()
    }
  })
}

export function useTheme() {
  const { theme, resolvedTheme, setTheme } = useNextTheme()
  const darkMode = resolvedTheme === 'dark'
  const preference: ThemePreference = theme === 'light' || theme === 'dark' ? theme : 'system'

  const toggleDarkMode = useCallback(() => {
    setTheme(darkMode ? 'light' : 'dark')
  }, [darkMode, setTheme])

  return {
    theme: preference,
    darkMode,
    setTheme,
    toggleDarkMode,
  }
}
