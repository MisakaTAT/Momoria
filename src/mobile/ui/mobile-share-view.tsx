import React from 'react'
import { Download, Film } from 'lucide-react'
import { buildShareArchiveUrl, buildThumbUrl, type MobileShare } from '@/mobile/api/mobile-api'
import { formatFileSize } from '@/shared/lib/nikki-dict'

interface MobileShareViewProps {
  token: string
  share: MobileShare
  onOpenPhoto: (index: number) => void
  onOpenGallery: () => void
}

export const MobileShareView: React.FC<MobileShareViewProps> = ({ token, share, onOpenPhoto, onOpenGallery }) => {
  const totalBytes = share.items.reduce((sum, item) => sum + (item.size || 0), 0)
  const archiveUrl = buildShareArchiveUrl(share.shareId, token)

  return (
    <div className="min-h-screen bg-[var(--bg-app)] pb-[env(safe-area-inset-bottom)] text-[var(--ink-1)]">
      <header className="sticky top-0 z-20 flex h-12 items-center justify-between border-b border-[var(--border-line)] bg-[var(--bg-panel)]/95 px-3.5 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="flex min-w-0 items-baseline gap-2">
          <h1 className="text-[15px] font-semibold">已选 {share.items.length} 张</h1>
          <span className="font-mono text-[11px] text-[var(--ink-3)]">{formatFileSize(totalBytes)}</span>
        </div>

        <div className="flex shrink-0 items-center gap-3 text-[13px]">
          <a
            href={archiveUrl}
            download={`Momoria-${share.shareId}.zip`}
            className="inline-flex items-center gap-1 font-medium text-[var(--accent)] active:opacity-70"
          >
            <Download className="h-3.5 w-3.5" />
            <span>打包下载</span>
          </a>
          <button type="button" onClick={onOpenGallery} className="text-[var(--ink-2)] active:text-[var(--ink-1)]">
            全部相册
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl">
        <div className="grid grid-cols-3 gap-0.5 pt-0.5 sm:grid-cols-4">
          {share.items.map((item, idx) => (
            <button
              key={item.photoId}
              type="button"
              onClick={() => onOpenPhoto(idx)}
              className="relative aspect-square overflow-hidden bg-[var(--bg-subtle)] active:opacity-80"
            >
              {item.isVideo ? (
                <div className="flex h-full w-full items-center justify-center bg-[#14161d] text-white/80">
                  <Film className="h-5 w-5" />
                </div>
              ) : (
                <img
                  src={buildThumbUrl(item.photoId, token)}
                  alt={item.name}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              )}
            </button>
          ))}
        </div>
      </main>
    </div>
  )
}
