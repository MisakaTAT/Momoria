import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  buildMobileShareUrl,
  createLanShare,
  getLanServerInfo,
  rotateLanToken,
  startLanServer,
  stopLanServer,
  syncLanWorkspace,
} from '@/features/lan-share/api/lan-share-api'
import type {
  LanInterfaceInfo,
  LanServerInfo,
  PhotoItem,
  ScanWorkspaceResult,
  UidNicknameEntry,
} from '@/types/app-bindings'

const LAN_ENABLED_STORAGE_KEY = 'momoria_lan_enabled'
const PINNED_NIC_STORAGE_KEY = 'momoria_lan_pinned_nic'

export interface PinnedNicPreference {
  name: string
  ip: string
}

function loadLanEnabled(): boolean {
  try {
    return localStorage.getItem(LAN_ENABLED_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

function saveLanEnabled(enabled: boolean) {
  try {
    localStorage.setItem(LAN_ENABLED_STORAGE_KEY, enabled ? 'true' : 'false')
  } catch {
    // Ignore storage failures
  }
}

function loadPinnedNic(): PinnedNicPreference | null {
  try {
    const raw = localStorage.getItem(PINNED_NIC_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PinnedNicPreference>
    if (typeof parsed.name === 'string' && parsed.name.trim()) {
      return {
        name: parsed.name,
        ip: typeof parsed.ip === 'string' ? parsed.ip : '',
      }
    }
    return null
  } catch {
    return null
  }
}

function savePinnedNic(pref: PinnedNicPreference | null) {
  try {
    if (pref) {
      localStorage.setItem(PINNED_NIC_STORAGE_KEY, JSON.stringify(pref))
    } else {
      localStorage.removeItem(PINNED_NIC_STORAGE_KEY)
    }
  } catch {
    // Ignore storage failures
  }
}

export function resolveActiveInterface(
  interfaces: LanInterfaceInfo[],
  defaultIp: string | null,
  pinnedNic: PinnedNicPreference | null
): { activeInterface: LanInterfaceInfo | null; pinnedNicMissing: boolean } {
  if (pinnedNic) {
    const matched =
      interfaces.find((iface) => iface.name === pinnedNic.name && iface.ip === pinnedNic.ip) ??
      interfaces.find((iface) => iface.name === pinnedNic.name) ??
      (pinnedNic.ip ? interfaces.find((iface) => iface.ip === pinnedNic.ip) : undefined) ??
      null
    return {
      activeInterface: matched,
      pinnedNicMissing: matched === null,
    }
  }

  const auto = (defaultIp ? interfaces.find((iface) => iface.ip === defaultIp) : undefined) ?? interfaces[0] ?? null
  return {
    activeInterface: auto,
    pinnedNicMissing: false,
  }
}

export interface LanPhotoShareState {
  shareId: string
  photos: PhotoItem[]
  totalBytes: number
}

interface UseLanShareOptions {
  workspace: ScanWorkspaceResult | null
  uidNicknames: UidNicknameEntry[]
}

export function useLanShare({ workspace, uidNicknames }: UseLanShareOptions) {
  const [enabled, setEnabledState] = useState<boolean>(loadLanEnabled)
  const [toggling, setToggling] = useState(false)
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [rotating, setRotating] = useState(false)
  const [serverInfo, setServerInfo] = useState<LanServerInfo | null>(null)
  const [pinnedNic, setPinnedNicState] = useState<PinnedNicPreference | null>(loadPinnedNic)
  const [shareState, setShareState] = useState<LanPhotoShareState | null>(null)

  const initializedRef = useRef(false)

  useEffect(() => {
    if (initializedRef.current) return
    initializedRef.current = true
    if (enabled) {
      void startLanServer()
        .then((info) => setServerInfo(info))
        .catch(() => {
          // Ignore outside desktop runtime
        })
    } else {
      void getLanServerInfo()
        .then((info) => setServerInfo(info))
        .catch(() => {
          // Ignore outside desktop runtime
        })
    }
  }, [enabled])

  useEffect(() => {
    void syncLanWorkspace(workspace?.rootPath ?? null, workspace?.activeUid ?? null, uidNicknames).catch(() => {
      // Ignore sync error outside desktop runtime
    })
  }, [workspace?.rootPath, workspace?.activeUid, uidNicknames])

  const refreshServerInfo = useCallback(async () => {
    setLoading(true)
    try {
      const info = await getLanServerInfo()
      setServerInfo(info)
    } catch (error) {
      toast.error(`读取局域网服务状态失败: ${String(error)}`)
    } finally {
      setLoading(false)
    }
  }, [])

  const setEnabled = useCallback(async (nextEnabled: boolean) => {
    setToggling(true)
    try {
      if (nextEnabled) {
        const info = await startLanServer()
        setServerInfo(info)
        setEnabledState(true)
        saveLanEnabled(true)
      } else {
        setOpen(false)
        setShareState(null)
        const info = await stopLanServer()
        setServerInfo(info)
        setEnabledState(false)
        saveLanEnabled(false)
      }
    } catch (error) {
      toast.error(`${nextEnabled ? '开启' : '关闭'}局域网相册失败: ${String(error)}`)
    } finally {
      setToggling(false)
    }
  }, [])

  const setPinnedNic = useCallback((pref: PinnedNicPreference | null) => {
    setPinnedNicState(pref)
    savePinnedNic(pref)
  }, [])

  const sharePhotos = useCallback(
    async (photos: PhotoItem[], albumId: string | null, uid: string | null) => {
      if (!enabled || photos.length === 0) return
      setLoading(true)
      setOpen(true)
      try {
        const result = await createLanShare(photos, albumId, uid)
        setServerInfo(result.server)
        setShareState({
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
    [enabled]
  )

  const handleRotateToken = useCallback(async () => {
    setRotating(true)
    try {
      const info = await rotateLanToken()
      setServerInfo(info)
      toast.success('令牌已重置')
    } catch (error) {
      toast.error(`重置令牌失败: ${String(error)}`)
    } finally {
      setRotating(false)
    }
  }, [])

  const { activeInterface, pinnedNicMissing } = useMemo(
    () => resolveActiveInterface(serverInfo?.interfaces ?? [], serverInfo?.defaultIp ?? null, pinnedNic),
    [serverInfo?.interfaces, serverInfo?.defaultIp, pinnedNic]
  )

  const portalUrl = useMemo(() => {
    if (!enabled || !serverInfo?.running || !serverInfo.port || !activeInterface) return null
    return buildMobileShareUrl({
      ip: activeInterface.ip,
      port: serverInfo.port,
      token: serverInfo.token,
    })
  }, [enabled, serverInfo, activeInterface])

  const shareUrl = useMemo(() => {
    if (!enabled || !serverInfo?.running || !serverInfo.port || !activeInterface || !shareState) return null
    return buildMobileShareUrl({
      ip: activeInterface.ip,
      port: serverInfo.port,
      token: serverInfo.token,
      shareId: shareState.shareId,
    })
  }, [enabled, serverInfo, activeInterface, shareState])

  return {
    enabled,
    toggling,
    open,
    setOpen,
    loading,
    rotating,
    serverInfo,
    pinnedNic,
    activeInterface,
    pinnedNicMissing,
    shareState,
    portalUrl,
    shareUrl,
    setEnabled,
    setPinnedNic,
    refreshServerInfo,
    sharePhotos,
    handleRotateToken,
  }
}

export type LanShareController = ReturnType<typeof useLanShare>
