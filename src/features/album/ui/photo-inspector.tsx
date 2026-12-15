import React, { useEffect, useRef, useState } from 'react'
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Maximize2,
  QrCode,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react'
import { toAssetUrl, toThumbUrl } from '@/features/album/api/album-api'
import { PhotoHistogram } from '@/features/album/ui/photo-histogram'
import {
  EUREKA_ATTACHMENT_MAP,
  PHOTO_MODE_MAP,
  TASK_TYPE_MAP,
  WIND_DIRECTION_MAP,
  WIND_INTENSITY_MAP,
  formatAperture,
  formatClothState,
  formatClothType,
  formatFileSize,
  formatFilter,
  formatLight,
  formatTimestamp,
  formatWeather,
  formatWorld,
  useNikkiDictVersion,
} from '@/shared/lib/nikki-dict'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Tooltip } from '@/shared/ui/tooltip'
import type { PhotoDecryptionResult, PhotoItem } from '@/types/app-bindings'

type InspectorTab = 'camera' | 'scene' | 'raw'

interface PhotoInspectorProps {
  open: boolean
  photo: PhotoItem | null
  currentIndex: number
  totalCount: number
  decryption: PhotoDecryptionResult | null
  decrypting: boolean
  canBackup: boolean
  isBackupAlbum: boolean
  isRecycleBin: boolean
  canShareQr: boolean
  onPrev: () => void
  onNext: () => void
  onClose: () => void
  onOpenLightbox: () => void
  onExportSingle: (photo: PhotoItem) => void
  onShareSingle: (photo: PhotoItem) => void
  onBackupSingle: (photo: PhotoItem) => void
  onRestoreSingle: (photo: PhotoItem) => void
  onRecycleSingle: (photo: PhotoItem) => void
  onRestoreRecycledSingle: (photo: PhotoItem) => void
  onDeletePermanentlySingle: (photo: PhotoItem) => void
  onReveal: (path: string) => void
  onCopyText: (text: string, label: string) => void
}

/* Compact 2-column camera HUD parameter cell */
const DialCell: React.FC<{
  label: string
  value: number | null | undefined
  min?: number
  max?: number
  bipolar?: boolean
}> = ({ label, value, min = 0, max = 1, bipolar = false }) => {
  const safeVal = typeof value === 'number' && Number.isFinite(value) ? value : 0
  const clamped = Math.max(min, Math.min(max, safeVal))
  const span = max - min || 1
  const curPct = ((clamped - min) / span) * 100

  let fillLeft = 0
  let fillWidth = curPct
  if (bipolar) {
    const zeroPct = ((0 - min) / span) * 100
    fillLeft = Math.min(zeroPct, curPct)
    fillWidth = Math.abs(curPct - zeroPct)
  }

  return (
    <div className="space-y-1.5 rounded-[6px] bg-[var(--bg-app)] px-2.5 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[11px] text-[var(--ink-2)]">{label}</span>
        <span className="shrink-0 font-mono text-[11px] font-medium text-[var(--ink-1)] tabular-nums">
          {bipolar && safeVal > 0 ? `+${safeVal.toFixed(2)}` : safeVal.toFixed(2)}
        </span>
      </div>
      <div className="relative flex h-2.5 items-center">
        <div className="relative h-[3px] w-full rounded-[1px] bg-[var(--border-line)]">
          {bipolar && <div className="absolute -top-[3px] -bottom-[3px] left-1/2 w-px bg-[var(--border-strong)]" />}
          <div
            className="absolute top-0 bottom-0 bg-[var(--accent)]"
            style={{
              left: `${fillLeft}%`,
              width: `${fillWidth}%`,
            }}
          />
        </div>
        <div
          className="absolute top-1/2 h-[9px] w-[5px] -translate-x-1/2 -translate-y-1/2 rounded-[1.5px] border border-[var(--ink-1)] bg-[var(--bg-panel)]"
          style={{ left: `${curPct}%` }}
        />
      </div>
    </div>
  )
}

/* Filter / Light strength card */
const MoodCard: React.FC<{
  label: string
  name: string
  strength?: number | null
}> = ({ label, name, strength }) => {
  const pct =
    strength !== undefined && strength !== null ? Math.max(0, Math.min(100, Math.round(strength * 100))) : null
  return (
    <div className="space-y-1.5 rounded-[6px] border border-[var(--border-line)] bg-[var(--bg-app)] p-2.5">
      <div className="flex items-center justify-between text-[10.5px]">
        <span className="text-[var(--ink-3)]">{label}</span>
        {pct !== null && <span className="font-mono text-[var(--ink-2)] tabular-nums">{pct}%</span>}
      </div>
      <div className="truncate text-xs font-medium text-[var(--ink-1)]" title={name}>
        {name}
      </div>
      {pct !== null && (
        <div className="h-[3px] w-full overflow-hidden rounded-[1px] bg-[var(--border-line)]">
          <div className="h-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  )
}

const SceneTile: React.FC<{
  label: string
  value: string
  mono?: boolean
}> = ({ label, value, mono }) => (
  <div className="rounded-[6px] border border-[var(--border-line)] bg-[var(--bg-app)] px-2.5 py-2">
    <div className="text-[10px] text-[var(--ink-3)]">{label}</div>
    <div className={cn('mt-0.5 truncate text-xs text-[var(--ink-1)]', mono && 'font-mono text-[11px]')} title={value}>
      {value}
    </div>
  </div>
)

export const PhotoInspector: React.FC<PhotoInspectorProps> = ({
  open,
  photo,
  currentIndex,
  totalCount,
  decryption,
  decrypting,
  canBackup,
  isBackupAlbum,
  isRecycleBin,
  canShareQr,
  onPrev,
  onNext,
  onClose,
  onOpenLightbox,
  onExportSingle,
  onShareSingle,
  onBackupSingle,
  onRestoreSingle,
  onRecycleSingle,
  onRestoreRecycledSingle,
  onDeletePermanentlySingle,
  onReveal,
  onCopyText,
}) => {
  useNikkiDictVersion()
  const [renderedPhoto, setRenderedPhoto] = useState<PhotoItem | null>(photo)
  const [renderedIndex, setRenderedIndex] = useState(currentIndex)
  const [renderedDecryption, setRenderedDecryption] = useState<PhotoDecryptionResult | null>(decryption)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (open && photo) {
      setRenderedPhoto(photo)
      setRenderedIndex(currentIndex)
      setRenderedDecryption(decryption)
    }
  }, [open, photo, currentIndex, decryption])

  useEffect(() => {
    if (open && photo) {
      let raf2 = 0
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setVisible(true))
      })
      return () => {
        cancelAnimationFrame(raf1)
        cancelAnimationFrame(raf2)
      }
    }
    setVisible(false)
    const timer = window.setTimeout(() => {
      setRenderedPhoto(null)
    }, 280)
    return () => window.clearTimeout(timer)
  }, [open, photo])

  const activePhoto = open && photo ? photo : renderedPhoto
  const activeIndex = open && photo ? currentIndex : renderedIndex
  const activeDecryption = open && photo ? decryption : renderedDecryption

  const videoSrc = activePhoto ? toAssetUrl(activePhoto.path) : ''
  const thumbSrc = activePhoto ? toThumbUrl(activePhoto) : ''
  const previewRef = useRef<HTMLImageElement | null>(null)
  const [previewLoaded, setPreviewLoaded] = useState(false)
  const [useOriginalFallback, setUseOriginalFallback] = useState(false)
  const [tab, setTab] = useState<InspectorTab>('camera')

  const previewSrc = useOriginalFallback ? videoSrc : thumbSrc

  useEffect(() => {
    setUseOriginalFallback(false)
    if (!activePhoto || activePhoto.isVideo) {
      setPreviewLoaded(true)
      return
    }
    const el = previewRef.current
    if (el && el.complete && el.naturalWidth > 0) {
      setPreviewLoaded(true)
    } else {
      setPreviewLoaded(false)
    }
  }, [thumbSrc, activePhoto])

  if (!activePhoto) return null

  const cam = activeDecryption?.camera ?? null
  const scene = activeDecryption?.photography ?? null
  const dressing = activeDecryption?.dressing ?? null
  const nikki = activeDecryption?.nikki ?? null
  const multiPlayer = activeDecryption?.multiPlayer ?? null
  const hasRawData = Boolean(activeDecryption?.rawPhotoJson || activeDecryption?.rawCameraJson)

  const hasPrev = activeIndex > 0
  const hasNext = activeIndex >= 0 && activeIndex < totalCount - 1
  const dimText = activePhoto.width > 0 && activePhoto.height > 0 ? `${activePhoto.width}×${activePhoto.height}` : null

  return (
    <aside
      aria-label="照片参数与详情"
      data-open={visible ? 'true' : 'false'}
      className={cn(
        'drawer-panel absolute top-0 right-0 bottom-0 z-30 flex w-[384px] max-w-full flex-col overflow-hidden border-l border-[var(--border-line)] bg-[var(--bg-panel)] shadow-2xl',
        visible ? 'pointer-events-auto' : 'pointer-events-none'
      )}
    >
      {/* Full-Bleed Top Hero Preview Stage */}
      <div className="group relative h-[228px] w-full shrink-0 overflow-hidden bg-[#101218] select-none">
        {activePhoto.isVideo ? (
          <video src={videoSrc} controls className="h-full w-full object-contain" />
        ) : (
          <div onClick={onOpenLightbox} className="relative h-full w-full cursor-zoom-in">
            {!previewLoaded && <div className="photo-skeleton absolute inset-0" />}
            <img
              ref={previewRef}
              key={`${activePhoto.id}-${useOriginalFallback ? 'orig' : 'thumb'}`}
              src={previewSrc}
              alt={activePhoto.name}
              onLoad={() => setPreviewLoaded(true)}
              onError={() => {
                if (!useOriginalFallback && videoSrc !== thumbSrc) {
                  setUseOriginalFallback(true)
                } else {
                  setPreviewLoaded(true)
                }
              }}
              className={cn('h-full w-full object-contain', previewLoaded ? 'animate-photo-reveal' : 'opacity-0')}
            />
          </div>
        )}

        {/* Top-left floating index & prev/next switcher */}
        <div className="absolute top-3 left-3 flex h-7 items-center gap-0.5 rounded-[6px] bg-black/60 px-1 text-white">
          {totalCount > 1 && (
            <button
              type="button"
              onClick={onPrev}
              disabled={!hasPrev}
              title="上一张 (←)"
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-white/15 disabled:opacity-30"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          )}
          <span className="px-1.5 font-mono text-[11px] text-white/90 tabular-nums">
            {activeIndex >= 0 ? `${activeIndex + 1} / ${totalCount}` : '1 / 1'}
          </span>
          {totalCount > 1 && (
            <button
              type="button"
              onClick={onNext}
              disabled={!hasNext}
              title="下一张 (→)"
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-white/15 disabled:opacity-30"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Top-right floating zoom & close */}
        <div className="absolute top-3 right-3 flex items-center gap-1.5">
          {!activePhoto.isVideo && (
            <Tooltip content="查看大图">
              <button
                type="button"
                onClick={onOpenLightbox}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] bg-black/60 text-white transition-colors hover:bg-black/80"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          )}
          <Tooltip content="关闭 (Esc)">
            <button
              type="button"
              onClick={onClose}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] bg-black/60 text-white transition-colors hover:bg-black/80"
            >
              <X className="h-4 w-4" />
            </button>
          </Tooltip>
        </div>

        {/* Bottom image telemetry scrim */}
        {!activePhoto.isVideo && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 via-black/35 to-transparent px-3.5 py-2 font-mono text-[10.5px] text-white/85">
            <span>{formatTimestamp(activePhoto.modifiedMs)}</span>
            <span>
              {dimText ? `${dimText} · ` : ''}
              {formatFileSize(activePhoto.size)}
            </span>
          </div>
        )}
      </div>

      {/* Compact File Name & Borderless Icon Action Strip */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-line)] px-4 py-2.5">
        <span className="min-w-0 truncate text-xs font-medium text-[var(--ink-1)]" title={activePhoto.name}>
          {activePhoto.name}
        </span>

        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip content="导出原图">
            <Button variant="ghost" size="iconSm" onClick={() => onExportSingle(activePhoto)}>
              <Download className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>
          {canShareQr && (
            <Tooltip content="扫码传图到手机">
              <Button variant="ghost" size="iconSm" onClick={() => onShareSingle(activePhoto)}>
                <QrCode className="h-3.5 w-3.5" />
              </Button>
            </Tooltip>
          )}
          <Tooltip content="打开所在目录">
            <Button variant="ghost" size="iconSm" onClick={() => onReveal(activePhoto.path)}>
              <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>
          {isRecycleBin ? (
            <>
              <Tooltip content="恢复到原相册">
                <Button variant="ghost" size="iconSm" onClick={() => onRestoreRecycledSingle(activePhoto)}>
                  <RotateCcw className="h-3.5 w-3.5" />
                </Button>
              </Tooltip>
              <Tooltip content="彻底删除">
                <Button
                  variant="ghost"
                  size="iconSm"
                  className="hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                  onClick={() => onDeletePermanentlySingle(activePhoto)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </Tooltip>
            </>
          ) : (
            <>
              {isBackupAlbum ? (
                <Tooltip content="恢复至相册">
                  <Button variant="ghost" size="iconSm" onClick={() => onRestoreSingle(activePhoto)}>
                    <RotateCcw className="h-3.5 w-3.5" />
                  </Button>
                </Tooltip>
              ) : canBackup ? (
                <Tooltip content="移出备份">
                  <Button variant="ghost" size="iconSm" onClick={() => onBackupSingle(activePhoto)}>
                    <Archive className="h-3.5 w-3.5" />
                  </Button>
                </Tooltip>
              ) : (
                <Tooltip content="复制文件路径">
                  <Button variant="ghost" size="iconSm" onClick={() => onCopyText(activePhoto.path, '路径')}>
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </Tooltip>
              )}
              <Tooltip content="移入回收站">
                <Button
                  variant="ghost"
                  size="iconSm"
                  className="hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                  onClick={() => onRecycleSingle(activePhoto)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </Tooltip>
            </>
          )}
        </div>
      </div>

      {/* Segmented Mode Switcher */}
      <div className="shrink-0 px-4 pt-2.5 pb-2 select-none">
        <div className="grid grid-cols-3 rounded-[6px] border border-[var(--border-line)] bg-[var(--bg-app)] p-0.5">
          {(
            [
              ['camera', '拍摄参数'],
              ['scene', '场景穿搭'],
              ['raw', '原始数据'],
            ] as const
          ).map(([key, label]) => {
            const active = tab === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={cn(
                  'h-7 cursor-pointer rounded-[4px] text-xs font-medium transition-colors',
                  active
                    ? 'bg-[var(--bg-panel)] text-[var(--ink-1)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink-1)]'
                )}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 py-2.5">
        {decrypting ? (
          <div className="space-y-2.5 py-2">
            <div className="grid grid-cols-3 gap-2">
              <div className="photo-skeleton h-12 rounded-[6px]" />
              <div className="photo-skeleton h-12 rounded-[6px]" />
              <div className="photo-skeleton h-12 rounded-[6px]" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="photo-skeleton h-14 rounded-[6px]" />
              <div className="photo-skeleton h-14 rounded-[6px]" />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="photo-skeleton h-11 rounded-[6px]" />
              ))}
            </div>
          </div>
        ) : !activeDecryption || (!activeDecryption.hasParams && !(tab === 'raw' && hasRawData)) ? (
          <div className="space-y-3 py-1">
            {tab === 'camera' && <PhotoHistogram photo={activePhoto} />}
            <div className="space-y-1.5 rounded-[6px] border border-[var(--border-line)] bg-[var(--bg-app)] px-4 py-7 text-center">
              <p className="text-xs font-medium text-[var(--ink-1)]">
                {activeDecryption?.notContained
                  ? '没有拍摄参数'
                  : hasRawData
                    ? '参数格式暂未完全适配'
                    : '读取拍摄参数失败'}
              </p>
              {activeDecryption?.error && (
                <p className="text-[11px] leading-relaxed text-[var(--ink-3)]">{activeDecryption.error}</p>
              )}
              {hasRawData && (
                <div className="pt-1.5">
                  <button
                    type="button"
                    onClick={() => setTab('raw')}
                    className="cursor-pointer text-[11px] font-medium text-[var(--accent)] hover:underline"
                  >
                    查看已解密的原始数据
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* TAB 1: Camera HUD */}
            {tab === 'camera' && (
              <div className="space-y-3 pb-2">
                {cam ? (
                  <>
                    {/* Optics Strip */}
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-[6px] border border-[var(--border-line)] bg-[var(--bg-app)] px-2.5 py-2">
                        <div className="text-[10px] text-[var(--ink-3)]">焦距</div>
                        <div className="mt-0.5 font-mono text-[13px] font-semibold text-[var(--ink-1)]">
                          {(cam.focalLength ?? 0).toFixed(1)}mm
                        </div>
                      </div>
                      <div className="rounded-[6px] border border-[var(--border-line)] bg-[var(--bg-app)] px-2.5 py-2">
                        <div className="text-[10px] text-[var(--ink-3)]">光圈</div>
                        <div className="mt-0.5 font-mono text-[13px] font-semibold text-[var(--ink-1)]">
                          {formatAperture(cam.apertureSection)}
                        </div>
                      </div>
                      <div className="rounded-[6px] border border-[var(--border-line)] bg-[var(--bg-app)] px-2.5 py-2">
                        <div className="text-[10px] text-[var(--ink-3)]">构图</div>
                        <div className="mt-0.5 flex items-baseline justify-between gap-1 text-[12.5px] font-medium text-[var(--ink-1)]">
                          <span>{cam.portraitMode ? '竖构图' : '横构图'}</span>
                          <span className="font-mono text-[10px] text-[var(--ink-3)] uppercase">
                            {cam.cameraVersion}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Filter & Light Side-by-Side */}
                    <div className="grid grid-cols-2 gap-2">
                      <MoodCard
                        label="滤镜"
                        name={cam.filter ? formatFilter(cam.filter.id) : '无'}
                        strength={cam.filter?.strength}
                      />
                      <MoodCard
                        label="打光"
                        name={cam.light ? formatLight(cam.light.id) : '无'}
                        strength={cam.light?.strength}
                      />
                    </div>

                    {/* Optional Pose / Momo Chips */}
                    {((cam.pose ?? 0) > 0 || cam.nikkiPoseInfo || cam.momoHidden || cam.momoAction) && (
                      <div className="flex flex-wrap gap-1.5">
                        {(cam.pose ?? 0) > 0 && (
                          <span className="rounded-[5px] border border-[var(--border-line)] bg-[var(--bg-app)] px-2 py-1 font-mono text-[11px] text-[var(--ink-2)]">
                            动作 #{cam.pose}
                          </span>
                        )}
                        {cam.nikkiPoseInfo && (
                          <span className="rounded-[5px] border border-[var(--border-line)] bg-[var(--bg-app)] px-2 py-1 font-mono text-[11px] text-[var(--ink-2)]">
                            进度 #{cam.nikkiPoseInfo.poseId}
                            {cam.nikkiPoseInfo.playingPercent !== null
                              ? ` ${Math.round(cam.nikkiPoseInfo.playingPercent * 100)}%`
                              : ''}
                          </span>
                        )}
                        {cam.momoHidden && (
                          <span className="rounded-[5px] border border-[var(--border-line)] bg-[var(--bg-app)] px-2 py-1 text-[11px] text-[var(--ink-2)]">
                            大喵：{cam.momoHidden === 'enabled' ? '隐藏' : '显示'}
                          </span>
                        )}
                        {cam.momoAction && (
                          <span className="rounded-[5px] border border-[var(--border-line)] bg-[var(--bg-app)] px-2 py-1 font-mono text-[11px] text-[var(--ink-2)]">
                            大喵 #{cam.momoAction.poseId} · {(cam.momoAction.rotateMomo ?? 0).toFixed(0)}°
                          </span>
                        )}
                      </div>
                    )}

                    {/* Live RGB / Luminance Histogram */}
                    <PhotoHistogram photo={activePhoto} />

                    {/* 2-Column Compact Exposure & Color Dials */}
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-[var(--ink-3)]">曝光与色彩</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <DialCell label="亮度" value={cam.brightness} min={0} max={1} />
                        <DialCell label="曝光" value={cam.exposure} min={-2} max={2} bipolar />
                        <DialCell label="对比度" value={cam.contrast} min={0} max={1} />
                        <DialCell label="饱和度" value={cam.saturation} min={-1} max={1} bipolar />
                        <DialCell label="自然饱和度" value={cam.vibrance} min={-1} max={1} bipolar />
                        <DialCell label="高光" value={cam.highlights} min={-1} max={1} bipolar />
                        <DialCell label="阴影" value={cam.shadows} min={-1} max={1} bipolar />
                        <DialCell label="晕影" value={cam.vignetteIntensity} min={0} max={1} />
                        <DialCell label="柔光强度" value={cam.bloomIntensity} min={0} max={1} />
                        <DialCell label="柔光范围" value={cam.bloomThreshold} min={0} max={1} />
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="py-8 text-center text-xs text-[var(--ink-3)]">
                    {activeDecryption.error ?? '未包含相机参数'}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: Scene & Wardrobe Loadout */}
            {tab === 'scene' && (
              <div className="space-y-3.5 pb-2">
                {scene && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-medium text-[var(--ink-3)]">拍摄环境</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <SceneTile label="天气" value={formatWeather(scene.weather)} />
                      <SceneTile
                        label="拍照模式"
                        value={
                          scene.photoMode !== null ? (PHOTO_MODE_MAP[scene.photoMode] ?? `#${scene.photoMode}`) : '—'
                        }
                      />
                      {scene.gameTime && (
                        <SceneTile
                          label="游戏时间"
                          mono
                          value={`Day ${scene.gameTime.day} ${String(scene.gameTime.hour).padStart(2, '0')}:${String(
                            scene.gameTime.minute
                          ).padStart(2, '0')}`}
                        />
                      )}
                      {(scene.windIntensity !== null || scene.windDirection !== null) && (
                        <SceneTile
                          label="风力 / 风向"
                          value={`${
                            scene.windIntensity !== null
                              ? (WIND_INTENSITY_MAP[scene.windIntensity] ?? scene.windIntensity)
                              : '—'
                          } · ${
                            scene.windDirection !== null
                              ? (WIND_DIRECTION_MAP[scene.windDirection] ?? scene.windDirection)
                              : '—'
                          }`}
                        />
                      )}
                    </div>

                    {(scene.location || nikki || multiPlayer || scene.tasks.length > 0) && (
                      <div className="divide-y divide-[var(--border-line)]/70 rounded-[6px] border border-[var(--border-line)] bg-[var(--bg-app)] px-2.5 py-1 text-xs">
                        {scene.location && (
                          <div className="flex items-center justify-between gap-2 py-1.5">
                            <span className="text-[11px] text-[var(--ink-2)]">坐标</span>
                            <span className="font-mono text-[11px] text-[var(--ink-1)]">
                              {(scene.location.pos.x ?? 0).toFixed(0)}, {(scene.location.pos.y ?? 0).toFixed(0)},{' '}
                              {(scene.location.pos.z ?? 0).toFixed(0)}
                              {scene.location.worldId ? ` (${formatWorld(scene.location.worldId)})` : ''}
                            </span>
                          </div>
                        )}
                        {nikki && (
                          <div className="flex items-center justify-between gap-2 py-1.5">
                            <span className="text-[11px] text-[var(--ink-2)]">暖暖状态</span>
                            <span className="text-[11.5px] text-[var(--ink-1)]">
                              {nikki.hidden ? '隐藏' : '显示'}
                              {nikki.giantState ? ' · 巨大化' : ''}
                            </span>
                          </div>
                        )}
                        {multiPlayer && (
                          <div className="flex items-center justify-between gap-2 py-1.5">
                            <span className="text-[11px] text-[var(--ink-2)]">合拍对象</span>
                            <span className="font-mono text-[11px] text-[var(--ink-1)]">
                              UID {multiPlayer.roleId ?? '—'}
                            </span>
                          </div>
                        )}
                        {scene.tasks.length > 0 && (
                          <div className="flex items-center justify-between gap-2 py-1.5">
                            <span className="text-[11px] text-[var(--ink-2)]">任务标记</span>
                            <span className="text-[11.5px] text-[var(--ink-1)]">
                              {scene.tasks.map((t) => TASK_TYPE_MAP[t.taskType] ?? t.taskType).join('、')}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {dressing && dressing.clothes.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-[var(--ink-3)]">
                        穿搭服饰 ({dressing.clothes.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => onCopyText(dressing.clothes.map((c) => c.id).join(', '), '服饰 ID')}
                        className="cursor-pointer text-[11px] text-[var(--accent)] hover:underline"
                      >
                        复制全部
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {dressing.clothes.map((c, i) => (
                        <button
                          key={`${c.id}-${i}`}
                          type="button"
                          onClick={() => onCopyText(String(c.id), '服饰 ID')}
                          title="点击复制 ID"
                          className="cursor-pointer rounded-[6px] border border-[var(--border-line)] bg-[var(--bg-app)] px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-subtle)]"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-xs font-medium text-[var(--ink-1)]">
                              {formatClothType(c.clothType)}
                            </span>
                            <span className="shrink-0 text-[10px] text-[var(--ink-3)]">
                              {formatClothState(c.state)}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10.5px] text-[var(--ink-2)]">{c.id}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {dressing && dressing.eureka.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-medium text-[var(--ink-3)]">
                      祝福闪光 ({dressing.eureka.length})
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {dressing.eureka.map((e, i) => (
                        <div
                          key={`${e.id}-${i}`}
                          className="rounded-[6px] border border-[var(--border-line)] bg-[var(--bg-app)] px-2.5 py-2"
                        >
                          <div className="truncate text-[11px] font-medium text-[var(--ink-1)]">
                            {EUREKA_ATTACHMENT_MAP[e.attachmentPoint] ?? `部位 ${e.attachmentPoint}`}
                          </div>
                          <div className="mt-0.5 font-mono text-[10.5px] text-[var(--gold)]">
                            Lv.{e.level} · C{e.color}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: Raw Data */}
            {tab === 'raw' && (
              <div className="space-y-3 pb-2">
                {activeDecryption.error && (
                  <div className="rounded-[6px] border border-[var(--border-line)] bg-[var(--bg-app)] px-2.5 py-2 text-[11px] leading-relaxed text-[var(--ink-2)]">
                    {activeDecryption.error}
                  </div>
                )}
                {activeDecryption.matchedUid && (
                  <div className="font-mono text-[11px] text-[var(--ink-2)]">
                    所属账号：{activeDecryption.matchedUid}
                  </div>
                )}
                {activeDecryption.rawCameraJson && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-[var(--ink-2)]">
                      <span>相机参数</span>
                      <button
                        type="button"
                        onClick={() => onCopyText(activeDecryption.rawCameraJson!, '相机参数')}
                        className="cursor-pointer text-[var(--accent)] hover:underline"
                      >
                        复制
                      </button>
                    </div>
                    <pre className="max-h-36 overflow-x-auto rounded-[6px] border border-[var(--border-line)] bg-[#14161d] p-2.5 font-mono text-[10.5px] break-all whitespace-pre-wrap text-[#e6e4de]">
                      {activeDecryption.rawCameraJson}
                    </pre>
                  </div>
                )}
                {activeDecryption.rawPhotoJson && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-[var(--ink-2)]">
                      <span>完整照片信息</span>
                      <button
                        type="button"
                        onClick={() => onCopyText(activeDecryption.rawPhotoJson!, '完整照片信息')}
                        className="cursor-pointer text-[var(--accent)] hover:underline"
                      >
                        复制
                      </button>
                    </div>
                    <pre className="max-h-80 overflow-x-auto rounded-[6px] border border-[var(--border-line)] bg-[#14161d] p-2.5 font-mono text-[10.5px] break-all whitespace-pre-wrap text-[#e6e4de]">
                      {(() => {
                        try {
                          return JSON.stringify(JSON.parse(activeDecryption.rawPhotoJson), null, 2)
                        } catch {
                          return activeDecryption.rawPhotoJson
                        }
                      })()}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Sticky Primary CTA Footer for Camera Cipher Code */}
      {cam?.cipherCode && (
        <div className="flex shrink-0 items-center gap-2 border-t border-[var(--border-line)] bg-[var(--bg-panel)] px-4 py-3">
          <Button
            variant="primary"
            size="md"
            className="flex-1"
            onClick={() => onCopyText(cam.cipherCode!, '相机参数码')}
          >
            <Copy className="h-3.5 w-3.5" />
            复制相机参数码
          </Button>
          <Button variant="secondary" size="md" onClick={() => onCopyText(cam.rawParams, '参数数据')}>
            原数据
          </Button>
        </div>
      )}
    </aside>
  )
}
