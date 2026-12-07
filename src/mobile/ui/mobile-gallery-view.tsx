import React, { useEffect, useMemo, useState } from 'react'
import { ChevronDown, Film, Loader2, X } from 'lucide-react'
import {
  buildThumbUrl,
  fetchMobileAlbumPhotos,
  fetchMobileWorkspace,
  UnauthorizedError,
  type MobileAlbum,
  type MobilePhoto,
  type MobileWorkspace,
} from '@/mobile/api/mobile-api'
import { cn } from '@/shared/lib/utils'

interface MobileGalleryViewProps {
  token: string
  initialUid: string | null
  initialAlbumId: string | null
  onOpenPhotos: (photos: MobilePhoto[], index: number) => void
  onUnauthorized: () => void
}

function pickDefaultAlbum(albums: MobileAlbum[], preferredId: string | null): string | null {
  const preferred =
    (preferredId && albums.find((a) => a.id === preferredId)) ||
    albums.find((a) => a.id === 'nikkiPhotosHighQuality' && a.count > 0) ||
    albums.find((a) => a.count > 0) ||
    albums[0] ||
    null
  return preferred?.id ?? null
}

export const MobileGalleryView: React.FC<MobileGalleryViewProps> = ({
  token,
  initialUid,
  initialAlbumId,
  onOpenPhotos,
  onUnauthorized,
}) => {
  const [selectedUid, setSelectedUid] = useState<string | null>(initialUid)
  const [workspace, setWorkspace] = useState<MobileWorkspace | null>(null)
  const [workspaceLoading, setWorkspaceLoading] = useState(true)
  const [workspaceError, setWorkspaceError] = useState<string | null>(null)

  const [activeAlbumId, setActiveAlbumId] = useState<string | null>(initialAlbumId)
  const [photos, setPhotos] = useState<MobilePhoto[]>([])
  const [photosLoading, setPhotosLoading] = useState(false)
  const [uidSheetOpen, setUidSheetOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    setWorkspaceLoading(true)
    setWorkspaceError(null)

    void fetchMobileWorkspace(token, selectedUid)
      .then((ws) => {
        if (cancelled) return
        setWorkspace(ws)
        if (!selectedUid && ws.activeUid) {
          setSelectedUid(ws.activeUid)
        }
        setActiveAlbumId((prev) => pickDefaultAlbum(ws.albums, prev))
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof UnauthorizedError) {
          onUnauthorized()
          return
        }
        setWorkspaceError(err instanceof Error ? err.message : '桌面端尚未打开相册')
      })
      .finally(() => {
        if (!cancelled) setWorkspaceLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [token, selectedUid, onUnauthorized])

  useEffect(() => {
    if (!activeAlbumId || !workspace) {
      setPhotos([])
      return
    }
    let cancelled = false
    setPhotosLoading(true)

    void fetchMobileAlbumPhotos(token, activeAlbumId, workspace.activeUid)
      .then((list) => {
        if (!cancelled) setPhotos(list)
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof UnauthorizedError) {
          onUnauthorized()
          return
        }
        setPhotos([])
      })
      .finally(() => {
        if (!cancelled) setPhotosLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [token, activeAlbumId, workspace, onUnauthorized])

  const orderedAlbums = useMemo(() => {
    if (!workspace) return []
    return [...workspace.albums].sort((a, b) => {
      if (a.count > 0 !== b.count > 0) return a.count > 0 ? -1 : 1
      return 0
    })
  }, [workspace])

  const activeUidEntry = useMemo(() => {
    if (!workspace?.activeUid) return null
    return workspace.uids.find((u) => u.uid === workspace.activeUid) ?? { uid: workspace.activeUid, nickname: null }
  }, [workspace])

  return (
    <div className="min-h-screen bg-[var(--bg-app)] pb-[env(safe-area-inset-bottom)] text-[var(--ink-1)]">
      {/* Minimal Sticky Header */}
      <header className="sticky top-0 z-20 border-b border-[var(--border-line)] bg-[var(--bg-panel)]/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto max-w-3xl">
          <div className="flex h-11 items-center justify-between px-3.5">
            <span className="text-[15px] font-semibold tracking-tight">Momoria</span>

            {workspace && activeUidEntry && (
              <button
                type="button"
                onClick={() => workspace.uids.length > 1 && setUidSheetOpen(true)}
                className="inline-flex max-w-[140px] items-center gap-1 text-[12.5px] text-[var(--ink-2)] active:text-[var(--ink-1)]"
              >
                <span className="truncate">{activeUidEntry.nickname || activeUidEntry.uid}</span>
                {workspace.uids.length > 1 && <ChevronDown className="h-3.5 w-3.5 shrink-0" />}
              </button>
            )}
          </div>

          {orderedAlbums.length > 0 && (
            <nav className="no-scrollbar flex gap-4 overflow-x-auto px-3.5">
              {orderedAlbums.map((album) => {
                const active = album.id === activeAlbumId
                return (
                  <button
                    key={album.id}
                    type="button"
                    onClick={() => setActiveAlbumId(album.id)}
                    className={cn(
                      'relative shrink-0 py-2 text-[13px] transition-colors',
                      active ? 'font-medium text-[var(--ink-1)]' : 'text-[var(--ink-3)]'
                    )}
                  >
                    <span>{album.name}</span>
                    {album.count > 0 && (
                      <span className="ml-1 font-mono text-[11px] tabular-nums opacity-65">{album.count}</span>
                    )}
                    {active && <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--accent)]" />}
                  </button>
                )
              })}
            </nav>
          )}
        </div>
      </header>

      {/* Photo-first Edge-to-Edge Grid */}
      <main className="mx-auto max-w-3xl">
        {workspaceLoading || photosLoading ? (
          <div className="flex justify-center py-24">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--ink-3)]" />
          </div>
        ) : workspaceError ? (
          <p className="px-6 py-24 text-center text-xs text-[var(--ink-3)]">{workspaceError}</p>
        ) : photos.length === 0 ? (
          <p className="px-6 py-24 text-center text-xs text-[var(--ink-3)]">暂无照片</p>
        ) : (
          <div className="grid grid-cols-3 gap-0.5 pt-0.5 sm:grid-cols-4">
            {photos.map((photo, idx) => (
              <button
                key={photo.photoId}
                type="button"
                onClick={() => onOpenPhotos(photos, idx)}
                className="relative aspect-square overflow-hidden bg-[var(--bg-subtle)] active:opacity-80"
              >
                {photo.isVideo ? (
                  <div className="flex h-full w-full items-center justify-center bg-[#14161d] text-white/80">
                    <Film className="h-5 w-5" />
                  </div>
                ) : (
                  <img
                    src={buildThumbUrl(photo.photoId, token)}
                    alt={photo.name}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                )}
              </button>
            ))}
          </div>
        )}
      </main>

      {/* Simple UID Switcher Sheet */}
      {uidSheetOpen && workspace && (
        <div onClick={() => setUidSheetOpen(false)} className="fixed inset-0 z-50 flex items-end bg-black/45">
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-2xl bg-[var(--bg-panel)] px-4 pt-4 pb-[max(20px,env(safe-area-inset-bottom))]"
          >
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-[14px] font-medium">切换账号</span>
              <button type="button" onClick={() => setUidSheetOpen(false)} className="p-1 text-[var(--ink-3)]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="divide-y divide-[var(--border-line)]">
              {workspace.uids.map((item) => {
                const active = item.uid === workspace.activeUid
                return (
                  <button
                    key={item.uid}
                    type="button"
                    onClick={() => {
                      setSelectedUid(item.uid)
                      setUidSheetOpen(false)
                    }}
                    className="flex w-full items-center justify-between px-1 py-3 text-left text-[13.5px]"
                  >
                    <span>
                      {item.nickname || item.uid}
                      {item.nickname && <span className="ml-2 font-mono text-xs text-[var(--ink-3)]">{item.uid}</span>}
                    </span>
                    {active && <span className="text-xs font-medium text-[var(--accent)]">当前</span>}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
