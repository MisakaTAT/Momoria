import type { NikkiMetadataSnapshot, PhotoDecryptionResult } from '@/types/app-bindings'

export interface MobileUid {
  uid: string
  nickname: string | null
}

export interface MobileInfo {
  hostName: string
  hasWorkspace: boolean
  isGameRoot: boolean
  uids: MobileUid[]
  activeUid: string | null
}

export interface MobileAlbum {
  id: string
  name: string
  category: string
  requiresUid: boolean
  supportsDecryption: boolean
  count: number
}

export interface MobileWorkspace {
  isGameRoot: boolean
  uids: MobileUid[]
  activeUid: string | null
  albums: MobileAlbum[]
  totalPhotos: number
}

export interface MobilePhoto {
  photoId: string
  name: string
  albumId: string
  uid: string | null
  size: number
  modifiedMs: number
  ext: string
  isVideo: boolean
  width: number
  height: number
  hasThumb: boolean
}

export interface MobileShare {
  shareId: string
  albumId: string | null
  uid: string | null
  createdAtMs: number
  items: MobilePhoto[]
}

export class UnauthorizedError extends Error {
  constructor(message = '访问令牌无效或已过期，请在电脑端重新扫码') {
    super(message)
    this.name = 'UnauthorizedError'
  }
}

const TOKEN_STORAGE_KEY = 'momoria_mobile_token'

export function resolveSessionToken(): string | null {
  const params = new URLSearchParams(window.location.search)
  const fromUrl = params.get('t')?.trim()
  if (fromUrl) {
    try {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, fromUrl)
    } catch {
      // Ignore storage failures
    }
    return fromUrl
  }
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY)?.trim() || null
  } catch {
    return null
  }
}

export function resolveInitialShareId(): string | null {
  const params = new URLSearchParams(window.location.search)
  return params.get('share')?.trim() || null
}

async function apiGetJson<T>(path: string, token: string): Promise<T> {
  const res = await fetch(path, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
  if (res.status === 401) {
    throw new UnauthorizedError()
  }
  if (!res.ok) {
    let message = `请求失败 (${res.status})`
    try {
      const payload = (await res.json()) as { error?: string; message?: string }
      message = payload.message || payload.error || message
    } catch {
      // Ignore parse errors
    }
    throw new Error(message)
  }
  return (await res.json()) as T
}

export function fetchMobileInfo(token: string): Promise<MobileInfo> {
  return apiGetJson<MobileInfo>('/api/info', token)
}

export function fetchMobileMetadata(token: string): Promise<NikkiMetadataSnapshot> {
  return apiGetJson<NikkiMetadataSnapshot>('/api/metadata', token)
}

export function fetchMobileWorkspace(token: string, uid?: string | null): Promise<MobileWorkspace> {
  const qs = uid ? `?uid=${encodeURIComponent(uid)}` : ''
  return apiGetJson<MobileWorkspace>(`/api/workspace${qs}`, token)
}

export function fetchMobileAlbumPhotos(token: string, albumId: string, uid?: string | null): Promise<MobilePhoto[]> {
  const qs = uid ? `?uid=${encodeURIComponent(uid)}` : ''
  return apiGetJson<MobilePhoto[]>(`/api/albums/${encodeURIComponent(albumId)}/photos${qs}`, token)
}

export function fetchMobileShare(token: string, shareId: string): Promise<MobileShare> {
  return apiGetJson<MobileShare>(`/api/shares/${encodeURIComponent(shareId)}`, token)
}

export function fetchMobilePhotoMeta(token: string, photoId: string): Promise<PhotoDecryptionResult> {
  return apiGetJson<PhotoDecryptionResult>(`/api/photos/${encodeURIComponent(photoId)}/meta`, token)
}

export function buildThumbUrl(photoId: string, token: string): string {
  return `/api/photos/${encodeURIComponent(photoId)}/thumb?t=${encodeURIComponent(token)}`
}

export function buildRawUrl(photoId: string, token: string, download = false): string {
  const qs = new URLSearchParams({ t: token })
  if (download) qs.set('download', '1')
  return `/api/photos/${encodeURIComponent(photoId)}/raw?${qs.toString()}`
}

export function buildShareArchiveUrl(shareId: string, token: string): string {
  return `/api/shares/${encodeURIComponent(shareId)}/archive.zip?t=${encodeURIComponent(token)}`
}
