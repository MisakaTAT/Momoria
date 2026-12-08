import React, { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Check, Copy, Film, Loader2, WifiOff } from 'lucide-react'
import { toast } from 'sonner'
import { useTheme } from '@/app/theme'
import { toAssetUrl, toThumbUrl } from '@/features/album/api/album-api'
import type { LanPhotoShareState } from '@/features/lan-share/model/use-lan-share'
import { formatFileSize } from '@/shared/lib/nikki-dict'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog'
import type { PhotoItem } from '@/types/app-bindings'

interface LanShareDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  loading: boolean
  shareState: LanPhotoShareState | null
  shareUrl: string | null
  errorMessage: string | null
  onOpenLanSettings: () => void
}

const PreviewTile: React.FC<{ photo: PhotoItem; extraCount?: number }> = ({ photo, extraCount = 0 }) => {
  const thumbSrc = toThumbUrl(photo)
  const assetSrc = toAssetUrl(photo.path)
  const [fallback, setFallback] = useState(false)

  useEffect(() => {
    setFallback(false)
  }, [photo.path])

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--bg-subtle)]">
      {photo.isVideo ? (
        <>
          <video src={assetSrc} muted preload="metadata" className="h-full w-full object-cover" />
          <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-[4px] bg-black/65 px-1.5 py-0.5 text-[10px] text-white backdrop-blur-[2px]">
            <Film className="h-2.5 w-2.5" />
            视频
          </span>
        </>
      ) : (
        <img
          src={fallback ? assetSrc : thumbSrc}
          alt={photo.name}
          draggable={false}
          onError={() => {
            if (!fallback && assetSrc !== thumbSrc) setFallback(true)
          }}
          className="block h-full w-full object-cover select-none"
        />
      )}

      {extraCount > 0 && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/45 font-mono text-base font-semibold text-white backdrop-blur-[1px]">
          +{extraCount}
        </div>
      )}
    </div>
  )
}

const PhotoPreviewStage: React.FC<{ shareState: LanPhotoShareState }> = ({ shareState }) => {
  const { photos, totalBytes } = shareState
  const count = photos.length
  const visible = photos.slice(0, 4)
  const overflow = Math.max(0, count - 4)

  return (
    <div className="relative h-[200px] w-full shrink-0 overflow-hidden bg-[var(--bg-subtle)] sm:h-auto sm:w-[252px]">
      {count === 1 ? (
        <PreviewTile photo={visible[0]} />
      ) : count === 2 ? (
        <div className="grid h-full w-full grid-rows-2 gap-px bg-[var(--bg-panel)]">
          <PreviewTile photo={visible[0]} />
          <PreviewTile photo={visible[1]} />
        </div>
      ) : count === 3 ? (
        <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-px bg-[var(--bg-panel)]">
          <div className="col-span-2">
            <PreviewTile photo={visible[0]} />
          </div>
          <PreviewTile photo={visible[1]} />
          <PreviewTile photo={visible[2]} />
        </div>
      ) : (
        <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-px bg-[var(--bg-panel)]">
          {visible.map((photo, idx) => (
            <PreviewTile key={photo.id} photo={photo} extraCount={idx === 3 ? overflow : 0} />
          ))}
        </div>
      )}

      {/* Subtle bottom caption scrim directly over the preview */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-3.5 pt-8 pb-3 text-left text-white">
        {count === 1 ? (
          <>
            <div className="truncate text-xs font-medium">{photos[0].name}</div>
            <div className="mt-0.5 font-mono text-[10.5px] text-white/75">{formatFileSize(photos[0].size)}</div>
          </>
        ) : (
          <>
            <div className="text-xs font-medium">{count} 张照片</div>
            <div className="mt-0.5 font-mono text-[10.5px] text-white/75">{formatFileSize(totalBytes)}</div>
          </>
        )}
      </div>
    </div>
  )
}

export const LanShareDialog: React.FC<LanShareDialogProps> = ({
  open,
  onOpenChange,
  loading,
  shareState,
  shareUrl,
  errorMessage,
  onOpenLanSettings,
}) => {
  const { darkMode } = useTheme()
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!shareUrl) {
      setQrDataUrl(null)
      return
    }
    let cancelled = false
    void QRCode.toDataURL(shareUrl, {
      width: 520,
      margin: darkMode ? 3 : 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: darkMode ? '#14161d' : '#1e1d1b',
        light: darkMode ? '#f4f2ec' : '#ffffff',
      },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl)
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null)
      })
    return () => {
      cancelled = true
    }
  }, [shareUrl, darkMode])

  useEffect(() => {
    if (!open) setCopied(false)
  }, [open])

  const handleCopyUrl = async () => {
    if (!shareUrl) return
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      toast.success('已复制链接')
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      toast.error('复制失败')
    }
  }

  const photoCount = shareState?.photos.length ?? 0
  const title = photoCount > 1 ? `扫码传图 · ${photoCount} 张` : '扫码传图'
  const ready = Boolean(shareUrl && qrDataUrl)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[560px] max-w-[92vw] gap-0 overflow-hidden rounded-[14px] p-0">
        <div className="flex min-h-[344px] flex-col sm:flex-row">
          {/* Left: Full-bleed Photo Preview */}
          {shareState && shareState.photos.length > 0 && <PhotoPreviewStage shareState={shareState} />}

          {/* Right: Open, Unboxed QR Space */}
          <div className="flex flex-1 flex-col items-center justify-between px-7 py-7 text-center">
            <div className="space-y-1">
              <DialogTitle className="text-[16px] font-semibold tracking-tight text-[var(--ink-1)]">
                {title}
              </DialogTitle>
              <DialogDescription className="text-xs text-[var(--ink-3)]">手机扫码保存原图</DialogDescription>
            </div>

            <div className="my-5 flex h-[192px] w-[192px] items-center justify-center">
              {loading && !ready ? (
                <Loader2 className="h-5 w-5 animate-spin text-[var(--ink-3)]" />
              ) : ready && qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="扫码传图二维码"
                  draggable={false}
                  className={cn('block h-[192px] w-[192px] select-none', darkMode && 'rounded-[10px]')}
                />
              ) : (
                <div className="flex flex-col items-center gap-2.5 px-2">
                  <WifiOff className="h-5 w-5 text-[var(--ink-3)]" />
                  <p className="text-xs text-[var(--ink-2)]">{errorMessage ?? '暂时无法生成二维码'}</p>
                  <Button type="button" size="sm" variant="secondary" onClick={onOpenLanSettings}>
                    前往设置
                  </Button>
                </div>
              )}
            </div>

            <div className="flex h-6 items-center justify-center">
              {ready && (
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--ink-2)] transition-colors hover:text-[var(--ink-1)]"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-[var(--ink-3)]" />
                  )}
                  <span>{copied ? '已复制链接' : '复制链接'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
