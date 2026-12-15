import React, { useCallback, useEffect, useState } from 'react'
import { getName, getVersion } from '@tauri-apps/api/app'
import { openUrl } from '@tauri-apps/plugin-opener'
import {
  Check,
  ChevronRight,
  Columns3,
  Download,
  FolderOpen,
  HardDrive,
  Info,
  LayoutGrid,
  Loader2,
  MessageSquare,
  Monitor,
  Moon,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Tag,
  Trash2,
  Wifi,
} from 'lucide-react'
import { toast } from 'sonner'
import { runThemeTransition, type ThemePreference } from '@/app/theme'
import { clearThumbnailCache, getThumbnailCacheStats, revealInExplorer } from '@/features/album/api/album-api'
import type { GalleryLayout } from '@/features/album/ui/photo-grid'
import { useAppUpdate } from '@/features/album/model/use-app-update'
import { formatMetadataSource, useNikkiMetadata } from '@/features/album/model/use-nikki-metadata'
import { clearHistogramCache } from '@/features/album/model/histogram-cache'
import type { SortMode } from '@/features/album/ui/top-hud'
import type { LanShareController } from '@/features/lan-share/model/use-lan-share'
import { LanSettingsPanel } from '@/features/lan-share/ui/lan-settings-panel'
import { GITHUB_REPO_URL } from '@/shared/lib/app-meta'
import { formatFileSize } from '@/shared/lib/nikki-dict'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select'
import type { ThumbnailCacheStats } from '@/types/app-bindings'

export type SettingsTab = 'general' | 'lan' | 'cache' | 'update' | 'about'

const SETTINGS_TABS: ReadonlyArray<{
  id: SettingsTab
  label: string
  icon: React.ComponentType<{ className?: string }>
}> = [
  { id: 'general', label: '通用', icon: SlidersHorizontal },
  { id: 'lan', label: '局域网', icon: Wifi },
  { id: 'cache', label: '缓存', icon: HardDrive },
  { id: 'update', label: '更新', icon: RefreshCw },
  { id: 'about', label: '关于', icon: Info },
]

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemePreference
  label: string
  icon: React.ComponentType<{ className?: string }>
}> = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '花愿晨光', icon: Sun },
  { value: 'dark', label: '星海夜幕', icon: Moon },
]

const COLUMN_OPTIONS = [2, 3, 4, 5, 6] as const

const SORT_OPTIONS: ReadonlyArray<{ value: SortMode; label: string }> = [
  { value: 'newest', label: '最新拍摄' },
  { value: 'oldest', label: '最早拍摄' },
  { value: 'name', label: '文件名' },
  { value: 'size', label: '文件大小' },
]

const ABOUT_LINKS = [
  {
    key: 'repo',
    label: 'GitHub 仓库',
    desc: 'github.com/MisakaTAT/Momoria',
    href: GITHUB_REPO_URL,
  },
  {
    key: 'releases',
    label: '版本发布',
    desc: '下载安装包与查看各版本改动',
    href: `${GITHUB_REPO_URL}/releases`,
  },
  {
    key: 'issues',
    label: '问题反馈',
    desc: '遇到 Bug 或有想法可以在这里留言',
    href: `${GITHUB_REPO_URL}/issues`,
  },
] as const

const ThemeMiniPreview: React.FC<{ variant: ThemePreference }> = ({ variant }) => {
  if (variant === 'system') {
    return (
      <div className="relative h-[76px] w-full overflow-hidden rounded-[7px] border border-[var(--border-line)]">
        {/* Left half: Light */}
        <div className="absolute inset-y-0 left-0 w-1/2 overflow-hidden bg-[#f4f2ec]">
          <div className="flex h-full w-[200%]">
            <div className="w-[28%] border-r border-[#ded9cd] bg-[#eeebe3] p-1.5">
              <div className="h-2.5 w-full rounded-[3px] bg-white shadow-xs" />
              <div className="mt-1.5 space-y-1">
                <div className="h-1.5 w-4/5 rounded-full bg-[#c94b75]/70" />
                <div className="h-1.5 w-3/5 rounded-full bg-[#c4bdb0]/70" />
              </div>
            </div>
            <div className="flex-1 p-1.5">
              <div className="grid grid-cols-3 gap-1">
                <div className="h-6 rounded-[3px] bg-white ring-1 ring-[#ded9cd]" />
                <div className="h-6 rounded-[3px] bg-white ring-1 ring-[#ded9cd]" />
                <div className="h-6 rounded-[3px] bg-white ring-1 ring-[#ded9cd]" />
                <div className="h-6 rounded-[3px] bg-[#eae6dd]" />
                <div className="h-6 rounded-[3px] bg-[#eae6dd]" />
                <div className="h-6 rounded-[3px] bg-[#eae6dd]" />
              </div>
            </div>
          </div>
        </div>
        {/* Right half: Dark */}
        <div className="absolute inset-y-0 right-0 w-1/2 overflow-hidden bg-[#14161d]">
          <div className="flex h-full w-[200%] -translate-x-1/2">
            <div className="w-[28%] border-r border-[#2d3242] bg-[#161922] p-1.5" />
            <div className="flex-1 p-1.5">
              <div className="grid grid-cols-3 gap-1">
                <div className="h-6 rounded-[3px] bg-[#1b1e27] ring-1 ring-[#2d3242]" />
                <div className="h-6 rounded-[3px] bg-[#1b1e27] ring-1 ring-[#2d3242]" />
                <div className="h-6 rounded-[3px] bg-[#252a38] ring-1 ring-[#e06a92]/40" />
                <div className="h-6 rounded-[3px] bg-[#232734]" />
                <div className="h-6 rounded-[3px] bg-[#232734]" />
                <div className="h-6 rounded-[3px] bg-[#232734]" />
              </div>
            </div>
          </div>
        </div>
        <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-[var(--border-strong)]/60" />
      </div>
    )
  }

  const isDark = variant === 'dark'
  return (
    <div
      className={cn(
        'flex h-[76px] w-full overflow-hidden rounded-[7px] border',
        isDark ? 'border-[#2d3242] bg-[#14161d]' : 'border-[#ded9cd] bg-[#f4f2ec]'
      )}
    >
      <div
        className={cn(
          'flex w-[30%] flex-col justify-between border-r p-1.5',
          isDark ? 'border-[#2d3242] bg-[#161922]' : 'border-[#ded9cd] bg-[#eeebe3]'
        )}
      >
        <div className="space-y-1.5">
          <div className={cn('h-2.5 w-full rounded-[3px]', isDark ? 'bg-[#252a38]' : 'bg-white shadow-xs')} />
          <div className="space-y-1 px-0.5">
            <div className={cn('h-1.5 w-4/5 rounded-full', isDark ? 'bg-[#e06a92]/80' : 'bg-[#c94b75]/75')} />
            <div className={cn('h-1.5 w-3/5 rounded-full', isDark ? 'bg-[#434a61]' : 'bg-[#c4bdb0]/75')} />
            <div className={cn('h-1.5 w-2/3 rounded-full', isDark ? 'bg-[#434a61]/70' : 'bg-[#c4bdb0]/55')} />
          </div>
        </div>
        <div className={cn('h-2 w-full rounded-[3px]', isDark ? 'bg-[#232734]' : 'bg-white/75')} />
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-1.5">
        <div className="flex items-center justify-between">
          <div className={cn('h-2 w-10 rounded-full', isDark ? 'bg-[#2c3142]' : 'bg-[#ded9cd]')} />
          <div className={cn('h-2 w-6 rounded-full', isDark ? 'bg-[#2c3142]' : 'bg-[#ded9cd]')} />
        </div>
        <div className="grid flex-1 grid-cols-3 gap-1">
          <div
            className={cn(
              'rounded-[3px] ring-1',
              isDark ? 'bg-[#1b1e27] ring-[#e06a92]/50' : 'bg-white ring-[#c94b75]/40'
            )}
          />
          <div className={cn('rounded-[3px]', isDark ? 'bg-[#1b1e27]' : 'bg-white')} />
          <div className={cn('rounded-[3px]', isDark ? 'bg-[#232734]' : 'bg-[#eae6dd]')} />
          <div className={cn('rounded-[3px]', isDark ? 'bg-[#232734]' : 'bg-[#eae6dd]')} />
          <div className={cn('rounded-[3px]', isDark ? 'bg-[#1b1e27]' : 'bg-white')} />
          <div className={cn('rounded-[3px]', isDark ? 'bg-[#1b1e27]' : 'bg-white')} />
        </div>
      </div>
    </div>
  )
}

interface SettingsDialogProps {
  open: boolean
  initialTab?: SettingsTab
  onOpenChange: (open: boolean) => void
  theme: ThemePreference
  onThemeChange: (theme: ThemePreference) => void
  layout: GalleryLayout
  onLayoutChange: (layout: GalleryLayout) => void
  columns: number
  onColumnsChange: (columns: number) => void
  sortMode: SortMode
  onSortChange: (mode: SortMode) => void
  chainDeleteLowQuality: boolean
  onChainDeleteLowQualityChange: (enabled: boolean) => void
  onResetPreferences: () => void
  lan?: LanShareController
}

export const SettingsDialog: React.FC<SettingsDialogProps> = ({
  open,
  initialTab,
  onOpenChange,
  theme,
  onThemeChange,
  layout,
  onLayoutChange,
  columns,
  onColumnsChange,
  sortMode,
  onSortChange,
  chainDeleteLowQuality,
  onChainDeleteLowQualityChange,
  onResetPreferences,
  lan,
}) => {
  const update = useAppUpdate()
  const metadata = useNikkiMetadata()
  const [tab, setTab] = useState<SettingsTab>(initialTab ?? 'general')

  useEffect(() => {
    if (open && initialTab) {
      setTab(initialTab)
    }
  }, [open, initialTab])
  const [appMeta, setAppMeta] = useState<{ name: string; version: string }>({
    name: 'Momoria',
    version: '—',
  })
  const [cacheStats, setCacheStats] = useState<ThumbnailCacheStats | null>(null)
  const [cacheLoading, setCacheLoading] = useState(false)
  const [cacheClearing, setCacheClearing] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    void Promise.all([getName(), getVersion()])
      .then(([name, version]) => {
        if (!cancelled) setAppMeta({ name, version })
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [open])

  const loadCacheStats = useCallback(async () => {
    setCacheLoading(true)
    try {
      const stats = await getThumbnailCacheStats()
      setCacheStats(stats)
    } catch (error) {
      toast.error(`读取缓存信息失败: ${String(error)}`)
    } finally {
      setCacheLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open || tab !== 'cache') return
    void loadCacheStats()
  }, [open, tab, loadCacheStats])

  const reloadMetadata = metadata.reload
  useEffect(() => {
    if (!open || tab !== 'update') return
    void reloadMetadata()
  }, [open, tab, reloadMetadata])

  const refreshLanInfo = lan?.refreshServerInfo
  useEffect(() => {
    if (!open || tab !== 'lan' || !refreshLanInfo) return
    void refreshLanInfo()
  }, [open, tab, refreshLanInfo])

  const handleClearCache = async () => {
    setCacheClearing(true)
    try {
      const result = await clearThumbnailCache()
      clearHistogramCache()
      if (result.removedFiles > 0) {
        toast.success(`已清理 ${result.removedFiles} 个缓存文件，释放 ${formatFileSize(result.freedBytes)}`)
      } else {
        toast.info('当前没有可清理的缓存')
      }
      await loadCacheStats()
    } catch (error) {
      toast.error(`清理缓存失败: ${String(error)}`)
    } finally {
      setCacheClearing(false)
    }
  }

  const handleOpenCacheDir = async () => {
    if (!cacheStats?.exists) return
    try {
      await revealInExplorer(cacheStats.cacheDir)
    } catch (error) {
      toast.error(`打开缓存目录失败: ${String(error)}`)
    }
  }

  const openExternal = async (href: string) => {
    try {
      await openUrl(href)
    } catch {
      toast.error('打开链接失败')
    }
  }

  const activeTabIndex = Math.max(
    0,
    SETTINGS_TABS.findIndex((item) => item.id === tab)
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] w-[90vw] max-w-[880px] gap-0 overflow-hidden rounded-[12px] p-0">
        <div className="flex h-[min(620px,84vh)] overflow-hidden">
          {/* Left Settings Navigation */}
          <aside className="flex w-[216px] shrink-0 flex-col border-r border-[var(--border-line)] bg-[var(--bg-sidebar)] p-3.5 select-none">
            <div className="px-2.5 pt-1 pb-3.5">
              <DialogTitle className="text-[15px] font-semibold text-[var(--ink-1)]">设置</DialogTitle>
              <DialogDescription className="sr-only">应用设置与关于</DialogDescription>
            </div>

            <nav className="relative space-y-1">
              <div
                aria-hidden="true"
                style={{
                  transform: `translate3d(0, ${activeTabIndex * 40}px, 0)`,
                }}
                className="pointer-events-none absolute top-0 right-0 left-0 z-0 h-[36px] rounded-[7px] bg-[var(--bg-sidebar-active)] shadow-[0_1px_2px_rgba(30,29,27,0.07)] ring-1 ring-black/[0.04] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.4)] dark:ring-white/[0.07]"
              />

              {SETTINGS_TABS.map((item) => {
                const Icon = item.icon
                const active = tab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={cn(
                      'group relative z-10 flex h-[36px] w-full cursor-pointer items-center gap-2.5 rounded-[7px] px-2.5 text-[13px] font-normal transition-colors duration-150',
                      active
                        ? 'text-[var(--ink-1)]'
                        : 'text-[var(--ink-2)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-1)]'
                    )}
                  >
                    <Icon
                      className={cn(
                        'h-[15px] w-[15px] shrink-0 transition-colors duration-150',
                        active ? 'text-[var(--accent)]' : 'text-[var(--ink-3)] group-hover:text-[var(--ink-2)]'
                      )}
                    />
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </nav>
          </aside>

          {/* Right Settings Content */}
          <div className="flex-1 overflow-y-auto px-8 py-7">
            {tab === 'general' ? (
              <div className="space-y-6">
                {/* Appearance */}
                <section className="space-y-2.5">
                  <h3 className="px-0.5 text-[11.5px] font-medium text-[var(--ink-3)]">外观</h3>

                  <div className="grid grid-cols-3 gap-3">
                    {THEME_OPTIONS.map((opt) => {
                      const Icon = opt.icon
                      const active = theme === opt.value
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={(event) => {
                            if (active) return
                            const rect = event.currentTarget.getBoundingClientRect()
                            runThemeTransition(
                              {
                                x: rect.left + rect.width / 2,
                                y: rect.top + rect.height / 2,
                              },
                              () => onThemeChange(opt.value)
                            )
                          }}
                          className={cn(
                            'group flex cursor-pointer flex-col gap-2.5 rounded-[10px] border p-2.5 text-left transition-all duration-150',
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]/45 ring-2 ring-[var(--accent)]/15'
                              : 'border-[var(--border-line)] bg-[var(--bg-app)]/40 hover:border-[var(--border-strong)] hover:bg-[var(--bg-app)]/80'
                          )}
                        >
                          <ThemeMiniPreview variant={opt.value} />

                          <div className="flex items-center justify-between gap-2 px-0.5">
                            <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-normal text-[var(--ink-1)]">
                              <Icon
                                className={cn(
                                  'h-3.5 w-3.5 shrink-0',
                                  active ? 'text-[var(--accent)]' : 'text-[var(--ink-3)]'
                                )}
                              />
                              <span className="truncate">{opt.label}</span>
                            </span>
                            <span
                              className={cn(
                                'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors',
                                active
                                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                  : 'border-[var(--border-strong)]/60 bg-transparent text-transparent'
                              )}
                            >
                              <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                            </span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </section>

                {/* Browsing Preferences */}
                <section className="space-y-2.5">
                  <h3 className="px-0.5 text-[11.5px] font-medium text-[var(--ink-3)]">浏览</h3>

                  <div className="divide-y divide-[var(--border-line)] rounded-[10px] border border-[var(--border-line)] bg-[var(--bg-app)]/40">
                    {/* Layout */}
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <span className="text-[13px] text-[var(--ink-1)]">视图模式</span>
                      <div className="inline-flex items-center rounded-[7px] border border-[var(--border-line)] bg-[var(--bg-panel)] p-0.5">
                        <button
                          type="button"
                          onClick={() => onLayoutChange('masonry')}
                          className={cn(
                            'flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 text-xs font-normal transition-colors',
                            layout === 'masonry'
                              ? 'bg-[var(--bg-subtle)] text-[var(--ink-1)]'
                              : 'text-[var(--ink-2)] hover:text-[var(--ink-1)]'
                          )}
                        >
                          <Columns3
                            className={cn(
                              'h-3.5 w-3.5',
                              layout === 'masonry' ? 'text-[var(--accent)]' : 'text-[var(--ink-3)]'
                            )}
                          />
                          <span>瀑布流</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onLayoutChange('grid')}
                          className={cn(
                            'flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 text-xs font-normal transition-colors',
                            layout === 'grid'
                              ? 'bg-[var(--bg-subtle)] text-[var(--ink-1)]'
                              : 'text-[var(--ink-2)] hover:text-[var(--ink-1)]'
                          )}
                        >
                          <LayoutGrid
                            className={cn(
                              'h-3.5 w-3.5',
                              layout === 'grid' ? 'text-[var(--accent)]' : 'text-[var(--ink-3)]'
                            )}
                          />
                          <span>整齐网格</span>
                        </button>
                      </div>
                    </div>

                    {/* Columns */}
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <span className="text-[13px] text-[var(--ink-1)]">每行列数</span>
                      <div className="inline-flex items-center rounded-[7px] border border-[var(--border-line)] bg-[var(--bg-panel)] p-0.5">
                        {COLUMN_OPTIONS.map((count) => {
                          const active = columns === count
                          return (
                            <button
                              key={count}
                              type="button"
                              onClick={() => onColumnsChange(count)}
                              className={cn(
                                'flex h-7 w-8 cursor-pointer items-center justify-center rounded-[5px] font-mono text-xs tabular-nums transition-colors',
                                active
                                  ? 'bg-[var(--bg-subtle)] text-[var(--ink-1)]'
                                  : 'text-[var(--ink-3)] hover:text-[var(--ink-1)]'
                              )}
                            >
                              {count}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    {/* Sort Mode */}
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <span className="text-[13px] text-[var(--ink-1)]">排序方式</span>
                      <Select value={sortMode} onValueChange={(v) => onSortChange(v as SortMode)}>
                        <SelectTrigger className="h-8 w-[140px] bg-[var(--bg-panel)] text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent align="end">
                          {SORT_OPTIONS.map((item) => (
                            <SelectItem key={item.value} value={item.value}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </section>

                {/* Album Operations */}
                <section className="space-y-2.5">
                  <h3 className="px-0.5 text-[11.5px] font-medium text-[var(--ink-3)]">相册操作</h3>

                  <div className="divide-y divide-[var(--border-line)] rounded-[10px] border border-[var(--border-line)] bg-[var(--bg-app)]/40">
                    {/* Chain delete low quality */}
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <div className="min-w-0">
                        <div className="text-[13px] text-[var(--ink-1)]">联动清理缩略图</div>
                        <p className="mt-0.5 text-[11px] text-[var(--ink-3)]">
                          删除暖暖相册高清照片时，同步移出对应的低清缩略图
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={chainDeleteLowQuality}
                        aria-label="联动清理缩略图"
                        onClick={() => onChainDeleteLowQualityChange(!chainDeleteLowQuality)}
                        className={cn(
                          'relative inline-flex h-[22px] w-[38px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200',
                          chainDeleteLowQuality ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]/70'
                        )}
                      >
                        <span
                          className={cn(
                            'pointer-events-none block h-[18px] w-[18px] rounded-full bg-white shadow-xs transition-transform duration-200',
                            chainDeleteLowQuality ? 'translate-x-[18px]' : 'translate-x-[2px]'
                          )}
                        />
                      </button>
                    </div>

                    {/* Reset preferences */}
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <div className="min-w-0">
                        <div className="text-[13px] text-[var(--ink-1)]">恢复默认设置</div>
                        <p className="mt-0.5 text-[11px] text-[var(--ink-3)]">
                          重置外观与浏览偏好，保留账号昵称和自定义头像
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={(event) => {
                          const rect = event.currentTarget.getBoundingClientRect()
                          runThemeTransition(
                            {
                              x: rect.left + rect.width / 2,
                              y: rect.top + rect.height / 2,
                            },
                            onResetPreferences
                          )
                        }}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>恢复默认</span>
                      </Button>
                    </div>
                  </div>
                </section>
              </div>
            ) : tab === 'lan' && lan ? (
              <LanSettingsPanel lan={lan} />
            ) : tab === 'cache' ? (
              <div className="space-y-6">
                {/* Storage Usage */}
                <section className="space-y-2.5">
                  <h3 className="px-0.5 text-[11.5px] font-medium text-[var(--ink-3)]">存储占用</h3>

                  <div className="divide-y divide-[var(--border-line)] rounded-[10px] border border-[var(--border-line)] bg-[var(--bg-app)]/40">
                    <div className="flex items-center justify-between gap-4 px-4 py-4">
                      <div className="min-w-0">
                        <div className="text-[12px] text-[var(--ink-3)]">缩略图缓存</div>
                        <div className="mt-1 flex items-baseline gap-2.5">
                          <span className="font-mono text-[24px] leading-none font-semibold tracking-tight text-[var(--ink-1)] tabular-nums">
                            {cacheStats ? formatFileSize(cacheStats.totalBytes) : cacheLoading ? '计算中…' : '—'}
                          </span>
                          {cacheStats && (
                            <span className="font-mono text-xs text-[var(--ink-3)] tabular-nums">
                              {cacheStats.fileCount.toLocaleString()} 个文件
                            </span>
                          )}
                        </div>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={cacheLoading || cacheClearing}
                        onClick={() => void loadCacheStats()}
                      >
                        <RefreshCw className={cn('h-3.5 w-3.5', cacheLoading && 'animate-spin')} />
                        <span>刷新统计</span>
                      </Button>
                    </div>

                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] text-[var(--ink-1)]">缓存位置</div>
                        <p
                          className="mt-0.5 truncate font-mono text-[11px] text-[var(--ink-3)]"
                          title={cacheStats?.cacheDir}
                        >
                          {cacheStats?.cacheDir ?? '—'}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={!cacheStats?.exists || cacheLoading || cacheClearing}
                        onClick={() => void handleOpenCacheDir()}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        <span>打开目录</span>
                      </Button>
                    </div>
                  </div>
                </section>

                {/* Cache Management */}
                <section className="space-y-2.5">
                  <h3 className="px-0.5 text-[11.5px] font-medium text-[var(--ink-3)]">缓存管理</h3>

                  <div className="divide-y divide-[var(--border-line)] rounded-[10px] border border-[var(--border-line)] bg-[var(--bg-app)]/40">
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <div className="min-w-0">
                        <div className="text-[13px] text-[var(--ink-1)]">清理缩略图缓存</div>
                        <p className="mt-0.5 text-[11px] text-[var(--ink-3)]">
                          删除本地生成的缩略图文件，不会影响游戏原始照片；下次浏览时会自动重新生成
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        disabled={cacheClearing || cacheLoading || !cacheStats || cacheStats.fileCount === 0}
                        onClick={() => void handleClearCache()}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{cacheClearing ? '清理中…' : '清理缓存'}</span>
                      </Button>
                    </div>
                  </div>
                </section>
              </div>
            ) : tab === 'update' ? (
              <div className="space-y-6">
                <section className="space-y-2.5">
                  <h3 className="px-0.5 text-[11.5px] font-medium text-[var(--ink-3)]">版本信息</h3>
                  <div className="divide-y divide-[var(--border-line)] rounded-[10px] border border-[var(--border-line)] bg-[var(--bg-app)]/40">
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <div>
                        <div className="text-[13px] text-[var(--ink-1)]">当前版本 {appMeta.version}</div>
                        <p className="mt-0.5 text-[11px] text-[var(--ink-3)]">{update.description}</p>
                      </div>
                      <span role="status" className="text-xs text-[var(--ink-2)]">
                        {update.summary}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <div className="text-[13px] text-[var(--ink-1)]">检查更新</div>
                      <Button
                        type="button"
                        size="sm"
                        variant={update.available ? 'primary' : 'secondary'}
                        disabled={update.disabled}
                        onClick={() => void update.run()}
                      >
                        {update.busy ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : update.available ? (
                          <Download className="size-3.5" />
                        ) : (
                          <RefreshCw className="size-3.5" />
                        )}
                        {update.actionLabel}
                      </Button>
                    </div>
                  </div>
                </section>

                <section className="space-y-2.5">
                  <h3 className="px-0.5 text-[11.5px] font-medium text-[var(--ink-3)]">游戏数据规则</h3>
                  <div className="divide-y divide-[var(--border-line)] rounded-[10px] border border-[var(--border-line)] bg-[var(--bg-app)]/40">
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <div>
                        <div className="text-[13px] text-[var(--ink-1)]">
                          规则版本 {metadata.snapshot?.dataVersion ?? '—'}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--ink-3)]">
                          {metadata.snapshot
                            ? `已收录 ${metadata.snapshot.albumCount} 个相册目录 · ${metadata.snapshot.filterCount} 款滤镜 · ${metadata.snapshot.lightCount} 种打光，支持免重装热更新`
                            : '包含游戏相册目录、滤镜打光天气字典及服饰映射规则'}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs text-[var(--ink-2)]">
                        {formatMetadataSource(metadata.snapshot?.source)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <div className="min-w-0">
                        <div className="text-[13px] text-[var(--ink-1)]">同步最新规则</div>
                        {metadata.lastMessage && (
                          <p className="mt-0.5 truncate text-[11px] text-[var(--ink-3)]">{metadata.lastMessage}</p>
                        )}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={metadata.refreshing}
                        onClick={() => void metadata.refresh()}
                      >
                        {metadata.refreshing ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="size-3.5" />
                        )}
                        {metadata.refreshing ? '同步中…' : '同步规则'}
                      </Button>
                    </div>
                  </div>
                </section>
              </div>
            ) : (
              <div className="flex h-full flex-col justify-between gap-5">
                <div className="space-y-5">
                  {/* Centered Native About Header */}
                  <div className="flex flex-col items-center pt-4 text-center">
                    <img
                      src="/logo.png"
                      alt={appMeta.name}
                      draggable={false}
                      className="h-[84px] w-[84px] rounded-[20px] bg-white object-cover shadow-[0_6px_20px_-6px_rgba(30,29,27,0.16)] ring-1 ring-black/[0.06] dark:shadow-[0_10px_28px_-6px_rgba(0,0,0,0.55)] dark:ring-white/10"
                    />
                    <h2 className="mt-3.5 text-[21px] font-semibold tracking-tight text-[var(--ink-1)]">
                      {appMeta.name}
                    </h2>
                    <div className="mt-0.5 font-mono text-xs text-[var(--ink-3)]">v{appMeta.version}</div>
                    <p className="mt-2 text-xs tracking-wide text-[var(--ink-2)]">Every Moment, Momo Remembers.</p>
                  </div>

                  {/* Links Group */}
                  <div className="divide-y divide-[var(--border-line)] overflow-hidden rounded-[10px] border border-[var(--border-line)] bg-[var(--bg-app)]/35">
                    {ABOUT_LINKS.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => void openExternal(item.href)}
                        className="group flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-subtle)]/75"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] border border-[var(--border-line)] bg-[var(--bg-panel)] text-[var(--ink-2)] transition-colors group-hover:text-[var(--ink-1)]">
                            {item.key === 'repo' ? (
                              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                                <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
                              </svg>
                            ) : item.key === 'releases' ? (
                              <Tag className="h-3.5 w-3.5" />
                            ) : (
                              <MessageSquare className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-medium text-[var(--ink-1)]">{item.label}</div>
                            <div className="mt-0.5 truncate text-[11px] text-[var(--ink-3)]">{item.desc}</div>
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--ink-3)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--ink-2)]" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1 text-center text-[11px] leading-relaxed text-[var(--ink-3)]">
                  <p>
                    基于{' '}
                    <button
                      type="button"
                      onClick={() => void openExternal(`${GITHUB_REPO_URL}/blob/main/LICENSE`)}
                      className="cursor-pointer text-[var(--ink-2)] underline-offset-4 transition-colors hover:text-[var(--ink-1)] hover:underline"
                    >
                      AGPL-3.0
                    </button>{' '}
                    协议开源
                  </p>
                  <p>
                    Momoria 是一款非官方第三方开源工具，与叠纸游戏（Papergames / Infold
                    Games）无任何关联。《无限暖暖》相关商标及游戏内容版权均归原权利人所有。
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
