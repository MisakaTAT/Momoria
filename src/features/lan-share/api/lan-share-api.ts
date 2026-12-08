import {
  commands,
  type CreateLanShareResult,
  type LanServerInfo,
  type LanShareItemInput,
  type PhotoItem,
  type UidNicknameEntry,
} from '@/types/app-bindings'

export function toLanShareItemInput(photo: PhotoItem): LanShareItemInput {
  return {
    path: photo.path,
    thumbnailPath: photo.thumbnailPath ?? null,
    name: photo.name,
    albumId: photo.albumId,
    uid: photo.uid ?? null,
    size: photo.size ?? 0,
    modifiedMs: photo.modifiedMs ?? 0,
    ext: photo.ext,
    isVideo: photo.isVideo,
    width: photo.width,
    height: photo.height,
  }
}

export function buildMobileShareUrl(params: {
  ip: string
  port: number
  token: string
  shareId?: string | null
}): string {
  const query = new URLSearchParams()
  query.set('t', params.token)
  if (params.shareId) {
    query.set('share', params.shareId)
  }
  return `http://${params.ip}:${params.port}/?${query.toString()}`
}

export async function getLanServerInfo(): Promise<LanServerInfo> {
  return commands.getLanServerInfo()
}

export async function startLanServer(): Promise<LanServerInfo> {
  return commands.startLanServer()
}

export async function stopLanServer(): Promise<LanServerInfo> {
  return commands.stopLanServer()
}

export async function syncLanWorkspace(
  rootPath: string | null,
  activeUid: string | null,
  uidNicknames: UidNicknameEntry[]
): Promise<void> {
  await commands.syncLanWorkspace(rootPath, activeUid, uidNicknames)
}

export async function createLanShare(
  photos: PhotoItem[],
  albumId: string | null,
  uid: string | null
): Promise<CreateLanShareResult> {
  return commands.createLanShare(photos.map(toLanShareItemInput), albumId, uid)
}

export async function rotateLanToken(): Promise<LanServerInfo> {
  return commands.rotateLanToken()
}
