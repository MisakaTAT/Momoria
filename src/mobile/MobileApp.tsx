import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import {
  fetchMobileInfo,
  fetchMobileMetadata,
  fetchMobileShare,
  resolveInitialShareId,
  resolveSessionToken,
  UnauthorizedError,
  type MobileInfo,
  type MobilePhoto,
  type MobileShare,
} from '@/mobile/api/mobile-api'
import { MobileGalleryView } from '@/mobile/ui/mobile-gallery-view'
import { MobilePhotoViewer } from '@/mobile/ui/mobile-photo-viewer'
import { MobileShareView } from '@/mobile/ui/mobile-share-view'
import { applyNikkiDict } from '@/shared/lib/nikki-dict'

type ScreenMode = 'boot' | 'unauthorized' | 'error' | 'share-single' | 'share-batch' | 'gallery'

export default function MobileApp() {
  const [token] = useState<string | null>(() => resolveSessionToken())
  const [initialShareId] = useState<string | null>(() => resolveInitialShareId())

  const [screen, setScreen] = useState<ScreenMode>(() => (token ? 'boot' : 'unauthorized'))
  const [bootError, setBootError] = useState<string | null>(null)
  const [info, setInfo] = useState<MobileInfo | null>(null)
  const [share, setShare] = useState<MobileShare | null>(null)

  const [viewerState, setViewerState] = useState<{
    photos: MobilePhoto[]
    index: number
    from: 'share-batch' | 'gallery'
  } | null>(null)

  const handleUnauthorized = useCallback(() => {
    setViewerState(null)
    setScreen('unauthorized')
  }, [])

  useEffect(() => {
    if (!token) {
      setScreen('unauthorized')
      return
    }
    let cancelled = false
    setScreen('boot')
    setBootError(null)

    const boot = async () => {
      try {
        const infoPromise = fetchMobileInfo(token)
        const metadataPromise = fetchMobileMetadata(token).catch(() => null)
        const sharePromise = initialShareId
          ? fetchMobileShare(token, initialShareId).catch((err) => {
              if (err instanceof UnauthorizedError) throw err
              return null
            })
          : Promise.resolve(null)

        const [fetchedInfo, fetchedMeta, fetchedShare] = await Promise.all([infoPromise, metadataPromise, sharePromise])
        if (cancelled) return

        if (fetchedMeta?.dict) {
          applyNikkiDict(fetchedMeta.dict)
        }
        setInfo(fetchedInfo)
        setShare(fetchedShare)

        if (fetchedShare && fetchedShare.items.length === 1) {
          setScreen('share-single')
        } else if (fetchedShare && fetchedShare.items.length > 1) {
          setScreen('share-batch')
        } else {
          setScreen('gallery')
        }
      } catch (err) {
        if (cancelled) return
        if (err instanceof UnauthorizedError) {
          setScreen('unauthorized')
          return
        }
        setBootError(err instanceof Error ? err.message : '连接失败')
        setScreen('error')
      }
    }

    void boot()
    return () => {
      cancelled = true
    }
  }, [token, initialShareId])

  if (screen === 'boot') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--ink-3)]" />
      </div>
    )
  }

  if (screen === 'unauthorized' || !token) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-6 text-center">
        <p className="text-[13px] text-[var(--ink-2)]">链接已失效，请在电脑端重新扫码</p>
      </div>
    )
  }

  if (screen === 'error') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--bg-app)] p-6 text-center">
        <p className="text-[13px] text-[var(--ink-2)]">{bootError}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="text-[13px] font-medium text-[var(--accent)]"
        >
          重试
        </button>
      </div>
    )
  }

  if (screen === 'share-single' && share && share.items.length > 0) {
    return (
      <MobilePhotoViewer
        token={token}
        photos={share.items}
        index={0}
        onIndexChange={() => undefined}
        backLabel="全部相册"
        onBack={() => setScreen('gallery')}
      />
    )
  }

  return (
    <>
      {screen === 'share-batch' && share ? (
        <MobileShareView
          token={token}
          share={share}
          onOpenPhoto={(index) =>
            setViewerState({
              photos: share.items,
              index,
              from: 'share-batch',
            })
          }
          onOpenGallery={() => setScreen('gallery')}
        />
      ) : (
        <MobileGalleryView
          token={token}
          initialUid={share?.uid ?? info?.activeUid ?? null}
          initialAlbumId={share?.albumId ?? null}
          onOpenPhotos={(photos, index) =>
            setViewerState({
              photos,
              index,
              from: 'gallery',
            })
          }
          onUnauthorized={handleUnauthorized}
        />
      )}

      {viewerState && (
        <MobilePhotoViewer
          token={token}
          photos={viewerState.photos}
          index={viewerState.index}
          onIndexChange={(nextIndex) => setViewerState((prev) => (prev ? { ...prev, index: nextIndex } : null))}
          backLabel={viewerState.from === 'share-batch' ? '已选照片' : '相册'}
          onBack={() => setViewerState(null)}
        />
      )}
    </>
  )
}
