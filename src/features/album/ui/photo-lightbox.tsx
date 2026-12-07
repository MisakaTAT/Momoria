import React, { useEffect, useMemo, useRef } from 'react'
import lightGallery, { type AfterSlideDetail, type GalleryItem, type LightGallery } from 'lightgallery'
import lgAutoplay from 'lightgallery/plugins/autoplay'
import lgFullscreen from 'lightgallery/plugins/fullscreen'
import lgRotate from 'lightgallery/plugins/rotate'
import lgThumbnail from 'lightgallery/plugins/thumbnail'
import lgVideo from 'lightgallery/plugins/video'
import lgZoom from 'lightgallery/plugins/zoom'
import 'lightgallery/css/lightgallery-bundle.css'
import { toAssetUrl, toThumbUrl } from '@/features/album/api/album-api'
import { formatFileSize, formatTimestamp } from '@/shared/lib/nikki-dict'
import type { PhotoItem } from '@/types/app-bindings'

interface PhotoLightboxProps {
  open: boolean
  photos: PhotoItem[]
  index: number
  onClose: () => void
  onIndexChange: (index: number) => void
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export const PhotoLightbox: React.FC<PhotoLightboxProps> = ({ open, photos, index, onClose, onIndexChange }) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const instanceRef = useRef<LightGallery | null>(null)
  const onCloseRef = useRef(onClose)
  const onIndexChangeRef = useRef(onIndexChange)
  const initialIndexRef = useRef(index)

  onCloseRef.current = onClose
  onIndexChangeRef.current = onIndexChange
  initialIndexRef.current = index

  const dynamicEl = useMemo<GalleryItem[]>(
    () =>
      photos.map((photo) => {
        const src = toAssetUrl(photo.path)
        const subHtml = `<div style="font-size:12px;font-weight:500;color:#f2f1ed">${escapeHtml(
          photo.name
        )}</div><div style="font-size:11px;color:#9fa4b2;font-variant-numeric:tabular-nums;margin-top:2px">${formatTimestamp(
          photo.modifiedMs
        )} · ${formatFileSize(photo.size)}</div>`

        if (photo.isVideo) {
          const mime = photo.ext === 'webm' ? 'video/webm' : photo.ext === 'mov' ? 'video/quicktime' : 'video/mp4'
          return {
            video: {
              source: [{ src, type: mime }],
              tracks: [],
              attributes: {
                preload: 'metadata',
                controls: true,
                playsInline: true,
              } as unknown as HTMLVideoElement,
            },
            subHtml,
          }
        }

        return {
          src,
          thumb: toThumbUrl(photo),
          alt: photo.name,
          subHtml,
        }
      }),
    [photos]
  )

  useEffect(() => {
    const el = containerRef.current
    if (!open || !el || dynamicEl.length === 0) return

    const handleAfterSlide = (event: Event) => {
      const detail = (event as CustomEvent<AfterSlideDetail>).detail
      if (typeof detail?.index === 'number') {
        onIndexChangeRef.current(detail.index)
      }
      const outerEl = instanceRef.current?.outer?.get?.()
      if (outerEl) {
        const slides = outerEl.querySelectorAll<HTMLElement>('.lg-item.lg-loaded:not(.lg-current)')
        slides.forEach((slide) => {
          slide.innerHTML = ''
          slide.classList.remove('lg-loaded', 'lg-complete', 'lg-complete_')
        })
      }
    }

    const handleAfterClose = () => {
      onCloseRef.current()
    }

    el.addEventListener('lgAfterSlide', handleAfterSlide)
    el.addEventListener('lgAfterClose', handleAfterClose)

    const instance = lightGallery(el, {
      dynamic: true,
      dynamicEl,
      plugins: [lgZoom, lgThumbnail, lgRotate, lgFullscreen, lgAutoplay, lgVideo],
      licenseKey: '0000-0000-000-0000',
      speed: 240,
      preload: 0,
      numberOfSlideItemsInDom: 3,
      download: false,
      counter: true,
      escKey: true,
      keyPress: true,
      mousewheel: false,
      enableDrag: true,
      enableSwipe: true,
      thumbnail: true,
      animateThumb: true,
      toggleThumb: true,
      thumbWidth: 88,
      thumbHeight: '56px',
      actualSize: true,
      showZoomInOutIcons: true,
      scale: 1,
      slideShowAutoplay: false,
      progressBar: true,
      flipHorizontal: true,
      flipVertical: true,
      rotateLeft: true,
      rotateRight: true,
    })

    instanceRef.current = instance
    const targetIdx = Math.max(0, Math.min(initialIndexRef.current, dynamicEl.length - 1))
    instance.openGallery(targetIdx)

    return () => {
      el.removeEventListener('lgAfterSlide', handleAfterSlide)
      el.removeEventListener('lgAfterClose', handleAfterClose)
      try {
        instance.destroy()
      } catch {
        // Ignore teardown errors when gallery is already closed
      }
      instanceRef.current = null
    }
  }, [open, dynamicEl])

  return <div ref={containerRef} className="hidden" />
}
