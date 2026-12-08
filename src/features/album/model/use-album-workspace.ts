import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  backupPhotos,
  decryptPhoto,
  deleteRecycledPhotos,
  discoverGameRoots,
  exportPhotos,
  listAlbumPhotos,
  pickFolder,
  recyclePhotos,
  restorePhotos,
  restoreRecycledPhotos,
  revealInExplorer,
  scanWorkspace,
  setDesktopWallpaper,
} from '@/features/album/api/album-api'
import type { GalleryLayout } from '@/features/album/ui/photo-grid'
import type { SortMode } from '@/features/album/ui/top-hud'
import type { AlbumSummary, PhotoDecryptionResult, PhotoItem, ScanWorkspaceResult } from '@/types/app-bindings'

interface UseAlbumWorkspaceOptions {
  keyboardEnabled: boolean
}

interface WorkspaceTarget {
  rootPath: string
  uid: string | null
}

const LAST_ROOT_STORAGE_KEY = 'nikki_last_root'
const PREFS_STORAGE_KEY = 'momoria_prefs'

interface AlbumPrefs {
  sortMode: SortMode
  layout: GalleryLayout
  columns: number
  chainDeleteLowQuality: boolean
}

const DEFAULT_PREFS: AlbumPrefs = {
  sortMode: 'newest',
  layout: 'masonry',
  columns: 4,
  chainDeleteLowQuality: true,
}

function loadPrefs(): AlbumPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY)
    if (!raw) return DEFAULT_PREFS
    const parsed = JSON.parse(raw) as Partial<AlbumPrefs>
    const sortMode: SortMode =
      parsed.sortMode === 'newest' ||
      parsed.sortMode === 'oldest' ||
      parsed.sortMode === 'name' ||
      parsed.sortMode === 'size'
        ? parsed.sortMode
        : DEFAULT_PREFS.sortMode
    const layout: GalleryLayout =
      parsed.layout === 'masonry' || parsed.layout === 'grid' ? parsed.layout : DEFAULT_PREFS.layout
    const columns =
      typeof parsed.columns === 'number' && parsed.columns >= 2 && parsed.columns <= 6
        ? Math.round(parsed.columns)
        : DEFAULT_PREFS.columns
    const chainDeleteLowQuality =
      typeof parsed.chainDeleteLowQuality === 'boolean'
        ? parsed.chainDeleteLowQuality
        : DEFAULT_PREFS.chainDeleteLowQuality
    return { sortMode, layout, columns, chainDeleteLowQuality }
  } catch {
    return DEFAULT_PREFS
  }
}

function savePrefs(prefs: AlbumPrefs) {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // Ignore storage failures
  }
}

function pickPreferredAlbumId(ws: ScanWorkspaceResult, keepAlbumId: string | null): string | null {
  const preferred =
    (keepAlbumId && ws.albums.find((a) => a.id === keepAlbumId)) ||
    ws.albums.find((a) => a.id === 'nikkiPhotosHighQuality' && a.count > 0) ||
    ws.albums.find((a) => a.count > 0) ||
    ws.albums[0] ||
    null
  return preferred?.id ?? null
}

function getSavedRoot(): string | null {
  try {
    return localStorage.getItem(LAST_ROOT_STORAGE_KEY)
  } catch {
    return null
  }
}

export function useAlbumWorkspace({ keyboardEnabled }: UseAlbumWorkspaceOptions) {
  const queryClient = useQueryClient()

  const [workspaceTarget, setWorkspaceTarget] = useState<WorkspaceTarget | null>(() => {
    const saved = getSavedRoot()
    return saved ? { rootPath: saved, uid: null } : null
  })
  const [activeAlbumId, setActiveAlbumId] = useState<string | null>(null)
  const [discovering, setDiscovering] = useState(false)

  const [initialPrefs] = useState<AlbumPrefs>(loadPrefs)
  const [searchQuery, setSearchQuery] = useState('')
  const [sortMode, setSortMode] = useState<SortMode>(initialPrefs.sortMode)
  const [layout, setLayout] = useState<GalleryLayout>(initialPrefs.layout)
  const [columns, setColumns] = useState<number>(initialPrefs.columns)
  const [chainDeleteLowQuality, setChainDeleteLowQuality] = useState<boolean>(initialPrefs.chainDeleteLowQuality)
  const [batchMode, setBatchMode] = useState(false)
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set())

  useEffect(() => {
    savePrefs({ sortMode, layout, columns, chainDeleteLowQuality })
  }, [sortMode, layout, columns, chainDeleteLowQuality])

  const resetPreferences = useCallback(() => {
    setSortMode(DEFAULT_PREFS.sortMode)
    setLayout(DEFAULT_PREFS.layout)
    setColumns(DEFAULT_PREFS.columns)
    setChainDeleteLowQuality(DEFAULT_PREFS.chainDeleteLowQuality)
  }, [])

  const [selectedPhoto, setSelectedPhoto] = useState<PhotoItem | null>(null)
  const [lightboxPhotoId, setLightboxPhotoId] = useState<string | null>(null)
  const [pendingDeleteTargets, setPendingDeleteTargets] = useState<PhotoItem[]>([])
  const [deletingPermanently, setDeletingPermanently] = useState(false)

  const preferredAlbumRef = useRef<string | null>(null)
  const initializedFromRootsRef = useRef(false)

  const rootsQuery = useQuery({
    queryKey: ['album', 'roots'],
    queryFn: discoverGameRoots,
    staleTime: Infinity,
  })

  const discoveredRoots = useMemo(() => rootsQuery.data ?? [], [rootsQuery.data])

  useEffect(() => {
    if (initializedFromRootsRef.current || !rootsQuery.isSuccess) return
    initializedFromRootsRef.current = true
    if (!workspaceTarget && discoveredRoots.length > 0) {
      setWorkspaceTarget({ rootPath: discoveredRoots[0].path, uid: null })
    }
  }, [rootsQuery.isSuccess, workspaceTarget, discoveredRoots])

  const workspaceQuery = useQuery({
    queryKey: ['album', 'workspace', workspaceTarget?.rootPath ?? null, workspaceTarget?.uid ?? null],
    queryFn: () => scanWorkspace(workspaceTarget!.rootPath, workspaceTarget!.uid),
    enabled: Boolean(workspaceTarget?.rootPath),
    staleTime: 30_000,
  })

  const workspace = workspaceQuery.data ?? null

  useEffect(() => {
    if (!workspaceQuery.error) return
    const saved = getSavedRoot()
    if (
      saved &&
      workspaceTarget?.rootPath === saved &&
      discoveredRoots.length > 0 &&
      discoveredRoots[0].path !== saved
    ) {
      setWorkspaceTarget({ rootPath: discoveredRoots[0].path, uid: null })
      return
    }
    toast.error(`扫描目录失败: ${String(workspaceQuery.error)}`)
  }, [workspaceQuery.error, workspaceTarget?.rootPath, discoveredRoots])

  useEffect(() => {
    if (!workspace) return
    try {
      localStorage.setItem(LAST_ROOT_STORAGE_KEY, workspace.rootPath)
    } catch {
      // Ignore storage failures
    }
    const nextId = pickPreferredAlbumId(workspace, preferredAlbumRef.current)
    preferredAlbumRef.current = nextId
    setActiveAlbumId(nextId)
    setSelectedPhoto(null)
    setLightboxPhotoId(null)
    setCheckedIds(new Set())
  }, [workspace])

  const activeAlbum = useMemo<AlbumSummary | null>(() => {
    if (!workspace || !activeAlbumId) return null
    return workspace.albums.find((a) => a.id === activeAlbumId) ?? null
  }, [workspace, activeAlbumId])

  const photosQuery = useQuery({
    queryKey: [
      'album',
      'photos',
      activeAlbum?.directory ?? null,
      activeAlbum?.id ?? null,
      workspace?.activeUid ?? null,
    ],
    queryFn: () => listAlbumPhotos(activeAlbum!.directory, activeAlbum!.id, workspace?.activeUid ?? null),
    enabled: Boolean(activeAlbum?.directory && activeAlbum.exists),
    staleTime: 30_000,
  })

  useEffect(() => {
    if (photosQuery.error) {
      toast.error(`读取相册失败: ${String(photosQuery.error)}`)
    }
  }, [photosQuery.error])

  const photos = useMemo(() => (activeAlbum?.exists ? (photosQuery.data ?? []) : []), [activeAlbum, photosQuery.data])

  const decryptionQuery = useQuery({
    queryKey: ['album', 'decrypt', selectedPhoto?.id ?? null, selectedPhoto?.uid ?? workspace?.activeUid ?? null],
    queryFn: () =>
      decryptPhoto(selectedPhoto!.path, selectedPhoto!.uid ?? workspace?.activeUid ?? null, workspace?.uids ?? []),
    enabled: Boolean(selectedPhoto && !selectedPhoto.isVideo),
    staleTime: 10 * 60_000,
  })

  const selectedDecryption = useMemo<PhotoDecryptionResult | null>(() => {
    if (!selectedPhoto || selectedPhoto.isVideo) return null
    if (decryptionQuery.data) return decryptionQuery.data
    if (decryptionQuery.error) {
      return {
        hasParams: false,
        notContained: false,
        matchedUid: null,
        error: String(decryptionQuery.error),
        camera: null,
        photography: null,
        nikki: null,
        dressing: null,
        interactions: null,
        multiPlayer: null,
        rawPhotoJson: null,
        rawCameraJson: null,
      }
    }
    return null
  }, [selectedPhoto, decryptionQuery.data, decryptionQuery.error])

  const loadAlbum = useCallback((album: AlbumSummary) => {
    preferredAlbumRef.current = album.id
    setActiveAlbumId(album.id)
    setSelectedPhoto(null)
    setLightboxPhotoId(null)
    setCheckedIds(new Set())
  }, [])

  const openWorkspaceRoot = useCallback(
    async (rootPath: string, requestedUid?: string | null, keepAlbumId?: string | null) => {
      preferredAlbumRef.current = keepAlbumId ?? null
      const nextTarget: WorkspaceTarget = { rootPath, uid: requestedUid ?? null }
      const sameTarget = workspaceTarget?.rootPath === nextTarget.rootPath && workspaceTarget?.uid === nextTarget.uid
      if (sameTarget) {
        await queryClient.invalidateQueries({ queryKey: ['album', 'workspace'] })
        await queryClient.invalidateQueries({ queryKey: ['album', 'photos'] })
      } else {
        setWorkspaceTarget(nextTarget)
      }
    },
    [queryClient, workspaceTarget]
  )

  const runAutoDiscover = useCallback(async () => {
    setDiscovering(true)
    try {
      const roots = await queryClient.fetchQuery({
        queryKey: ['album', 'roots'],
        queryFn: discoverGameRoots,
        staleTime: 0,
      })
      if (roots.length > 0) {
        await openWorkspaceRoot(roots[0].path)
        toast.success(`已找到 ${roots.length} 个游戏目录`)
      } else {
        const saved = getSavedRoot()
        if (saved) {
          await openWorkspaceRoot(saved)
        } else {
          toast.info('未自动检测到游戏目录，请手动选择文件夹')
        }
      }
    } catch (e) {
      toast.error(`查找目录失败: ${String(e)}`)
    } finally {
      setDiscovering(false)
    }
  }, [openWorkspaceRoot, queryClient])

  const visiblePhotos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const filtered = q ? photos.filter((p) => p.name.toLowerCase().includes(q)) : photos.slice()

    filtered.sort((a, b) => {
      switch (sortMode) {
        case 'oldest':
          return (a.modifiedMs ?? 0) - (b.modifiedMs ?? 0)
        case 'name':
          return a.name.localeCompare(b.name)
        case 'size':
          return (b.size ?? 0) - (a.size ?? 0)
        case 'newest':
        default:
          return (b.modifiedMs ?? 0) - (a.modifiedMs ?? 0)
      }
    })
    return filtered
  }, [photos, searchQuery, sortMode])

  const selectedIndex = useMemo(() => {
    if (!selectedPhoto) return -1
    return visiblePhotos.findIndex((p) => p.id === selectedPhoto.id)
  }, [selectedPhoto, visiblePhotos])

  const lightboxIndex = useMemo(() => {
    if (!lightboxPhotoId) return -1
    return visiblePhotos.findIndex((p) => p.id === lightboxPhotoId)
  }, [lightboxPhotoId, visiblePhotos])

  const lightboxOpen = lightboxIndex >= 0

  const openLightboxAt = useCallback((photo: PhotoItem) => {
    setLightboxPhotoId(photo.id)
  }, [])

  const closeLightbox = useCallback(() => {
    setLightboxPhotoId(null)
  }, [])

  const setLightboxIndex = useCallback(
    (nextIdx: number) => {
      const target = visiblePhotos[nextIdx]
      if (!target) return
      setLightboxPhotoId(target.id)
      setSelectedPhoto((prev) => (prev ? target : null))
    },
    [visiblePhotos]
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!keyboardEnabled || lightboxOpen) return
      if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') {
        return
      }
      if (e.key === 'Escape' && selectedPhoto) {
        setSelectedPhoto(null)
      } else if (e.key === 'ArrowLeft' && selectedIndex > 0) {
        setSelectedPhoto(visiblePhotos[selectedIndex - 1])
      } else if (e.key === 'ArrowRight' && selectedIndex >= 0 && selectedIndex < visiblePhotos.length - 1) {
        setSelectedPhoto(visiblePhotos[selectedIndex + 1])
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [keyboardEnabled, lightboxOpen, selectedPhoto, selectedIndex, visiblePhotos])

  const handlePickFolder = useCallback(async () => {
    const dir = await pickFolder('选择游戏目录或照片文件夹')
    if (dir) {
      await openWorkspaceRoot(dir)
    }
  }, [openWorkspaceRoot])

  const refreshCurrentWorkspace = useCallback(async () => {
    if (!workspace) return
    preferredAlbumRef.current = activeAlbumId
    await queryClient.invalidateQueries({ queryKey: ['album', 'workspace'] })
    await queryClient.invalidateQueries({ queryKey: ['album', 'photos'] })
  }, [workspace, activeAlbumId, queryClient])

  const handleExport = useCallback(async (targets: PhotoItem[]) => {
    if (targets.length === 0) return
    const dest = await pickFolder(`选择导出目录（共 ${targets.length} 张）`)
    if (!dest) return
    try {
      const res = await exportPhotos(
        targets.map((p) => p.path),
        dest
      )
      toast.success(`已导出 ${res.succeeded} 张${res.failed > 0 ? `，失败 ${res.failed} 张` : ''}`)
    } catch (e) {
      toast.error(`导出失败: ${String(e)}`)
    }
  }, [])

  const handleBackup = useCallback(
    async (targets: PhotoItem[]) => {
      if (!workspace?.isGameRoot || !workspace.activeUid || targets.length === 0) return
      try {
        const res = await backupPhotos(
          workspace.rootPath,
          workspace.activeUid,
          targets.map((p) => p.path)
        )
        toast.success(`已移出备份 ${res.succeeded} 张`)
        await refreshCurrentWorkspace()
      } catch (e) {
        toast.error(`移出备份失败: ${String(e)}`)
      }
    },
    [workspace, refreshCurrentWorkspace]
  )

  const handleRestore = useCallback(
    async (targets: PhotoItem[]) => {
      if (!workspace?.isGameRoot || !workspace.activeUid || targets.length === 0) return
      try {
        const res = await restorePhotos(
          workspace.rootPath,
          workspace.activeUid,
          targets.map((p) => p.path)
        )
        toast.success(`已恢复 ${res.succeeded} 张`)
        await refreshCurrentWorkspace()
      } catch (e) {
        toast.error(`恢复失败: ${String(e)}`)
      }
    },
    [workspace, refreshCurrentWorkspace]
  )

  const handleRecycle = useCallback(
    async (targets: PhotoItem[]) => {
      if (!workspace || !activeAlbum || activeAlbum.id === 'recycleBin' || targets.length === 0) return
      try {
        const res = await recyclePhotos(
          workspace.rootPath,
          activeAlbum.id,
          workspace.activeUid,
          targets.map((p) => p.path),
          activeAlbum.id === 'nikkiPhotosHighQuality' && chainDeleteLowQuality
        )
        toast.success(`已移入回收站 ${res.succeeded} 张`)
        await refreshCurrentWorkspace()
      } catch (e) {
        toast.error(`移入回收站失败: ${String(e)}`)
      }
    },
    [workspace, activeAlbum, chainDeleteLowQuality, refreshCurrentWorkspace]
  )

  const handleRestoreRecycled = useCallback(
    async (targets: PhotoItem[]) => {
      if (!workspace?.isGameRoot || activeAlbum?.id !== 'recycleBin' || targets.length === 0) return
      try {
        const res = await restoreRecycledPhotos(
          workspace.rootPath,
          targets.map((p) => p.path)
        )
        if (res.succeeded > 0) {
          toast.success(`已恢复 ${res.succeeded} 张${res.failed > 0 ? `，失败 ${res.failed} 张` : ''}`)
        } else if (res.errors.length > 0) {
          toast.error(`恢复失败: ${res.errors[0]}`)
        }
        await refreshCurrentWorkspace()
      } catch (e) {
        toast.error(`恢复失败: ${String(e)}`)
      }
    },
    [workspace, activeAlbum, refreshCurrentWorkspace]
  )

  const requestDeletePermanently = useCallback((targets: PhotoItem[]) => {
    if (targets.length === 0) return
    setPendingDeleteTargets(targets)
  }, [])

  const cancelDeletePermanently = useCallback(() => {
    if (!deletingPermanently) {
      setPendingDeleteTargets([])
    }
  }, [deletingPermanently])

  const confirmDeletePermanently = useCallback(async () => {
    if (!workspace?.isGameRoot || activeAlbum?.id !== 'recycleBin' || pendingDeleteTargets.length === 0) {
      setPendingDeleteTargets([])
      return
    }
    setDeletingPermanently(true)
    try {
      const res = await deleteRecycledPhotos(
        workspace.rootPath,
        pendingDeleteTargets.map((p) => p.path)
      )
      if (res.succeeded > 0) {
        toast.success(`已彻底删除 ${res.succeeded} 张${res.failed > 0 ? `，失败 ${res.failed} 张` : ''}`)
      } else if (res.errors.length > 0) {
        toast.error(`删除失败: ${res.errors[0]}`)
      }
      setPendingDeleteTargets([])
      await refreshCurrentWorkspace()
    } catch (e) {
      toast.error(`彻底删除失败: ${String(e)}`)
    } finally {
      setDeletingPermanently(false)
    }
  }, [workspace, activeAlbum, pendingDeleteTargets, refreshCurrentWorkspace])

  const handleReveal = useCallback((path: string) => {
    void revealInExplorer(path).catch((e) => toast.error(String(e)))
  }, [])

  const handleSetWallpaper = useCallback(async (path: string) => {
    try {
      await setDesktopWallpaper(path)
      toast.success('已设为电脑壁纸')
    } catch (e) {
      toast.error(String(e))
    }
  }, [])

  const toggleCheck = useCallback((photo: PhotoItem) => {
    setCheckedIds((prev) => {
      const next = new Set(prev)
      if (next.has(photo.id)) next.delete(photo.id)
      else next.add(photo.id)
      return next
    })
  }, [])

  const toggleBatchMode = useCallback(() => {
    setBatchMode((b) => {
      if (b) setCheckedIds(new Set())
      return !b
    })
  }, [])

  const selectAllVisible = useCallback(() => {
    setCheckedIds(new Set(visiblePhotos.map((p) => p.id)))
  }, [visiblePhotos])

  const clearSelection = useCallback(() => {
    setCheckedIds(new Set())
  }, [])

  const exitBatchMode = useCallback(() => {
    setBatchMode(false)
    setCheckedIds(new Set())
  }, [])

  const checkedPhotos = useMemo(() => visiblePhotos.filter((p) => checkedIds.has(p.id)), [visiblePhotos, checkedIds])

  const canBackupCurrent =
    workspace?.isGameRoot === true && activeAlbum?.id === 'nikkiPhotosHighQuality' && !!workspace.activeUid
  const isBackupAlbum =
    workspace?.isGameRoot === true && activeAlbum?.id === 'backupNikkiPhotos' && !!workspace.activeUid
  const isRecycleBin = workspace?.isGameRoot === true && activeAlbum?.id === 'recycleBin'

  const pendingAutoOpen = !workspaceTarget && rootsQuery.isSuccess && discoveredRoots.length > 0
  const initializing =
    !workspace &&
    (rootsQuery.isLoading || pendingAutoOpen || (Boolean(workspaceTarget?.rootPath) && workspaceQuery.isLoading))
  const scanning = discovering || workspaceQuery.isFetching
  const loadingPhotos = photosQuery.isLoading || (photosQuery.isFetching && photos.length === 0)
  const decrypting = Boolean(selectedPhoto && !selectedPhoto.isVideo && decryptionQuery.isFetching)

  return {
    discoveredRoots,
    workspace,
    activeAlbum,
    activeAlbumId,
    photosCount: photos.length,
    visiblePhotos,
    initializing,
    scanning,
    loadingPhotos,
    searchQuery,
    setSearchQuery,
    sortMode,
    setSortMode,
    layout,
    setLayout,
    columns,
    setColumns,
    chainDeleteLowQuality,
    setChainDeleteLowQuality,
    resetPreferences,
    batchMode,
    checkedIds,
    checkedPhotos,
    selectedPhoto,
    setSelectedPhoto,
    selectedIndex,
    lightboxIndex,
    lightboxOpen,
    openLightboxAt,
    closeLightbox,
    setLightboxIndex,
    decrypting,
    selectedDecryption,
    canBackupCurrent,
    isBackupAlbum,
    isRecycleBin,
    pendingDeleteTargets,
    deletingPermanently,
    loadAlbum,
    openWorkspaceRoot,
    runAutoDiscover,
    handlePickFolder,
    refreshCurrentWorkspace,
    handleExport,
    handleBackup,
    handleRestore,
    handleRecycle,
    handleRestoreRecycled,
    requestDeletePermanently,
    cancelDeletePermanently,
    confirmDeletePermanently,
    handleReveal,
    handleSetWallpaper,
    toggleCheck,
    toggleBatchMode,
    selectAllVisible,
    clearSelection,
    exitBatchMode,
  }
}

export type AlbumWorkspaceController = ReturnType<typeof useAlbumWorkspace>
