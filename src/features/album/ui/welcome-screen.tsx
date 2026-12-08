import type { MouseEvent } from 'react'
import React, { useEffect, useRef, useState } from 'react'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { FolderOpen, Loader2, Moon, RefreshCw, Settings, Sun } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Tooltip } from '@/shared/ui/tooltip'

interface WelcomeScreenProps {
  initializing: boolean
  scanning: boolean
  darkMode: boolean
  settingsOpen: boolean
  onToggleDark: (e: MouseEvent<HTMLButtonElement>) => void
  onOpenSettings: () => void
  onOpenGithub: () => void
  onAutoDiscover: () => void
  onPickFolder: () => void
  onDropPath: (path: string) => void
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  initializing,
  scanning,
  darkMode,
  settingsOpen,
  onToggleDark,
  onOpenSettings,
  onOpenGithub,
  onAutoDiscover,
  onPickFolder,
  onDropPath,
}) => {
  const [dragging, setDragging] = useState(false)
  const onDropPathRef = useRef(onDropPath)

  useEffect(() => {
    onDropPathRef.current = onDropPath
  }, [onDropPath])

  useEffect(() => {
    let disposed = false
    let unlisten: (() => void) | null = null

    try {
      const webview = getCurrentWebview()
      void webview
        .onDragDropEvent((event) => {
          if (disposed) return
          const payload = event.payload
          if (payload.type === 'enter' || payload.type === 'over') {
            setDragging(true)
          } else if (payload.type === 'leave') {
            setDragging(false)
          } else if (payload.type === 'drop') {
            setDragging(false)
            const firstPath = payload.paths[0]
            if (firstPath) {
              onDropPathRef.current(firstPath)
            }
          }
        })
        .then((fn) => {
          if (disposed) {
            fn()
          } else {
            unlisten = fn
          }
        })
        .catch(() => {
          // Ignore outside Tauri runtime (e.g., plain browser preview)
        })
    } catch {
      // Ignore outside Tauri runtime
    }

    return () => {
      disposed = true
      setDragging(false)
      unlisten?.()
    }
  }, [])

  const showDropOverlay = dragging && !initializing

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[var(--bg-app)] select-none">
      {/* Subtle ambient paper / darkroom center glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_56%_48%_at_50%_46%,rgba(255,255,255,0.72)_0%,rgba(201,75,117,0.035)_45%,transparent_75%)] dark:bg-[radial-gradient(ellipse_56%_48%_at_50%_46%,rgba(224,106,146,0.085)_0%,rgba(209,176,114,0.03)_42%,transparent_72%)]"
      />

      {/* Top-right quiet utility icons */}
      <nav aria-label="快捷工具" className="absolute top-5 right-5 z-20 flex items-center gap-1">
        <Tooltip content={darkMode ? '切换至花愿晨光' : '切换至星海夜幕'} side="bottom">
          <button
            type="button"
            aria-label={darkMode ? '切换至花愿晨光' : '切换至星海夜幕'}
            onClick={onToggleDark}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-2)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)]"
          >
            {darkMode ? <Sun className="h-[15px] w-[15px]" /> : <Moon className="h-[15px] w-[15px]" />}
          </button>
        </Tooltip>

        <Tooltip content="设置" side="bottom">
          <button
            type="button"
            aria-label="设置"
            onClick={onOpenSettings}
            className={cn(
              'flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] transition-colors duration-150',
              settingsOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--ink-2)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)]'
            )}
          >
            <Settings className="h-[15px] w-[15px]" />
          </button>
        </Tooltip>

        <Tooltip content="GitHub" side="bottom">
          <button
            type="button"
            aria-label="GitHub"
            onClick={onOpenGithub}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-2)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)]"
          >
            <svg viewBox="0 0 24 24" className="h-[15px] w-[15px]" fill="currentColor" aria-hidden="true">
              <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
            </svg>
          </button>
        </Tooltip>
      </nav>

      {/* Centered Brand & Unified Single Action Pair */}
      <main className="relative z-10 flex w-full max-w-md flex-col items-center px-6 pb-4 text-center">
        <img
          src="/logo.png"
          alt="Momoria"
          draggable={false}
          className="h-[72px] w-[72px] rounded-[18px] bg-white object-cover shadow-[0_6px_20px_rgba(30,29,27,0.08)] ring-1 ring-black/[0.06] dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] dark:ring-white/10"
        />

        <h1 className="mt-4 text-[22px] font-semibold tracking-[-0.02em] text-[var(--ink-1)]">Momoria</h1>
        <p className="mt-1 text-xs tracking-[0.04em] text-[var(--ink-2)]">Every Moment, Momo Remembers.</p>

        <div className="mt-6 flex min-h-[68px] flex-col items-center justify-start">
          {initializing ? (
            <div className="flex items-center gap-2 pt-2 text-xs text-[var(--ink-3)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
              <span>正在检测相册目录…</span>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-center gap-2.5">
                <Button variant="primary" size="lg" onClick={onAutoDiscover} disabled={scanning}>
                  <RefreshCw className={cn('h-3.5 w-3.5', scanning && 'animate-spin')} />
                  自动检测游戏目录
                </Button>
                <Button variant="secondary" size="lg" onClick={onPickFolder} disabled={scanning}>
                  <FolderOpen className="h-3.5 w-3.5" />
                  选择文件夹
                </Button>
              </div>
              <p className="mt-3.5 text-[11.5px] text-[var(--ink-3)]">
                支持拖入《无限暖暖》游戏目录或任意本地照片文件夹
              </p>
            </>
          )}
        </div>
      </main>

      {/* Drag-and-Drop Focus Overlay */}
      {showDropOverlay && (
        <div
          aria-live="polite"
          className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[var(--bg-app)]/82 backdrop-blur-[3px] transition-opacity duration-150"
        >
          <div className="flex flex-col items-center gap-2.5 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/25">
              <FolderOpen className="h-5 w-5" />
            </span>
            <p className="text-sm font-medium text-[var(--ink-1)]">松开以打开目录</p>
            <p className="text-xs text-[var(--ink-3)]">自动识别游戏相册或本地照片文件夹</p>
          </div>
        </div>
      )}
    </div>
  )
}
