import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { toast } from 'sonner'
import { runThemeTransition, useTheme } from '@/app/theme'
import { useAlbumWorkspace } from '@/features/album/model/use-album-workspace'
import { useUidProfiles } from '@/features/album/model/use-uid-profiles'
import { AlbumSidebar } from '@/features/album/ui/album-sidebar'
import { AvatarCropDialog } from '@/features/album/ui/avatar-crop-dialog'
import { PhotoLightbox } from '@/features/album/ui/photo-lightbox'
import { SettingsDialog } from '@/features/album/ui/settings-dialog'
import { WelcomeScreen } from '@/features/album/ui/welcome-screen'
import { useLanShare } from '@/features/lan-share/model/use-lan-share'
import { LanShareDialog } from '@/features/lan-share/ui/lan-share-dialog'
import { GalleryPage } from '@/pages/gallery-page'
import { GITHUB_REPO_URL } from '@/shared/lib/app-meta'
import type { PhotoItem, UidNicknameEntry } from '@/types/app-bindings'

export default function RootLayout() {
  const { theme, darkMode, setTheme, toggleDarkMode } = useTheme()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [cropImagePath, setCropImagePath] = useState<string | null>(null)
  const [lanDialogOpen, setLanDialogOpen] = useState(false)

  const controller = useAlbumWorkspace({
    keyboardEnabled: !settingsOpen && !cropImagePath && !lanDialogOpen,
  })

  const uidProfiles = useUidProfiles()

  const uidNicknames = useMemo<UidNicknameEntry[]>(() => {
    const uids = controller.workspace?.uids ?? []
    return uids.map((uid) => ({
      uid,
      nickname: uidProfiles.getProfile(uid).nickname,
    }))
  }, [controller.workspace?.uids, uidProfiles])

  const lanShare = useLanShare({
    workspace: controller.workspace,
    uidNicknames,
  })

  useEffect(() => {
    setLanDialogOpen(lanShare.open)
  }, [lanShare.open])

  const handleLanOpenChange = useCallback(
    (nextOpen: boolean) => {
      setLanDialogOpen(nextOpen)
      lanShare.setOpen(nextOpen)
    },
    [lanShare]
  )

  const handleSharePhotos = useCallback(
    (photos: PhotoItem[]) => {
      setLanDialogOpen(true)
      void lanShare.sharePhotos(photos, controller.activeAlbumId, controller.workspace?.activeUid ?? null)
    },
    [lanShare, controller.activeAlbumId, controller.workspace?.activeUid]
  )

  const handleOpenMobilePortal = useCallback(() => {
    setLanDialogOpen(true)
    void lanShare.openAlbumPortal()
  }, [lanShare])

  const handleSetUidNickname = useCallback(
    (uid: string, nickname: string) => {
      uidProfiles.setNickname(uid, nickname)
      toast.success(nickname.trim() ? '已更新自定义昵称' : '已清除自定义昵称')
    },
    [uidProfiles]
  )

  const handleRequestSetUidAvatar = useCallback(
    (path: string) => {
      if (!controller.workspace?.activeUid) return
      setCropImagePath(path)
    },
    [controller.workspace?.activeUid]
  )

  const handleConfirmCroppedAvatar = useCallback(
    (croppedDataUrl: string) => {
      const uid = controller.workspace?.activeUid
      if (!uid) return
      uidProfiles.setAvatar(uid, croppedDataUrl)
      setCropImagePath(null)
      toast.success('已更新当前账号头像')
    },
    [controller.workspace?.activeUid, uidProfiles]
  )

  const handleClearUidAvatar = useCallback(
    (uid: string) => {
      uidProfiles.setAvatar(uid, null)
      toast.success('已清除自定义头像')
    },
    [uidProfiles]
  )

  const handleToggleDark = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      const rect = event.currentTarget.getBoundingClientRect()
      runThemeTransition(
        {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        },
        toggleDarkMode
      )
    },
    [toggleDarkMode]
  )

  const handleResetPreferences = useCallback(() => {
    setTheme('system')
    controller.resetPreferences()
    toast.success('已恢复默认设置')
  }, [setTheme, controller])

  const handleOpenGithub = useCallback(() => {
    void openUrl(GITHUB_REPO_URL).catch(() => {
      toast.error('无法打开 GitHub 页面')
    })
  }, [])

  const handleCopyText = useCallback(async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`已复制${label}`)
    } catch {
      toast.error('复制失败')
    }
  }, [])

  const {
    discoveredRoots,
    workspace,
    activeAlbum,
    activeAlbumId,
    initializing,
    scanning,
    visiblePhotos,
    lightboxIndex,
    lightboxOpen,
    closeLightbox,
    setLightboxIndex,
    loadAlbum,
    openWorkspaceRoot,
    runAutoDiscover,
    handlePickFolder,
    handleReveal,
  } = controller

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-app)] text-[var(--ink-1)]">
      {workspace ? (
        <>
          <AlbumSidebar
            open={sidebarOpen}
            darkMode={darkMode}
            onToggleDark={handleToggleDark}
            discoveredRoots={discoveredRoots}
            workspace={workspace}
            activeAlbumId={activeAlbumId}
            activeDirectory={activeAlbum?.directory ?? null}
            scanning={scanning}
            getUidProfile={uidProfiles.getProfile}
            onSetUidNickname={handleSetUidNickname}
            onClearUidAvatar={handleClearUidAvatar}
            onSelectAlbum={loadAlbum}
            onSelectRoot={(p) => {
              void openWorkspaceRoot(p)
            }}
            onAutoDiscover={() => {
              void runAutoDiscover()
            }}
            onPickFolder={() => void handlePickFolder()}
            onSelectUid={(uid) => {
              void openWorkspaceRoot(workspace.rootPath, uid, activeAlbumId)
            }}
            onRevealDirectory={handleReveal}
            settingsOpen={settingsOpen}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenGithub={handleOpenGithub}
          />

          <GalleryPage
            controller={controller}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            onSetAsAvatar={handleRequestSetUidAvatar}
            onCopyText={(t, l) => void handleCopyText(t, l)}
            onSharePhotos={handleSharePhotos}
            onOpenMobilePortal={handleOpenMobilePortal}
          />

          <LanShareDialog
            open={lanShare.open}
            onOpenChange={handleLanOpenChange}
            loading={lanShare.loading}
            rotating={lanShare.rotating}
            serverInfo={lanShare.serverInfo}
            selectedIp={lanShare.selectedIp}
            mode={lanShare.mode}
            shareUrl={lanShare.shareUrl}
            onSelectIp={lanShare.handleSelectIp}
            onRefresh={() => void lanShare.refreshServerInfo()}
            onRotateToken={() => void lanShare.handleRotateToken()}
          />

          <AvatarCropDialog
            imagePath={cropImagePath}
            accountLabel={
              workspace.activeUid
                ? (uidProfiles.getProfile(workspace.activeUid).nickname ?? `UID ${workspace.activeUid}`)
                : null
            }
            onClose={() => setCropImagePath(null)}
            onConfirm={handleConfirmCroppedAvatar}
          />

          <PhotoLightbox
            open={lightboxOpen}
            photos={visiblePhotos}
            index={lightboxIndex >= 0 ? lightboxIndex : 0}
            onClose={closeLightbox}
            onIndexChange={setLightboxIndex}
          />
        </>
      ) : (
        <WelcomeScreen
          initializing={initializing}
          scanning={scanning}
          darkMode={darkMode}
          settingsOpen={settingsOpen}
          onToggleDark={handleToggleDark}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenGithub={handleOpenGithub}
          onAutoDiscover={() => {
            void runAutoDiscover()
          }}
          onPickFolder={() => {
            void handlePickFolder()
          }}
          onDropPath={(path) => {
            void openWorkspaceRoot(path)
          }}
        />
      )}

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        theme={theme}
        onThemeChange={setTheme}
        layout={controller.layout}
        onLayoutChange={controller.setLayout}
        columns={controller.columns}
        onColumnsChange={controller.setColumns}
        sortMode={controller.sortMode}
        onSortChange={controller.setSortMode}
        chainDeleteLowQuality={controller.chainDeleteLowQuality}
        onChainDeleteLowQualityChange={controller.setChainDeleteLowQuality}
        onResetPreferences={handleResetPreferences}
      />
    </div>
  )
}
