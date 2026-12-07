import { useCallback, useMemo } from 'react'
import type { AlbumWorkspaceController } from '@/features/album/model/use-album-workspace'
import { BatchDock } from '@/features/album/ui/batch-dock'
import { PhotoGrid, type PhotoContextActions } from '@/features/album/ui/photo-grid'
import { PhotoInspector } from '@/features/album/ui/photo-inspector'
import { TopHud } from '@/features/album/ui/top-hud'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog'
import type { PhotoItem } from '@/types/app-bindings'

interface GalleryPageProps {
  controller: AlbumWorkspaceController
  sidebarOpen: boolean
  onToggleSidebar: () => void
  onSetAsAvatar: (path: string) => void
  onCopyText: (text: string, label: string) => void
  onSharePhotos: (photos: PhotoItem[]) => void
  onOpenMobilePortal: () => void
}

export function GalleryPage({
  controller,
  sidebarOpen,
  onToggleSidebar,
  onSetAsAvatar,
  onCopyText,
  onSharePhotos,
  onOpenMobilePortal,
}: GalleryPageProps) {
  const {
    workspace,
    activeAlbum,
    photosCount,
    visiblePhotos,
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
    batchMode,
    checkedIds,
    checkedPhotos,
    selectedPhoto,
    setSelectedPhoto,
    selectedIndex,
    openLightboxAt,
    decrypting,
    selectedDecryption,
    canBackupCurrent,
    isBackupAlbum,
    isRecycleBin,
    pendingDeleteTargets,
    deletingPermanently,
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
  } = controller

  const handleToggleInspector = useCallback(() => {
    if (selectedPhoto) {
      setSelectedPhoto(null)
    } else if (visiblePhotos.length > 0) {
      setSelectedPhoto(visiblePhotos[0])
    }
  }, [selectedPhoto, visiblePhotos, setSelectedPhoto])

  const contextActions = useMemo<PhotoContextActions>(
    () => ({
      canBackup: canBackupCurrent,
      isBackupAlbum,
      isRecycleBin,
      canSetAvatar: Boolean(workspace?.activeUid),
      onExport: (photo, useBatch) => void handleExport(useBatch ? checkedPhotos : [photo]),
      onShareQr: (photo, useBatch) => onSharePhotos(useBatch ? checkedPhotos : [photo]),
      onBackup: (photo, useBatch) => void handleBackup(useBatch ? checkedPhotos : [photo]),
      onRestore: (photo, useBatch) => void handleRestore(useBatch ? checkedPhotos : [photo]),
      onRecycle: (photo, useBatch) => void handleRecycle(useBatch ? checkedPhotos : [photo]),
      onRestoreRecycled: (photo, useBatch) => void handleRestoreRecycled(useBatch ? checkedPhotos : [photo]),
      onDeletePermanently: (photo, useBatch) => requestDeletePermanently(useBatch ? checkedPhotos : [photo]),
      onSetAsAvatar: (photo) => onSetAsAvatar(photo.path),
      onSetWallpaper: (photo) => void handleSetWallpaper(photo.path),
      onReveal: handleReveal,
      onCopyText,
    }),
    [
      canBackupCurrent,
      isBackupAlbum,
      isRecycleBin,
      workspace?.activeUid,
      checkedPhotos,
      handleExport,
      onSharePhotos,
      handleBackup,
      handleRestore,
      handleRecycle,
      handleRestoreRecycled,
      requestDeletePermanently,
      onSetAsAvatar,
      handleSetWallpaper,
      handleReveal,
      onCopyText,
    ]
  )

  const showBatchDock = batchMode || checkedIds.size > 0

  return (
    <div className="flex min-w-0 flex-1 overflow-hidden">
      {/* Center Workspace: Single-Tier Toolbar + Virtualized Canvas + Canvas-Centered BatchDock */}
      <main className="@container relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopHud
          hasWorkspace={!!workspace}
          albumName={activeAlbum?.name ?? null}
          visibleCount={visiblePhotos.length}
          totalCount={photosCount}
          scanning={scanning}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={onToggleSidebar}
          inspectorOpen={!!selectedPhoto}
          onToggleInspector={handleToggleInspector}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          sortMode={sortMode}
          onSortChange={setSortMode}
          layout={layout}
          onLayoutChange={setLayout}
          columns={columns}
          onColumnsChange={setColumns}
          batchMode={batchMode}
          checkedCount={checkedIds.size}
          onToggleBatchMode={toggleBatchMode}
          onRefresh={() => void refreshCurrentWorkspace()}
          onOpenMobilePortal={onOpenMobilePortal}
          onBackgroundClick={() => {
            if (selectedPhoto) setSelectedPhoto(null)
          }}
        />

        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <PhotoGrid
            photos={visiblePhotos}
            loading={loadingPhotos}
            hasWorkspace={!!workspace}
            albumName={activeAlbum?.name ?? null}
            columns={columns}
            layout={layout}
            selectedId={selectedPhoto?.id ?? null}
            batchMode={batchMode}
            checkedIds={checkedIds}
            contextActions={contextActions}
            onSelectPhoto={(p) => setSelectedPhoto(p)}
            onBackgroundClick={() => {
              if (selectedPhoto) setSelectedPhoto(null)
            }}
            onOpenLightboxAt={openLightboxAt}
            onToggleCheck={toggleCheck}
            onAutoDiscover={() => void runAutoDiscover()}
            onPickFolder={() => void handlePickFolder()}
          />

          <PhotoInspector
            open={!!selectedPhoto}
            photo={selectedPhoto}
            currentIndex={selectedIndex}
            totalCount={visiblePhotos.length}
            decryption={selectedDecryption}
            decrypting={decrypting}
            canBackup={canBackupCurrent}
            isBackupAlbum={isBackupAlbum}
            isRecycleBin={isRecycleBin}
            onPrev={() => {
              if (selectedIndex > 0) {
                setSelectedPhoto(visiblePhotos[selectedIndex - 1])
              }
            }}
            onNext={() => {
              if (selectedIndex >= 0 && selectedIndex < visiblePhotos.length - 1) {
                setSelectedPhoto(visiblePhotos[selectedIndex + 1])
              }
            }}
            onClose={() => setSelectedPhoto(null)}
            onOpenLightbox={() => {
              if (selectedPhoto) openLightboxAt(selectedPhoto)
            }}
            onExportSingle={(p) => void handleExport([p])}
            onShareSingle={(p) => onSharePhotos([p])}
            onBackupSingle={(p) => void handleBackup([p])}
            onRestoreSingle={(p) => void handleRestore([p])}
            onRecycleSingle={(p) => void handleRecycle([p])}
            onRestoreRecycledSingle={(p) => void handleRestoreRecycled([p])}
            onDeletePermanentlySingle={(p) => requestDeletePermanently([p])}
            onReveal={handleReveal}
            onCopyText={onCopyText}
          />
        </div>

        <BatchDock
          visible={showBatchDock}
          selectedCount={checkedIds.size}
          totalCount={visiblePhotos.length}
          canBackup={canBackupCurrent}
          isBackupAlbum={isBackupAlbum}
          isRecycleBin={isRecycleBin}
          onSelectAll={selectAllVisible}
          onClearSelection={clearSelection}
          onExitBatch={exitBatchMode}
          onExport={() => void handleExport(checkedPhotos)}
          onShareQr={() => onSharePhotos(checkedPhotos)}
          onBackup={() => void handleBackup(checkedPhotos)}
          onRestore={() => void handleRestore(checkedPhotos)}
          onRecycle={() => void handleRecycle(checkedPhotos)}
          onRestoreRecycled={() => void handleRestoreRecycled(checkedPhotos)}
          onDeletePermanently={() => requestDeletePermanently(checkedPhotos)}
        />
      </main>

      <Dialog
        open={pendingDeleteTargets.length > 0}
        onOpenChange={(open) => {
          if (!open) cancelDeletePermanently()
        }}
      >
        <DialogContent className="max-w-sm space-y-4 p-5">
          <div className="space-y-1.5">
            <DialogTitle>彻底删除 {pendingDeleteTargets.length} 张照片？</DialogTitle>
            <DialogDescription className="leading-relaxed">
              这些文件将从磁盘永久移除，删除后无法恢复。
            </DialogDescription>
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="md" onClick={cancelDeletePermanently} disabled={deletingPermanently}>
              取消
            </Button>
            <Button
              variant="dangerSolid"
              size="md"
              onClick={() => void confirmDeletePermanently()}
              disabled={deletingPermanently}
            >
              {deletingPermanently ? '删除中...' : '彻底删除'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
