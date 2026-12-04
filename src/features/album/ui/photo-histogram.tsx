import React, { useEffect, useMemo, useState } from 'react'
import { toAssetUrl, toThumbUrl } from '@/features/album/api/album-api'
import { histogramCache, type HistogramData } from '@/features/album/model/histogram-cache'
import { cn } from '@/shared/lib/utils'
import type { PhotoItem } from '@/types/app-bindings'

type HistogramMode = 'rgb' | 'luma'

const BINS = 64
const MAX_SAMPLE_EDGE = 240

function smoothBins(raw: Float32Array): Float32Array {
  const out = new Float32Array(raw.length)
  for (let i = 0; i < raw.length; i++) {
    const prev = raw[Math.max(0, i - 1)]
    const cur = raw[i]
    const next = raw[Math.min(raw.length - 1, i + 1)]
    out[i] = prev * 0.25 + cur * 0.5 + next * 0.25
  }
  return out
}

function normalizeBins(arr: Float32Array, peak: number): number[] {
  const denom = peak > 0 ? peak : 1
  const out = new Array<number>(arr.length)
  for (let i = 0; i < arr.length; i++) {
    out[i] = Math.min(1, arr[i] / denom)
  }
  return out
}

function computeFromImageSource(source: CanvasImageSource, naturalW: number, naturalH: number): HistogramData {
  const scale = Math.min(1, MAX_SAMPLE_EDGE / Math.max(naturalW, naturalH, 1))
  const w = Math.max(1, Math.round(naturalW * scale))
  const h = Math.max(1, Math.round(naturalH * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    throw new Error('Canvas 2D unavailable')
  }
  ctx.drawImage(source, 0, 0, w, h)
  const pixels = ctx.getImageData(0, 0, w, h).data

  const rRaw = new Float32Array(BINS)
  const gRaw = new Float32Array(BINS)
  const bRaw = new Float32Array(BINS)
  const lRaw = new Float32Array(BINS)

  const totalPixels = w * h
  let shadowCount = 0
  let highlightCount = 0

  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i]
    const g = pixels[i + 1]
    const b = pixels[i + 2]
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b

    rRaw[r >> 2] += 1
    gRaw[g >> 2] += 1
    bRaw[b >> 2] += 1
    lRaw[Math.min(255, Math.round(luma)) >> 2] += 1

    if (luma < 38) shadowCount += 1
    else if (luma > 217) highlightCount += 1
  }

  const rS = smoothBins(rRaw)
  const gS = smoothBins(gRaw)
  const bS = smoothBins(bRaw)
  const lS = smoothBins(lRaw)

  let rgbPeak = 0
  let lumaPeak = 0
  for (let i = 1; i < BINS - 1; i++) {
    if (rS[i] > rgbPeak) rgbPeak = rS[i]
    if (gS[i] > rgbPeak) rgbPeak = gS[i]
    if (bS[i] > rgbPeak) rgbPeak = bS[i]
    if (lS[i] > lumaPeak) lumaPeak = lS[i]
  }
  if (rgbPeak <= 0) {
    rgbPeak = Math.max(rS[0], rS[BINS - 1], gS[0], gS[BINS - 1], bS[0], bS[BINS - 1], 1)
  }
  if (lumaPeak <= 0) {
    lumaPeak = Math.max(lS[0], lS[BINS - 1], 1)
  }

  return {
    r: normalizeBins(rS, rgbPeak),
    g: normalizeBins(gS, rgbPeak),
    b: normalizeBins(bS, rgbPeak),
    luma: normalizeBins(lS, lumaPeak),
    shadowPct: Math.round((shadowCount / Math.max(1, totalPixels)) * 100),
    highlightPct: Math.round((highlightCount / Math.max(1, totalPixels)) * 100),
  }
}

function loadImageElement(src: string, anonymous: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (anonymous) img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Image load failed'))
    img.src = src
  })
}

async function computePhotoHistogram(src: string): Promise<HistogramData> {
  try {
    const img = await loadImageElement(src, true)
    return computeFromImageSource(img, img.naturalWidth, img.naturalHeight)
  } catch {
    const res = await fetch(src)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const blob = await res.blob()
    const objUrl = URL.createObjectURL(blob)
    try {
      const img = await loadImageElement(objUrl, false)
      return computeFromImageSource(img, img.naturalWidth, img.naturalHeight)
    } finally {
      URL.revokeObjectURL(objUrl)
    }
  }
}

function buildAreaPath(values: number[], width: number, height: number): string {
  const n = values.length
  if (n === 0) return ''
  const step = width / (n - 1)
  const topPad = 14
  const usableH = height - topPad

  let d = `M 0 ${height}`
  for (let i = 0; i < n; i++) {
    const x = +(i * step).toFixed(2)
    const y = +(height - values[i] * usableH).toFixed(2)
    d += ` L ${x} ${y}`
  }
  d += ` L ${width} ${height} Z`
  return d
}

function buildStrokePath(values: number[], width: number, height: number): string {
  const n = values.length
  if (n === 0) return ''
  const step = width / (n - 1)
  const topPad = 14
  const usableH = height - topPad

  let d = ''
  for (let i = 0; i < n; i++) {
    const x = +(i * step).toFixed(2)
    const y = +(height - values[i] * usableH).toFixed(2)
    d += i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`
  }
  return d
}

interface PhotoHistogramProps {
  photo: PhotoItem
}

export const PhotoHistogram: React.FC<PhotoHistogramProps> = ({ photo }) => {
  const [mode, setMode] = useState<HistogramMode>('rgb')
  const [data, setData] = useState<HistogramData | null>(() => histogramCache.get(photo.path) ?? null)
  const [failed, setFailed] = useState(false)

  const thumbSrc = toThumbUrl(photo)
  const assetSrc = toAssetUrl(photo.path)

  useEffect(() => {
    if (photo.isVideo) {
      setData(null)
      setFailed(true)
      return
    }

    const cached = histogramCache.get(photo.path)
    if (cached) {
      setData(cached)
      setFailed(false)
      return
    }

    let cancelled = false
    setFailed(false)

    computePhotoHistogram(thumbSrc)
      .catch(() =>
        thumbSrc !== assetSrc ? computePhotoHistogram(assetSrc) : Promise.reject(new Error('Image load failed'))
      )
      .then((result) => {
        if (cancelled) return
        if (histogramCache.size >= 120) {
          const oldestKey = histogramCache.keys().next().value
          if (oldestKey) histogramCache.delete(oldestKey)
        }
        histogramCache.set(photo.path, result)
        setData(result)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })

    return () => {
      cancelled = true
    }
  }, [photo.path, photo.isVideo, thumbSrc, assetSrc])

  const W = 320
  const H = 112

  const paths = useMemo(() => {
    if (!data) return null
    return {
      rFill: buildAreaPath(data.r, W, H),
      rStroke: buildStrokePath(data.r, W, H),
      gFill: buildAreaPath(data.g, W, H),
      gStroke: buildStrokePath(data.g, W, H),
      bFill: buildAreaPath(data.b, W, H),
      bStroke: buildStrokePath(data.b, W, H),
      lFill: buildAreaPath(data.luma, W, H),
      lStroke: buildStrokePath(data.luma, W, H),
    }
  }, [data])

  if (photo.isVideo || failed) return null

  return (
    <div className="relative h-[112px] w-full overflow-hidden rounded-[6px] border border-[var(--border-line)] bg-[var(--bg-app)] select-none">
      {/* Subtle floating top-left readout & top-right mode toggle */}
      <div className="pointer-events-none absolute inset-x-2.5 top-1.5 z-10 flex items-center justify-between text-[10px]">
        <span className="font-mono text-[var(--ink-3)] tabular-nums">
          {data ? `暗 ${data.shadowPct}%  高 ${data.highlightPct}%` : ''}
        </span>
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode('rgb')}
            className={cn(
              'cursor-pointer font-medium transition-colors',
              mode === 'rgb' ? 'text-[var(--ink-1)]' : 'text-[var(--ink-3)] hover:text-[var(--ink-2)]'
            )}
          >
            RGB
          </button>
          <button
            type="button"
            onClick={() => setMode('luma')}
            className={cn(
              'cursor-pointer font-medium transition-colors',
              mode === 'luma' ? 'text-[var(--ink-1)]' : 'text-[var(--ink-3)] hover:text-[var(--ink-2)]'
            )}
          >
            明度
          </button>
        </div>
      </div>

      {!paths ? (
        <div className="photo-skeleton h-full w-full" />
      ) : (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="block h-full w-full"
          aria-label="照片色彩与明度直方图"
        >
          <line
            x1={W * 0.25}
            y1={0}
            x2={W * 0.25}
            y2={H}
            stroke="var(--border-line)"
            strokeWidth="1"
            strokeDasharray="2 3"
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={W * 0.5}
            y1={0}
            x2={W * 0.5}
            y2={H}
            stroke="var(--border-line)"
            strokeWidth="1"
            strokeDasharray="2 3"
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={W * 0.75}
            y1={0}
            x2={W * 0.75}
            y2={H}
            stroke="var(--border-line)"
            strokeWidth="1"
            strokeDasharray="2 3"
            vectorEffect="non-scaling-stroke"
          />

          {mode === 'rgb' ? (
            <>
              <path d={paths.rFill} fill="#e05a6d" fillOpacity="0.26" />
              <path d={paths.gFill} fill="#46b274" fillOpacity="0.26" />
              <path d={paths.bFill} fill="#4a8be6" fillOpacity="0.26" />
              <path
                d={paths.rStroke}
                fill="none"
                stroke="#e05a6d"
                strokeWidth="1.2"
                strokeOpacity="0.9"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={paths.gStroke}
                fill="none"
                stroke="#46b274"
                strokeWidth="1.2"
                strokeOpacity="0.9"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={paths.bStroke}
                fill="none"
                stroke="#4a8be6"
                strokeWidth="1.2"
                strokeOpacity="0.9"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={paths.lStroke}
                fill="none"
                stroke="var(--ink-1)"
                strokeWidth="0.9"
                strokeOpacity="0.3"
                vectorEffect="non-scaling-stroke"
              />
            </>
          ) : (
            <>
              <path d={paths.lFill} fill="var(--ink-1)" fillOpacity="0.2" />
              <path
                d={paths.lStroke}
                fill="none"
                stroke="var(--ink-1)"
                strokeWidth="1.35"
                strokeOpacity="0.9"
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}
        </svg>
      )}
    </div>
  )
}
