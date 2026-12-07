import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  buildMobileShareUrl,
  createLanShare,
  getLanServerInfo,
  rotateLanToken,
  syncLanWorkspace,
} from '@/features/lan-share/api/lan-share-api'
import type { LanServerInfo, PhotoItem, ScanWorkspaceResult, UidNicknameEntry } from '@/types/app-bindings'

const PREFERRED_IP_STORAGE_KEY = 'momoria_lan_preferred_ip'

function loadPreferredIp(): string | null {
  try {
    return localStorage.getItem(PREFERRED_IP_STORAGE_KEY)
  } catch {
    return null
  }
}

function savePreferredIp(ip: string) {
  try {
    localStorage.setItem(PREFERRED_IP_STORAGE_KEY, ip)
  } catch {
    // Ignore storage failures
  }
}

export type LanShareMode =
  | { kind: 'portal' }
  | {
      kind: 'photos'
      shareId: string
      photos: PhotoItem[]
      totalBytes: number
    }

interface UseLanShareOptions {
  workspace: ScanWorkspaceResult | null
  uidNicknames: UidNicknameEntry[]
}

export function useLanShare({ workspace, uidNicknames }: UseLanShareOptions) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [rotating, setRotating] = useState(false)
  const [serverInfo, setServerInfo] = useState<LanServerInfo | null>(null)
  const [selectedIp, setSelectedIp] = useState<string | null>(loadPreferredIp)
  const [mode, setMode] = useState<LanShareMode>({ kind: 'portal' })

  useEffect(() => {
    void syncLanWorkspace(workspace?.rootPath ?? null, workspace?.activeUid ?? null, uidNicknames).catch(() => {
      // Ignore sync error outside desktop runtime
    })
  }, [workspace?.rootPath, workspace?.activeUid, uidNicknames])

  const pickActiveIp = useCallback((info: LanServerInfo, current: string | null): string | null => {
    if (current && info.interfaces.some((iface) => iface.ip === current)) {
      return current
    }
    return info.defaultIp ?? info.interfaces[0]?.ip ?? null
  }, [])

  const applyServerInfo = useCallback(
    (info: LanServerInfo) => {
      setServerInfo(info)
      setSelectedIp((prev) => {
        const next = pickActiveIp(info, prev)
        if (next) savePreferredIp(next)
        return next
      })
    },
    [pickActiveIp]
  )

  const handleSelectIp = useCallback((ip: string) => {
    setSelectedIp(ip)
    savePreferredIp(ip)
  }, [])

  const refreshServerInfo = useCallback(async () => {
    setLoading(true)
    try {
      const info = await getLanServerInfo()
      applyServerInfo(info)
    } catch (error) {
      toast.error(`读取局域网服务状态失败: ${String(error)}`)
    } finally {
      setLoading(false)
    }
  }, [applyServerInfo])

  const openAlbumPortal = useCallback(async () => {
    setMode({ kind: 'portal' })
    setOpen(true)
    await refreshServerInfo()
  }, [refreshServerInfo])

  const sharePhotos = useCallback(
    async (photos: PhotoItem[], albumId: string | null, uid: string | null) => {
      if (photos.length === 0) return
      setLoading(true)
      setOpen(true)
      try {
        const result = await createLanShare(photos, albumId, uid)
        applyServerInfo(result.server)
        setMode({
          kind: 'photos',
          shareId: result.shareId,
          photos,
          totalBytes: result.totalBytes ?? photos.reduce((acc, p) => acc + (p.size ?? 0), 0),
        })
      } catch (error) {
        toast.error(`生成传图二维码失败: ${String(error)}`)
        setOpen(false)
      } finally {
        setLoading(false)
      }
    },
    [applyServerInfo]
  )

  const handleRotateToken = useCallback(async () => {
    setRotating(true)
    try {
      const info = await rotateLanToken()
      applyServerInfo(info)
      toast.success('已刷新访问令牌，旧二维码已立即失效')
    } catch (error) {
      toast.error(`刷新令牌失败: ${String(error)}`)
    } finally {
      setRotating(false)
    }
  }, [applyServerInfo])

  const shareUrl = useMemo(() => {
    if (!serverInfo?.running || !serverInfo.port || !selectedIp) return null
    return buildMobileShareUrl({
      ip: selectedIp,
      port: serverInfo.port,
      token: serverInfo.token,
      shareId: mode.kind === 'photos' ? mode.shareId : null,
    })
  }, [serverInfo, selectedIp, mode])

  return {
    open,
    setOpen,
    loading,
    rotating,
    serverInfo,
    selectedIp,
    mode,
    shareUrl,
    handleSelectIp,
    refreshServerInfo,
    openAlbumPortal,
    sharePhotos,
    handleRotateToken,
  }
}
