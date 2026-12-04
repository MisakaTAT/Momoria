import React, { useCallback, useEffect, useState } from 'react'
import Cropper, { type Area, type Point } from 'react-easy-crop'
import 'react-easy-crop/react-easy-crop.css'
import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react'
import { toAssetUrl } from '@/features/album/api/album-api'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog'

const AVATAR_OUTPUT_SIZE = 256
const MIN_ZOOM = 1
const MAX_ZOOM = 4

function loadImage(src: string, anonymous: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (anonymous) img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('无法加载图片'))
    img.src = src
  })
}

function drawCroppedToDataUrl(img: HTMLImageElement, area: Area): string {
  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_OUTPUT_SIZE
  canvas.height = AVATAR_OUTPUT_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas 不可用')
  }
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(
    img,
    Math.round(area.x),
    Math.round(area.y),
    Math.round(area.width),
    Math.round(area.height),
    0,
    0,
    AVATAR_OUTPUT_SIZE,
    AVATAR_OUTPUT_SIZE
  )

  const webp = canvas.toDataURL('image/webp', 0.9)
  if (webp.startsWith('data:image/webp')) {
    return webp
  }
  return canvas.toDataURL('image/jpeg', 0.9)
}

async function renderCroppedAvatar(src: string, area: Area): Promise<string> {
  try {
    const img = await loadImage(src, true)
    return drawCroppedToDataUrl(img, area)
  } catch {
    const res = await fetch(src)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const blob = await res.blob()
    const objUrl = URL.createObjectURL(blob)
    try {
      const img = await loadImage(objUrl, false)
      return drawCroppedToDataUrl(img, area)
    } finally {
      URL.revokeObjectURL(objUrl)
    }
  }
}

interface AvatarCropDialogProps {
  imagePath: string | null
  accountLabel: string | null
  onClose: () => void
  onConfirm: (croppedDataUrl: string) => void
}

export const AvatarCropDialog: React.FC<AvatarCropDialogProps> = ({ imagePath, accountLabel, onClose, onConfirm }) => {
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const imageSrc = imagePath ? toAssetUrl(imagePath) : null

  useEffect(() => {
    setCrop({ x: 0, y: 0 })
    setZoom(1)
    setCroppedAreaPixels(null)
    setSaving(false)
    setError(null)
  }, [imagePath])

  const handleCropComplete = useCallback((_: Area, pixels: Area) => {
    setCroppedAreaPixels(pixels)
  }, [])

  const handleReset = useCallback(() => {
    setCrop({ x: 0, y: 0 })
    setZoom(1)
  }, [])

  const handleApply = useCallback(async () => {
    if (!imageSrc || !croppedAreaPixels || saving) return
    setSaving(true)
    setError(null)
    try {
      const dataUrl = await renderCroppedAvatar(imageSrc, croppedAreaPixels)
      onConfirm(dataUrl)
    } catch (err) {
      setError(err instanceof Error ? err.message : '裁剪失败，请重试')
      setSaving(false)
    }
  }, [imageSrc, croppedAreaPixels, saving, onConfirm])

  return (
    <Dialog
      open={Boolean(imagePath)}
      onOpenChange={(open) => {
        if (!open && !saving) onClose()
      }}
    >
      <DialogContent className="max-w-md space-y-4 p-5">
        <div>
          <DialogTitle>裁剪账号头像</DialogTitle>
          <DialogDescription className="mt-1 text-xs">
            {accountLabel ? `为 ${accountLabel} 调整头像区域，拖动或缩放以选取构图` : '拖动或缩放以选取头像构图'}
          </DialogDescription>
        </div>

        <div className="relative h-[300px] w-full overflow-hidden rounded-[8px] border border-[var(--border-line)] bg-[#111216]">
          {imageSrc && (
            <Cropper
              image={imageSrc}
              crop={crop}
              zoom={zoom}
              aspect={1}
              minZoom={MIN_ZOOM}
              maxZoom={MAX_ZOOM}
              cropShape="rect"
              showGrid
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={handleCropComplete}
              style={{
                cropAreaStyle: {
                  borderRadius: '14px',
                  border: '1.5px solid rgba(255, 255, 255, 0.85)',
                },
              }}
            />
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Number((z - 0.2).toFixed(2))))}
            disabled={zoom <= MIN_ZOOM}
            title="缩小"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)] disabled:pointer-events-none disabled:opacity-40"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <input
            type="range"
            aria-label="缩放比例"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.02}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="h-1.5 flex-1 cursor-pointer accent-[var(--accent)]"
          />
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z + 0.2).toFixed(2))))}
            disabled={zoom >= MAX_ZOOM}
            title="放大"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)] disabled:pointer-events-none disabled:opacity-40"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleReset}
            title="重置位置与缩放"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {error && <p className="text-xs text-[var(--danger)]">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="secondary" size="md" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={() => void handleApply()}
            disabled={!croppedAreaPixels || saving}
          >
            {saving ? '处理中…' : '应用头像'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
