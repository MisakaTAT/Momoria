import { convertFileSrc } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import {
  commands,
  type BatchOpResult,
  type ClearThumbnailCacheResult,
  type GameRootInfo,
  type NikkiMetadataSnapshot,
  type PhotoDecryptionResult,
  type PhotoItem,
  type RefreshNikkiMetadataResult,
  type ScanWorkspaceResult,
  type ThumbnailCacheStats,
} from '@/types/app-bindings'

export function toAssetUrl(filePath: string): string {
  return convertFileSrc(filePath)
}

export function toThumbUrl(photo: Pick<PhotoItem, 'path' | 'thumbnailPath' | 'isVideo'>): string {
  if (photo.isVideo) return toAssetUrl(photo.path)
  return convertFileSrc(photo.thumbnailPath ?? photo.path, 'thumb')
}

export async function pickFolder(title: string): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false,
    title,
  })
  return typeof selected === 'string' ? selected : null
}

export async function discoverGameRoots(): Promise<GameRootInfo[]> {
  return commands.discoverGameRoots()
}

export async function scanWorkspace(rootPath: string, uid?: string | null): Promise<ScanWorkspaceResult> {
  return commands.scanWorkspace(rootPath, uid ?? null)
}

export async function listAlbumPhotos(directory: string, albumId: string, uid?: string | null): Promise<PhotoItem[]> {
  return commands.listAlbumPhotos(directory, albumId, uid ?? null)
}

export async function decryptPhoto(
  filePath: string,
  uid?: string | null,
  candidateUids: string[] = []
): Promise<PhotoDecryptionResult> {
  return commands.decryptPhoto(filePath, uid ?? null, candidateUids)
}

export async function exportPhotos(paths: string[], destDir: string): Promise<BatchOpResult> {
  return commands.exportPhotos(paths, destDir)
}

export async function backupPhotos(gameRoot: string, uid: string, paths: string[]): Promise<BatchOpResult> {
  return commands.backupPhotos(gameRoot, uid, paths)
}

export async function restorePhotos(gameRoot: string, uid: string, paths: string[]): Promise<BatchOpResult> {
  return commands.restorePhotos(gameRoot, uid, paths)
}

export async function recyclePhotos(
  gameRoot: string,
  albumId: string,
  uid: string | null,
  paths: string[],
  chainDeleteLowQuality: boolean
): Promise<BatchOpResult> {
  return commands.recyclePhotos(gameRoot, albumId, uid, paths, chainDeleteLowQuality)
}

export async function restoreRecycledPhotos(gameRoot: string, paths: string[]): Promise<BatchOpResult> {
  return commands.restoreRecycledPhotos(gameRoot, paths)
}

export async function deleteRecycledPhotos(gameRoot: string, paths: string[]): Promise<BatchOpResult> {
  return commands.deleteRecycledPhotos(gameRoot, paths)
}

export async function revealInExplorer(path: string): Promise<void> {
  await commands.revealInExplorer(path)
}

export async function setDesktopWallpaper(path: string): Promise<void> {
  await commands.setDesktopWallpaper(path)
}

export async function getThumbnailCacheStats(): Promise<ThumbnailCacheStats> {
  return commands.getThumbnailCacheStats()
}

export async function clearThumbnailCache(): Promise<ClearThumbnailCacheResult> {
  return commands.clearThumbnailCache()
}

export async function getNikkiMetadata(): Promise<NikkiMetadataSnapshot> {
  return commands.getNikkiMetadata()
}

export async function refreshNikkiMetadata(): Promise<RefreshNikkiMetadataResult> {
  return commands.refreshNikkiMetadata()
}
