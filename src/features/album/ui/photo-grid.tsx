import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  Archive,
  Check,
  CheckSquare,
  Copy,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  ImageOff,
  Layers,
  Maximize2,
  Monitor,
  QrCode,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Trash2,
  UserCircle2,
} from 'lucide-react'
import { toAssetUrl, toThumbUrl } from '@/features/album/api/album-api'
import { formatFileSize, formatTimestamp } from '@/shared/lib/nikki-dict'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/shared/ui/context-menu'
import { Tooltip } from '@/shared/ui/tooltip'
import type { PhotoItem } from '@/types/app-bindings'

export type GalleryLayout = 'masonry' | 'grid'

export interface PhotoContextActions {
  canBackup: boolean
  isBackupAlbum: boolean
  isRecycleBin: boolean
  canSetAvatar: boolean
  onExport: (photo: PhotoItem, useBatch: boolean) => void
  onSharePhoto: (photo: PhotoItem) => void
  onBackup: (photo: PhotoItem, useBatch: boolean) => void
  onRestore: (photo: PhotoItem, useBatch: boolean) => void
  onRecycle: (photo: PhotoItem, useBatch: boolean) => void
  onRestoreRecycled: (photo: PhotoItem, useBatch: boolean) => void
  onDeletePermanently: (photo: PhotoItem, useBatch: boolean) => void
  onSetAsAvatar: (photo: PhotoItem) => void
  onSetWallpaper: (photo: PhotoItem) => void
  onReveal: (path: string) => void
  onCopyText: (text: string, label: string) => void
}

interface PhotoGridProps {
  photos: PhotoItem[]
  loading: boolean
  hasWorkspace: boolean
  albumName?: string | null
  columns: number
  layout: GalleryLayout
  selectedId: string | null
  batchMode: boolean
  checkedIds: Set<string>
  contextActions: PhotoContextActions
  onSelectPhoto: (photo: PhotoItem) => void
  onBackgroundClick?: () => void
  onOpenLightboxAt: (photo: PhotoItem) => void
  onToggleCheck: (photo: PhotoItem) => void
  onAutoDiscover: () => void
  onPickFolder: () => void
}

const GRID_COL_CLASS: Record<number, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
}

const SKELETON_RATIOS = [0.75, 1.5, 0.68, 1.33, 1.6, 0.72, 1.45, 0.8, 1.5, 0.7, 1.33, 0.78]
const GAP = 10
const GRID_ASPECT_RATIO = 16 / 10

function photoAspectRatio(photo: PhotoItem): number {
  if (photo.width > 0 && photo.height > 0) {
    return photo.width / photo.height
  }
  return GRID_ASPECT_RATIO
}

interface PhotoTileProps {
  photo: PhotoItem
  orderIndex: number
  isSelected: boolean
  isChecked: boolean
  checkedCount: number
  batchMode: boolean
  contextActions: PhotoContextActions
  onSelectPhoto: (photo: PhotoItem) => void
  onOpenLightboxAt: (photo: PhotoItem) => void
  onToggleCheck: (photo: PhotoItem) => void
}

const PhotoTile: React.FC<PhotoTileProps> = React.memo(
  ({
    photo,
    orderIndex,
    isSelected,
    isChecked,
    checkedCount,
    batchMode,
    contextActions,
    onSelectPhoto,
    onOpenLightboxAt,
    onToggleCheck,
  }) => {
    const thumbSrc = toThumbUrl(photo)
    const assetSrc = toAssetUrl(photo.path)
    const imgRef = useRef<HTMLImageElement | null>(null)
    const [loaded, setLoaded] = useState(false)
    const [useOriginalFallback, setUseOriginalFallback] = useState(false)

    const imgSrc = useOriginalFallback ? assetSrc : thumbSrc

    useEffect(() => {
      setUseOriginalFallback(false)
      if (photo.isVideo) {
        setLoaded(true)
        return
      }
      const el = imgRef.current
      if (el && el.complete && el.naturalWidth > 0) {
        setLoaded(true)
      } else {
        setLoaded(false)
      }
    }, [thumbSrc, photo.isVideo])

    const revealDelay = `${Math.min(orderIndex, 12) * 18}ms`
    const useBatch = isChecked && checkedCount > 1
    const countSuffix = useBatch ? ` (${checkedCount} 张)` : ''

    return (
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            onClick={(e) => {
              e.stopPropagation()
              if (batchMode) onToggleCheck(photo)
              else onOpenLightboxAt(photo)
            }}
            className={cn(
              'group relative h-full w-full cursor-pointer overflow-hidden rounded-[6px] border bg-[var(--bg-subtle)] transition-colors',
              isSelected || isChecked
                ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]'
                : 'border-[var(--border-line)] hover:border-[var(--border-strong)]'
            )}
          >
            {/* Subtle shimmer placeholder while image decodes */}
            {!loaded && !photo.isVideo && <div className="photo-skeleton absolute inset-0" />}

            {photo.isVideo ? (
              <video src={assetSrc} muted preload="metadata" className="h-full w-full object-cover" />
            ) : (
              <img
                ref={imgRef}
                src={imgSrc}
                alt={photo.name}
                loading="lazy"
                decoding="async"
                onLoad={() => setLoaded(true)}
                onError={() => {
                  if (!useOriginalFallback && assetSrc !== thumbSrc) {
                    setUseOriginalFallback(true)
                  } else {
                    setLoaded(true)
                  }
                }}
                style={loaded ? { animationDelay: revealDelay } : undefined}
                className={cn(
                  'block h-full w-full object-cover will-change-[opacity,transform]',
                  loaded ? 'animate-photo-reveal' : 'opacity-0'
                )}
              />
            )}

            {photo.isVideo && (
              <div className="absolute top-2 left-2 flex items-center gap-1 rounded-[4px] bg-black/75 px-1.5 py-0.5 text-[10px] text-white">
                <Film className="h-2.5 w-2.5" />
                <span>视频</span>
              </div>
            )}

            {!photo.isVideo && contextActions.isRecycleBin && photo.thumbnailPath && (
              <Tooltip content="已联动移入配对低清图，恢复或彻底删除时会同步处理" side="bottom">
                <span className="absolute top-2 left-2 flex items-center gap-1 rounded-[4px] bg-black/70 px-1.5 py-0.5 text-[10px] text-white/95 backdrop-blur-[2px]">
                  <Layers className="h-2.5 w-2.5" />
                  <span>含缩略图</span>
                </span>
              </Tooltip>
            )}

            {/* Top-right compact selection toggle */}
            <div className="absolute top-2 right-2 flex items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onToggleCheck(photo)
                }}
                title="选择"
                className={cn(
                  'flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-opacity',
                  isChecked
                    ? 'bg-[var(--accent)] text-white opacity-100'
                    : batchMode
                      ? 'border border-white/75 bg-black/55 text-transparent opacity-100'
                      : 'border border-white/65 bg-black/55 text-transparent opacity-0 group-hover:opacity-100'
                )}
              >
                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
              </button>
            </div>

            {/* Bottom concise hover metadata */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-2.5 py-1.5 text-white opacity-0 transition-opacity group-hover:opacity-100">
              <div className="min-w-0">
                <div className="truncate text-[11px]">{photo.name}</div>
                <div className="font-mono text-[10px] text-white/75">{formatTimestamp(photo.modifiedMs)}</div>
              </div>
              <span className="shrink-0 font-mono text-[10px] text-white/85">{formatFileSize(photo.size)}</span>
            </div>
          </div>
        </ContextMenuTrigger>

        <ContextMenuContent onClick={(e) => e.stopPropagation()}>
          {useBatch ? (
            <ContextMenuLabel>已选 {checkedCount} 张照片</ContextMenuLabel>
          ) : (
            <>
              <ContextMenuItem onSelect={() => onSelectPhoto(photo)}>
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--ink-2)]" />
                <span>查看详情与参数</span>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => onOpenLightboxAt(photo)}>
                <Maximize2 className="h-3.5 w-3.5 text-[var(--ink-2)]" />
                <span>全屏查看大图</span>
              </ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}

          <ContextMenuItem onSelect={() => contextActions.onExport(photo, useBatch)}>
            <Download className="h-3.5 w-3.5 text-[var(--ink-2)]" />
            <span>导出原图{countSuffix}</span>
          </ContextMenuItem>

          {!photo.isVideo && (
            <ContextMenuItem onSelect={() => contextActions.onSharePhoto(photo)}>
              <QrCode className="h-3.5 w-3.5 text-[var(--ink-2)]" />
              <span>扫码分享照片</span>
            </ContextMenuItem>
          )}

          {!useBatch && (
            <>
              <ContextMenuItem onSelect={() => contextActions.onReveal(photo.path)}>
                <ExternalLink className="h-3.5 w-3.5 text-[var(--ink-2)]" />
                <span>打开所在目录</span>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => contextActions.onCopyText(photo.path, '路径')}>
                <Copy className="h-3.5 w-3.5 text-[var(--ink-2)]" />
                <span>复制文件路径</span>
              </ContextMenuItem>
              {!photo.isVideo && (
                <ContextMenuItem onSelect={() => contextActions.onSetWallpaper(photo)}>
                  <Monitor className="h-3.5 w-3.5 text-[var(--ink-2)]" />
                  <span>设为电脑壁纸</span>
                </ContextMenuItem>
              )}
              {contextActions.canSetAvatar && !photo.isVideo && (
                <ContextMenuItem onSelect={() => contextActions.onSetAsAvatar(photo)}>
                  <UserCircle2 className="h-3.5 w-3.5 text-[var(--ink-2)]" />
                  <span>设为当前账号头像</span>
                </ContextMenuItem>
              )}
            </>
          )}

          <ContextMenuItem onSelect={() => onToggleCheck(photo)}>
            {isChecked ? (
              <>
                <Square className="h-3.5 w-3.5 text-[var(--ink-2)]" />
                <span>取消选中</span>
              </>
            ) : (
              <>
                <CheckSquare className="h-3.5 w-3.5 text-[var(--ink-2)]" />
                <span>选中此照片</span>
              </>
            )}
          </ContextMenuItem>

          <ContextMenuSeparator />

          {contextActions.isRecycleBin ? (
            <>
              <ContextMenuItem onSelect={() => contextActions.onRestoreRecycled(photo, useBatch)}>
                <RotateCcw className="h-3.5 w-3.5 text-[var(--ink-2)]" />
                <span>恢复到原相册{countSuffix}</span>
              </ContextMenuItem>
              <ContextMenuItem destructive onSelect={() => contextActions.onDeletePermanently(photo, useBatch)}>
                <Trash2 className="h-3.5 w-3.5" />
                <span>彻底删除{countSuffix}</span>
              </ContextMenuItem>
            </>
          ) : (
            <>
              {contextActions.canBackup && (
                <ContextMenuItem onSelect={() => contextActions.onBackup(photo, useBatch)}>
                  <Archive className="h-3.5 w-3.5 text-[var(--ink-2)]" />
                  <span>移出备份{countSuffix}</span>
                </ContextMenuItem>
              )}
              {contextActions.isBackupAlbum && (
                <ContextMenuItem onSelect={() => contextActions.onRestore(photo, useBatch)}>
                  <RotateCcw className="h-3.5 w-3.5 text-[var(--ink-2)]" />
                  <span>恢复至相册{countSuffix}</span>
                </ContextMenuItem>
              )}
              <ContextMenuItem destructive onSelect={() => contextActions.onRecycle(photo, useBatch)}>
                <Trash2 className="h-3.5 w-3.5" />
                <span>移入回收站{countSuffix}</span>
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>
    )
  }
)
PhotoTile.displayName = 'PhotoTile'

interface VirtualPhotoCanvasProps {
  photos: PhotoItem[]
  columns: number
  layout: GalleryLayout
  selectedId: string | null
  batchMode: boolean
  checkedIds: Set<string>
  contextActions: PhotoContextActions
  onSelectPhoto: (photo: PhotoItem) => void
  onBackgroundClick?: () => void
  onOpenLightboxAt: (photo: PhotoItem) => void
  onToggleCheck: (photo: PhotoItem) => void
}

const VirtualPhotoCanvas: React.FC<VirtualPhotoCanvasProps> = ({
  photos,
  columns,
  layout,
  selectedId,
  batchMode,
  checkedIds,
  contextActions,
  onSelectPhoto,
  onBackgroundClick,
  onOpenLightboxAt,
  onToggleCheck,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const [contentWidth, setContentWidth] = useState(0)

  useEffect(() => {
    const el = contentRef.current
    if (!el) return

    const updateWidth = () => {
      setContentWidth(el.clientWidth)
    }
    updateWidth()

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) {
        setContentWidth(entry.contentRect.width)
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const colCount = Math.max(2, Math.min(6, columns))
  const effectiveWidth = contentWidth > 0 ? contentWidth : 1024
  const colWidth = Math.max(120, (effectiveWidth - GAP * (colCount - 1)) / colCount)

  const estimateSize = useCallback(
    (index: number) => {
      const photo = photos[index]
      if (!photo) return Math.round(colWidth / GRID_ASPECT_RATIO)
      const ratio = layout === 'masonry' ? photoAspectRatio(photo) : GRID_ASPECT_RATIO
      return Math.max(80, Math.round(colWidth / ratio))
    },
    [photos, layout, colWidth]
  )

  const virtualizer = useVirtualizer({
    count: photos.length,
    getScrollElement: () => scrollRef.current,
    estimateSize,
    getItemKey: (index) => photos[index]?.id ?? index,
    lanes: colCount,
    gap: GAP,
    overscan: colCount * 2,
  })

  useEffect(() => {
    virtualizer.measure()
  }, [virtualizer, colWidth, colCount, layout, photos])

  const virtualItems = virtualizer.getVirtualItems()
  const totalHeight = virtualizer.getTotalSize()
  const checkedCount = checkedIds.size

  return (
    <div ref={scrollRef} onClick={() => onBackgroundClick?.()} className="flex-1 overflow-y-auto p-3.5 pb-20">
      <div ref={contentRef} className="relative w-full" style={{ height: `${totalHeight}px` }}>
        {virtualItems.map((item) => {
          const photo = photos[item.index]
          if (!photo) return null
          const left = item.lane * (colWidth + GAP)
          return (
            <div
              key={item.key}
              style={{
                position: 'absolute',
                top: 0,
                left: `${left}px`,
                width: `${colWidth}px`,
                height: `${item.size}px`,
                transform: `translate3d(0, ${item.start}px, 0)`,
              }}
            >
              <PhotoTile
                photo={photo}
                orderIndex={item.index}
                isSelected={selectedId === photo.id}
                isChecked={checkedIds.has(photo.id)}
                checkedCount={checkedCount}
                batchMode={batchMode}
                contextActions={contextActions}
                onSelectPhoto={onSelectPhoto}
                onOpenLightboxAt={onOpenLightboxAt}
                onToggleCheck={onToggleCheck}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}

export const PhotoGrid: React.FC<PhotoGridProps> = ({
  photos,
  loading,
  hasWorkspace,
  columns,
  layout,
  selectedId,
  batchMode,
  checkedIds,
  contextActions,
  onSelectPhoto,
  onBackgroundClick,
  onOpenLightboxAt,
  onToggleCheck,
  onAutoDiscover,
  onPickFolder,
}) => {
  if (loading) {
    const colCount = Math.max(2, Math.min(6, columns))
    return (
      <div className="flex-1 overflow-hidden p-3.5">
        {layout === 'masonry' ? (
          <div className="flex items-start gap-2.5">
            {Array.from({ length: colCount }).map((_, colIdx) => (
              <div key={colIdx} className="flex min-w-0 flex-1 flex-col gap-2.5">
                {[0, 1, 2].map((rowIdx) => {
                  const ratio = SKELETON_RATIOS[(colIdx * 3 + rowIdx) % SKELETON_RATIOS.length]
                  return (
                    <div
                      key={rowIdx}
                      style={{ aspectRatio: `${ratio}` }}
                      className="photo-skeleton w-full rounded-[6px] border border-[var(--border-line)]"
                    />
                  )
                })}
              </div>
            ))}
          </div>
        ) : (
          <div className={cn('grid gap-2.5', GRID_COL_CLASS[columns] ?? GRID_COL_CLASS[4])}>
            {Array.from({ length: colCount * 3 }).map((_, idx) => (
              <div
                key={idx}
                className="photo-skeleton aspect-[16/10] w-full rounded-[6px] border border-[var(--border-line)]"
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  if (!hasWorkspace) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="relative w-full max-w-md rounded-lg border border-[var(--border-line)] bg-[var(--bg-panel)] p-7 text-center">
          <span className="pointer-events-none absolute -top-px -left-px h-3 w-3 rounded-tl-[2px] border-t-2 border-l-2 border-[var(--accent)]" />
          <span className="pointer-events-none absolute -top-px -right-px h-3 w-3 rounded-tr-[2px] border-t-2 border-r-2 border-[var(--accent)]" />
          <span className="pointer-events-none absolute -bottom-px -left-px h-3 w-3 rounded-bl-[2px] border-b-2 border-l-2 border-[var(--accent)]" />
          <span className="pointer-events-none absolute -right-px -bottom-px h-3 w-3 rounded-br-[2px] border-r-2 border-b-2 border-[var(--accent)]" />

          <img
            src="/logo.png"
            alt="Momoria"
            draggable={false}
            className="mx-auto mb-3.5 h-16 w-16 rounded-[15px] bg-white object-cover shadow-[0_2px_8px_rgba(30,29,27,0.08)] ring-1 ring-black/[0.06] dark:ring-white/10"
          />
          <h2 className="text-[15px] font-semibold tracking-tight text-[var(--ink-1)]">Momoria</h2>
          <p className="mt-1 text-[11px] tracking-wide text-[var(--ink-3)]">Every Moment, Momo Remembers.</p>
          <p className="mt-1.5 mb-5 text-xs leading-relaxed text-[var(--ink-2)]">「每一个瞬间，大喵都替你珍藏。」</p>

          <div className="flex items-center justify-center gap-2">
            <Button variant="primary" size="lg" onClick={onAutoDiscover}>
              <RefreshCw className="h-3.5 w-3.5" />
              自动查找
            </Button>
            <Button variant="secondary" size="lg" onClick={onPickFolder}>
              <FolderOpen className="h-3.5 w-3.5" />
              选择文件夹
            </Button>
          </div>
        </div>
      </div>
    )
  }

  if (photos.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-[var(--ink-2)]">
        <ImageOff className="h-6 w-6 text-[var(--ink-3)]" />
        <p className="text-xs">这里还没有照片</p>
      </div>
    )
  }

  return (
    <VirtualPhotoCanvas
      photos={photos}
      columns={columns}
      layout={layout}
      selectedId={selectedId}
      batchMode={batchMode}
      checkedIds={checkedIds}
      contextActions={contextActions}
      onSelectPhoto={onSelectPhoto}
      onBackgroundClick={onBackgroundClick}
      onOpenLightboxAt={onOpenLightboxAt}
      onToggleCheck={onToggleCheck}
    />
  )
}
