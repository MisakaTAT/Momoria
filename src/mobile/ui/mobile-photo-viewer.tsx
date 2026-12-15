import React, { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Copy, Download, Info, Loader2, X } from 'lucide-react'
import { buildRawUrl, buildThumbUrl, fetchMobilePhotoMeta, type MobilePhoto } from '@/mobile/api/mobile-api'
import {
  formatAperture,
  formatFileSize,
  formatFilter,
  formatLight,
  formatTimestamp,
  formatWeather,
  useNikkiDictVersion,
} from '@/shared/lib/nikki-dict'
import { cn } from '@/shared/lib/utils'
import type { PhotoDecryptionResult } from '@/types/app-bindings'

interface MobilePhotoViewerProps {
  token: string
  photos: MobilePhoto[]
  index: number
  onIndexChange: (nextIndex: number) => void
  backLabel: string
  onBack: () => void
}

export const MobilePhotoViewer: React.FC<MobilePhotoViewerProps> = ({
  token,
  photos,
  index,
  onIndexChange,
  backLabel,
  onBack,
}) => {
  useNikkiDictVersion()
  const safeIndex = Math.max(0, Math.min(index, photos.length - 1))
  const photo = photos[safeIndex]
  const [rawLoaded, setRawLoaded] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [metaLoading, setMetaLoading] = useState(false)
  const [meta, setMeta] = useState<PhotoDecryptionResult | null>(null)
  const [copied, setCopied] = useState(false)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    setRawLoaded(false)
    setMeta(null)
    setCopied(false)
  }, [photo?.photoId])

  useEffect(() => {
    if (!infoOpen || !photo || photo.isVideo || meta) return
    let cancelled = false
    setMetaLoading(true)
    void fetchMobilePhotoMeta(token, photo.photoId)
      .then((res) => {
        if (!cancelled) setMeta(res)
      })
      .catch(() => {
        if (!cancelled) setMeta(null)
      })
      .finally(() => {
        if (!cancelled) setMetaLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [infoOpen, photo, token, meta])

  if (!photo) return null

  const hasPrev = safeIndex > 0
  const hasNext = safeIndex < photos.length - 1
  const thumbUrl = buildThumbUrl(photo.photoId, token)
  const rawUrl = buildRawUrl(photo.photoId, token, false)
  const downloadUrl = buildRawUrl(photo.photoId, token, true)

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current
    touchStartRef.current = null
    if (!start || e.changedTouches.length !== 1) return
    const dx = e.changedTouches[0].clientX - start.x
    const dy = e.changedTouches[0].clientY - start.y
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.4) return
    if (dx > 0 && hasPrev) onIndexChange(safeIndex - 1)
    else if (dx < 0 && hasNext) onIndexChange(safeIndex + 1)
  }

  const handleCopyCipher = async () => {
    const code = meta?.camera?.cipherCode
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard may be unavailable on plain HTTP
    }
  }

  const cam = meta?.camera ?? null
  const photography = meta?.photography ?? null

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white select-none">
      {/* Slim Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between px-3 pt-[env(safe-area-inset-top)]">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 py-1.5 text-[14px] text-white/90 active:opacity-60"
        >
          <ChevronLeft className="h-5 w-5" />
          <span>{backLabel}</span>
        </button>

        {photos.length > 1 && (
          <span className="font-mono text-xs text-white/60 tabular-nums">
            {safeIndex + 1} / {photos.length}
          </span>
        )}

        <div className="w-12" />
      </header>

      {/* Full-bleed Photo / Video Stage */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden"
      >
        {photo.isVideo ? (
          <video
            key={photo.photoId}
            src={rawUrl}
            controls
            playsInline
            preload="metadata"
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <div className="relative flex h-full w-full items-center justify-center">
            {!rawLoaded && (
              <img
                src={thumbUrl}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute max-h-full max-w-full object-contain opacity-60"
              />
            )}
            <img
              key={photo.photoId}
              src={rawUrl}
              alt={photo.name}
              onLoad={() => setRawLoaded(true)}
              className={cn(
                'relative max-h-full max-w-full object-contain transition-opacity duration-150 select-auto',
                rawLoaded ? 'opacity-100' : 'opacity-0'
              )}
              style={{ WebkitTouchCallout: 'default' }}
            />
            {!rawLoaded && <Loader2 className="pointer-events-none absolute h-5 w-5 animate-spin text-white/75" />}
          </div>
        )}

        {hasPrev && (
          <button
            type="button"
            onClick={() => onIndexChange(safeIndex - 1)}
            aria-label="上一张"
            className="absolute top-1/2 left-3 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 sm:flex"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}
        {hasNext && (
          <button
            type="button"
            onClick={() => onIndexChange(safeIndex + 1)}
            aria-label="下一张"
            className="absolute top-1/2 right-3 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 sm:flex"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Slim Bottom Bar */}
      <footer className="shrink-0 border-t border-white/10 bg-black/90 px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-[13px] text-white/95">{photo.name}</div>
            <div className="mt-0.5 font-mono text-[11px] text-white/50">
              {photo.width > 0 && photo.height > 0 ? `${photo.width}×${photo.height} · ` : ''}
              {formatFileSize(photo.size)}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {!photo.isVideo && (
              <button
                type="button"
                onClick={() => setInfoOpen(true)}
                aria-label="拍摄参数"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/85 active:bg-white/20"
              >
                <Info className="h-4 w-4" />
              </button>
            )}
            <a
              href={downloadUrl}
              download={photo.name}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-[13px] font-medium text-black active:opacity-80"
            >
              <Download className="h-3.5 w-3.5" />
              <span>保存原图</span>
            </a>
          </div>
        </div>
      </footer>

      {/* Minimal Parameters Sheet */}
      {infoOpen && (
        <div onClick={() => setInfoOpen(false)} className="fixed inset-0 z-60 flex items-end bg-black/50">
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[70vh] w-full overflow-y-auto rounded-t-2xl bg-[#181a20] px-5 pt-4 pb-[max(20px,env(safe-area-inset-bottom))] text-white"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[14px] font-medium">照片信息</span>
              <button type="button" onClick={() => setInfoOpen(false)} className="p-1 text-white/60 active:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="divide-y divide-white/8 text-[12.5px]">
              <div className="flex justify-between gap-4 py-2">
                <dt className="text-white/50">拍摄时间</dt>
                <dd className="font-mono text-white/90">{formatTimestamp(photo.modifiedMs)}</dd>
              </div>
              {photo.width > 0 && photo.height > 0 && (
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-white/50">分辨率</dt>
                  <dd className="font-mono text-white/90">
                    {photo.width} × {photo.height}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-4 py-2">
                <dt className="text-white/50">大小</dt>
                <dd className="font-mono text-white/90">{formatFileSize(photo.size)}</dd>
              </div>

              {metaLoading ? (
                <div className="flex items-center gap-2 py-3 text-xs text-white/50">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>读取拍摄参数…</span>
                </div>
              ) : (
                cam && (
                  <>
                    <div className="flex justify-between gap-4 py-2">
                      <dt className="text-white/50">焦距 / 光圈</dt>
                      <dd className="font-mono text-white/90">
                        {cam.focalLength ? `${Math.round(cam.focalLength)}mm` : '—'} ·{' '}
                        {formatAperture(cam.apertureSection)}
                      </dd>
                    </div>
                    {cam.filter && (
                      <div className="flex justify-between gap-4 py-2">
                        <dt className="text-white/50">滤镜</dt>
                        <dd className="text-white/90">
                          {formatFilter(cam.filter.id)} ({Math.round((cam.filter.strength ?? 0) * 100)}%)
                        </dd>
                      </div>
                    )}
                    {cam.light && (
                      <div className="flex justify-between gap-4 py-2">
                        <dt className="text-white/50">灯光</dt>
                        <dd className="text-white/90">
                          {formatLight(cam.light.id)} ({Math.round((cam.light.strength ?? 0) * 100)}%)
                        </dd>
                      </div>
                    )}
                    {photography?.weather !== null && photography?.weather !== undefined && (
                      <div className="flex justify-between gap-4 py-2">
                        <dt className="text-white/50">天气</dt>
                        <dd className="text-white/90">{formatWeather(photography.weather)}</dd>
                      </div>
                    )}
                    {cam.cipherCode && (
                      <div className="pt-3">
                        <button
                          type="button"
                          onClick={() => void handleCopyCipher()}
                          className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-white/10 text-xs text-white active:bg-white/20"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>{copied ? '已复制相机参数码' : '复制相机参数码'}</span>
                        </button>
                      </div>
                    )}
                  </>
                )
              )}
            </dl>
          </div>
        </div>
      )}
    </div>
  )
}
