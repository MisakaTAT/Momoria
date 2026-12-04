import { useCallback, useState } from 'react'

export interface UidProfileData {
  nickname: string | null
  avatarPath: string | null
}

interface StoredUidEntry {
  nickname?: string
  avatarPath?: string
  customAvatarPath?: string
}

const STORAGE_KEY = 'nikki_uid_profiles'

function loadProfiles(): Record<string, StoredUidEntry> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, StoredUidEntry> = {}
    for (const [uid, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string') {
        const trimmed = value.trim()
        if (trimmed) result[uid] = { nickname: trimmed }
      } else if (value && typeof value === 'object') {
        const entry = value as StoredUidEntry
        const nickname = entry.nickname?.trim() || undefined
        const avatarPath = (entry.avatarPath ?? entry.customAvatarPath)?.trim() || undefined
        if (nickname || avatarPath) {
          result[uid] = { nickname, avatarPath }
        }
      }
    }
    return result
  } catch {
    return {}
  }
}

function saveProfiles(map: Record<string, StoredUidEntry>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // Ignore storage failures
  }
}

export function useUidProfiles() {
  const [profiles, setProfiles] = useState<Record<string, StoredUidEntry>>(loadProfiles)

  const getProfile = useCallback(
    (uid: string): UidProfileData => {
      const entry = profiles[uid]
      return {
        nickname: entry?.nickname?.trim() || null,
        avatarPath: entry?.avatarPath?.trim() || null,
      }
    },
    [profiles]
  )

  const setNickname = useCallback((uid: string, nickname: string) => {
    const trimmed = nickname.trim()
    setProfiles((prev) => {
      const current = prev[uid] ?? {}
      const nextEntry: StoredUidEntry = { ...current }
      if (trimmed) {
        nextEntry.nickname = trimmed
      } else {
        delete nextEntry.nickname
      }
      const next = { ...prev }
      if (nextEntry.nickname || nextEntry.avatarPath) {
        next[uid] = nextEntry
      } else {
        delete next[uid]
      }
      saveProfiles(next)
      return next
    })
  }, [])

  const setAvatar = useCallback((uid: string, avatarPath: string | null) => {
    const trimmed = avatarPath?.trim() || ''
    setProfiles((prev) => {
      const current = prev[uid] ?? {}
      const nextEntry: StoredUidEntry = { ...current }
      if (trimmed) {
        nextEntry.avatarPath = trimmed
      } else {
        delete nextEntry.avatarPath
      }
      const next = { ...prev }
      if (nextEntry.nickname || nextEntry.avatarPath) {
        next[uid] = nextEntry
      } else {
        delete next[uid]
      }
      saveProfiles(next)
      return next
    })
  }, [])

  return {
    getProfile,
    setNickname,
    setAvatar,
  }
}
