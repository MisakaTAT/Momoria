import { useSyncExternalStore } from 'react'
import { listen } from '@tauri-apps/api/event'
import { toast } from 'sonner'
import { getNikkiMetadata, refreshNikkiMetadata } from '@/features/album/api/album-api'
import { applyNikkiDict } from '@/shared/lib/nikki-dict'
import type { NikkiMetadataSnapshot } from '@/types/app-bindings'

interface NikkiMetadataState {
  snapshot: NikkiMetadataSnapshot | null
  refreshing: boolean
  lastMessage: string | null
  revision: number
}

let state: NikkiMetadataState = {
  snapshot: null,
  refreshing: false,
  lastMessage: null,
  revision: 0,
}

const listeners = new Set<() => void>()
const updatedListeners = new Set<() => void>()

function emitChange() {
  for (const listener of listeners) {
    listener()
  }
}

function emitWorkspaceUpdated() {
  for (const listener of updatedListeners) {
    listener()
  }
}

function isValidSnapshot(value: unknown): value is NikkiMetadataSnapshot {
  if (!value || typeof value !== 'object') return false
  const obj = value as Partial<NikkiMetadataSnapshot>
  return typeof obj.dataVersion === 'string' && typeof obj.source === 'string' && typeof obj.dict === 'object'
}

export function applyNikkiMetadataSnapshot(snapshot: NikkiMetadataSnapshot, notifyWorkspace = false): void {
  applyNikkiDict(snapshot.dict)
  state = {
    ...state,
    snapshot,
    revision: state.revision + 1,
  }
  emitChange()
  if (notifyWorkspace) {
    emitWorkspaceUpdated()
  }
}

export async function loadNikkiMetadataSnapshot(): Promise<NikkiMetadataSnapshot | null> {
  try {
    const snap = await getNikkiMetadata()
    if (!isValidSnapshot(snap)) return null
    applyNikkiMetadataSnapshot(snap, false)
    return snap
  } catch {
    return null
  }
}

export function subscribeBackendNikkiMetadataEvent(): () => void {
  let active = true
  let unlisten: (() => void) | null = null

  void listen<NikkiMetadataSnapshot>('nikki-metadata-updated', (event) => {
    if (!active || !isValidSnapshot(event.payload)) return
    applyNikkiMetadataSnapshot(event.payload, true)
  })
    .then((fn) => {
      if (active) {
        unlisten = fn
      } else {
        fn()
      }
    })
    .catch(() => {
      // 非 Tauri 环境忽略
    })

  return () => {
    active = false
    unlisten?.()
  }
}

export async function triggerRefreshNikkiMetadata(): Promise<void> {
  if (state.refreshing) return
  state = { ...state, refreshing: true }
  emitChange()

  try {
    const result = await refreshNikkiMetadata()
    if (!result || typeof result !== 'object' || !isValidSnapshot(result.snapshot)) {
      throw new Error('返回数据格式无效')
    }
    const updated = result.status === 'updated'
    applyNikkiMetadataSnapshot(result.snapshot, updated)
    state = {
      ...state,
      refreshing: false,
      lastMessage: result.message,
    }
    emitChange()

    if (result.status === 'updated' || result.status === 'up_to_date') {
      toast.success(result.message)
    } else {
      toast.error('同步游戏数据规则失败', { description: result.message })
    }
  } catch (error) {
    const message = String(error)
    state = {
      ...state,
      refreshing: false,
      lastMessage: message,
    }
    emitChange()
    toast.error('同步游戏数据规则失败', { description: message })
  }
}

export function onNikkiMetadataUpdated(listener: () => void): () => void {
  updatedListeners.add(listener)
  return () => {
    updatedListeners.delete(listener)
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): NikkiMetadataState {
  return state
}

export function formatMetadataSource(source: string | undefined): string {
  switch (source) {
    case 'remote':
      return '在线同步'
    case 'cached':
      return '本地缓存'
    case 'builtin':
    default:
      return '内置默认'
  }
}

export function useNikkiMetadata() {
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return {
    snapshot: current.snapshot,
    refreshing: current.refreshing,
    lastMessage: current.lastMessage,
    refresh: triggerRefreshNikkiMetadata,
    reload: loadNikkiMetadataSnapshot,
  }
}
