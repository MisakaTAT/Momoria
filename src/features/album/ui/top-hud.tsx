import React, { useEffect, useRef } from 'react'
import {
  ArrowUpDown,
  CheckSquare,
  Columns3,
  LayoutGrid,
  Minus,
  PanelLeft,
  PanelRight,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Square,
  X,
} from 'lucide-react'
import type { GalleryLayout } from '@/features/album/ui/photo-grid'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select'
import { Tooltip } from '@/shared/ui/tooltip'

export type SortMode = 'newest' | 'oldest' | 'name' | 'size'

interface TopHudProps {
  hasWorkspace: boolean
  lanShareActive: boolean
  onOpenLanShare: () => void
  albumName: string | null
  visibleCount: number
  totalCount: number
  scanning: boolean
  sidebarOpen: boolean
  onToggleSidebar: () => void
  inspectorOpen: boolean
  onToggleInspector: () => void
  searchQuery: string
  onSearchChange: (q: string) => void
  sortMode: SortMode
  onSortChange: (mode: SortMode) => void
  layout: GalleryLayout
  onLayoutChange: (layout: GalleryLayout) => void
  columns: number
  onColumnsChange: (cols: number) => void
  batchMode: boolean
  checkedCount: number
  onToggleBatchMode: () => void
  onRefresh: () => void
  onBackgroundClick?: () => void
}

export const TopHud: React.FC<TopHudProps> = ({
  hasWorkspace,
  lanShareActive,
  onOpenLanShare,
  albumName,
  visibleCount,
  totalCount,
  scanning,
  sidebarOpen,
  onToggleSidebar,
  inspectorOpen,
  onToggleInspector,
  searchQuery,
  onSearchChange,
  sortMode,
  onSortChange,
  layout,
  onLayoutChange,
  columns,
  onColumnsChange,
  batchMode,
  checkedCount,
  onToggleBatchMode,
  onRefresh,
  onBackgroundClick,
}) => {
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!hasWorkspace) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      e.preventDefault()
      searchInputRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [hasWorkspace])

  const isFiltered = searchQuery.trim().length > 0

  return (
    <header
      onClick={(e) => {
        if (e.target === e.currentTarget) onBackgroundClick?.()
      }}
      className="relative z-20 grid h-12 shrink-0 grid-cols-[minmax(0,1fr)_minmax(150px,280px)_minmax(0,1fr)] items-center gap-3 border-b border-[var(--border-line)] bg-[var(--bg-panel)] px-3.5 select-none"
    >
      {/* Left: Sidebar Toggle + Active Album Title */}
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) onBackgroundClick?.()
        }}
        className="flex min-w-0 items-center gap-2"
      >
        <Tooltip content={sidebarOpen ? '收起侧边栏' : '展开侧边栏'}>
          <Button
            variant="ghost"
            size="iconSm"
            onClick={onToggleSidebar}
            className={cn(sidebarOpen && 'text-[var(--ink-1)]')}
          >
            <PanelLeft className="h-4 w-4" />
          </Button>
        </Tooltip>

        <div className="flex min-w-0 items-baseline gap-2">
          <h1 className="truncate text-[13px] font-medium text-[var(--ink-1)]">{albumName ?? '相册'}</h1>
          {hasWorkspace && isFiltered && (
            <span className="shrink-0 font-mono text-[11px] text-[var(--ink-3)] tabular-nums">
              {visibleCount} / {totalCount}
            </span>
          )}
        </div>
      </div>

      {/* Center: Compact Search Field */}
      <div className="flex justify-center">
        {hasWorkspace && (
          <div className="relative flex w-full items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--ink-3)]" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  onSearchChange('')
                  e.currentTarget.blur()
                }
              }}
              placeholder="搜索当前相册..."
              className="h-7.5 w-full rounded-[6px] border border-[var(--border-line)] bg-[var(--bg-app)] pr-7 pl-8 text-xs text-[var(--ink-1)] transition-colors placeholder:text-[var(--ink-3)] focus:border-[var(--border-strong)] focus:bg-[var(--bg-panel)] focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                title="清空搜索"
                className="absolute right-2 cursor-pointer text-[var(--ink-3)] hover:text-[var(--ink-1)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-2 hidden rounded-[3px] border border-[var(--border-line)] px-1 py-px font-mono text-[10px] leading-none text-[var(--ink-3)] @[520px]:inline">
                /
              </kbd>
            )}
          </div>
        )}
      </div>

      {/* Right: View Controls & Right Inspector Toggle */}
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) onBackgroundClick?.()
        }}
        className="flex min-w-0 items-center justify-end gap-1"
      >
        {(hasWorkspace || lanShareActive) && (
          <Tooltip content={lanShareActive ? '管理移动端 Momoria' : '移动端 Momoria'}>
            <Button
              type="button"
              variant="ghost"
              size="iconSm"
              onClick={onOpenLanShare}
              aria-label={lanShareActive ? '管理移动端 Momoria' : '移动端 Momoria'}
              className={cn(lanShareActive && 'bg-[var(--accent-soft)] text-[var(--accent)]')}
            >
              <Smartphone aria-hidden="true" className="size-4" />
            </Button>
          </Tooltip>
        )}
        {hasWorkspace && (
          <>
            <Select value={sortMode} onValueChange={(v) => onSortChange(v as SortMode)}>
              <SelectTrigger className="h-7 w-auto gap-1.5 border-transparent bg-transparent px-2 text-[var(--ink-2)] hover:border-transparent hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)]">
                <ArrowUpDown className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
                <span className="hidden @[640px]:inline">
                  <SelectValue />
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="newest">最新拍摄</SelectItem>
                <SelectItem value="oldest">最早拍摄</SelectItem>
                <SelectItem value="name">文件名</SelectItem>
                <SelectItem value="size">文件大小</SelectItem>
              </SelectContent>
            </Select>

            <Tooltip content={layout === 'masonry' ? '切换为整齐网格' : '切换为瀑布流'}>
              <Button
                variant="ghost"
                size="iconSm"
                onClick={() => onLayoutChange(layout === 'masonry' ? 'grid' : 'masonry')}
              >
                {layout === 'masonry' ? <Columns3 className="h-3.5 w-3.5" /> : <LayoutGrid className="h-3.5 w-3.5" />}
              </Button>
            </Tooltip>

            <div className="hidden h-7 items-center rounded-[5px] px-0.5 transition-colors hover:bg-[var(--bg-subtle)]/70 @[780px]:flex">
              <Tooltip content="减少列数">
                <button
                  type="button"
                  onClick={() => onColumnsChange(Math.max(2, columns - 1))}
                  disabled={columns <= 2}
                  className="flex h-6 w-5 cursor-pointer items-center justify-center text-[var(--ink-2)] hover:text-[var(--ink-1)] disabled:opacity-30"
                >
                  <Minus className="h-3 w-3" />
                </button>
              </Tooltip>
              <span className="w-4 text-center font-mono text-[11px] text-[var(--ink-2)] tabular-nums">{columns}</span>
              <Tooltip content="增加列数">
                <button
                  type="button"
                  onClick={() => onColumnsChange(Math.min(6, columns + 1))}
                  disabled={columns >= 6}
                  className="flex h-6 w-5 cursor-pointer items-center justify-center text-[var(--ink-2)] hover:text-[var(--ink-1)] disabled:opacity-30"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </Tooltip>
            </div>

            <button
              type="button"
              onClick={onToggleBatchMode}
              className={cn(
                'flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] px-2 text-xs font-medium transition-colors',
                batchMode || checkedCount > 0
                  ? 'bg-[var(--accent)] text-white dark:text-[#14161d]'
                  : 'text-[var(--ink-2)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)]'
              )}
            >
              {batchMode || checkedCount > 0 ? (
                <CheckSquare className="h-3.5 w-3.5" />
              ) : (
                <Square className="h-3.5 w-3.5" />
              )}
              <span className="hidden @[560px]:inline">多选</span>
              {checkedCount > 0 && <span className="font-mono text-[10.5px] tabular-nums">{checkedCount}</span>}
            </button>

            <div className="mx-0.5 h-3.5 w-px bg-[var(--border-line)]" />

            <Tooltip content="刷新相册">
              <Button variant="ghost" size="iconSm" onClick={onRefresh} disabled={scanning}>
                <RefreshCw className={cn('h-3.5 w-3.5', scanning && 'animate-spin')} />
              </Button>
            </Tooltip>

            <Tooltip content={inspectorOpen ? '收起参数栏' : '展开参数栏'}>
              <Button
                variant="ghost"
                size="iconSm"
                onClick={onToggleInspector}
                className={cn(inspectorOpen && 'bg-[var(--bg-subtle)] text-[var(--ink-1)]')}
              >
                <PanelRight className="h-4 w-4" />
              </Button>
            </Tooltip>
          </>
        )}
      </div>
    </header>
  )
}
