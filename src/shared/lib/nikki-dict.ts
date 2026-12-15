import { useSyncExternalStore } from 'react'
import dayjs from 'dayjs'
import prettyBytes from 'pretty-bytes'
import builtinNikkiMetadata from '@metadata/nikki-metadata.json'
import type { NikkiDictData } from '@/types/app-bindings'

function toNumericMap(source?: Record<string, string>): Record<number, string> {
  const result: Record<number, string> = {}
  if (!source) return result
  for (const [rawKey, value] of Object.entries(source)) {
    const key = Number(rawKey)
    if (Number.isInteger(key) && typeof value === 'string' && value.trim()) {
      result[key] = value.trim()
    }
  }
  return result
}

function toStringMap(source?: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {}
  if (!source) return result
  for (const [key, value] of Object.entries(source)) {
    if (key.trim() && typeof value === 'string' && value.trim()) {
      result[key.trim()] = value.trim()
    }
  }
  return result
}

const initialDict: NikkiDictData = builtinNikkiMetadata.dict

export const APERTURE_MAP: Record<number, string> = toNumericMap(initialDict.apertures)
export const FILTER_MAP: Record<string, string> = toStringMap(initialDict.filters)
export const LIGHT_MAP: Record<string, string> = toStringMap(initialDict.lights)
export const WEATHER_MAP: Record<number, string> = toNumericMap(initialDict.weathers)
export const PHOTO_MODE_MAP: Record<number, string> = toNumericMap(initialDict.photoModes)
export const WIND_INTENSITY_MAP: Record<number, string> = toNumericMap(initialDict.windIntensities)
export const WIND_DIRECTION_MAP: Record<number, string> = toNumericMap(initialDict.windDirections)
export const CLOTH_TYPE_MAP: Record<number, string> = toNumericMap(initialDict.clothTypes)
export const CLOTH_STATE_MAP: Record<number, string> = toNumericMap(initialDict.clothStates)
export const EUREKA_ATTACHMENT_MAP: Record<number, string> = toNumericMap(initialDict.eurekaAttachments)
export const TASK_TYPE_MAP: Record<string, string> = toStringMap(initialDict.taskTypes)
export const WORLD_MAP: Record<number, string> = toNumericMap(initialDict.worlds)

export function formatAperture(section: number): string {
  return APERTURE_MAP[section] ?? `挡位 ${section}`
}

export function formatFilter(id: string): string {
  return FILTER_MAP[id] ?? id
}

export function formatLight(id: string): string {
  return LIGHT_MAP[id] ?? id
}

export function formatWeather(code: number | null): string {
  if (code === null || code === undefined) return '未知'
  return WEATHER_MAP[code] ?? `天气 #${code}`
}

export function formatClothType(code: number): string {
  return CLOTH_TYPE_MAP[code] ?? `部位 #${code}`
}

export function formatClothState(state: number): string {
  return CLOTH_STATE_MAP[state] ?? `状态 ${state}`
}

export function formatWorld(worldId: number): string {
  return WORLD_MAP[worldId] ?? `W${worldId}`
}

export function formatFileSize(bytes: number | null | undefined): string {
  const safe = typeof bytes === 'number' && Number.isFinite(bytes) && bytes >= 0 ? bytes : 0
  return prettyBytes(safe, { maximumFractionDigits: 2 })
}

export function formatTimestamp(ms: number | null | undefined): string {
  if (!ms) return '—'
  return dayjs(ms).format('YYYY-MM-DD HH:mm')
}

let dictVersion = 0
const dictListeners = new Set<() => void>()

function mergeNumericMap(target: Record<number, string>, source?: Record<string, string>) {
  if (!source) return
  for (const [rawKey, value] of Object.entries(source)) {
    const key = Number(rawKey)
    if (Number.isInteger(key) && typeof value === 'string' && value.trim()) {
      target[key] = value.trim()
    }
  }
}

function mergeStringMap(target: Record<string, string>, source?: Record<string, string>) {
  if (!source) return
  for (const [key, value] of Object.entries(source)) {
    if (key.trim() && typeof value === 'string' && value.trim()) {
      target[key.trim()] = value.trim()
    }
  }
}

export function applyNikkiDict(dict: NikkiDictData | null | undefined): void {
  if (!dict || typeof dict !== 'object') return
  mergeNumericMap(APERTURE_MAP, dict.apertures)
  mergeStringMap(FILTER_MAP, dict.filters)
  mergeStringMap(LIGHT_MAP, dict.lights)
  mergeNumericMap(WEATHER_MAP, dict.weathers)
  mergeNumericMap(PHOTO_MODE_MAP, dict.photoModes)
  mergeNumericMap(WIND_INTENSITY_MAP, dict.windIntensities)
  mergeNumericMap(WIND_DIRECTION_MAP, dict.windDirections)
  mergeNumericMap(CLOTH_TYPE_MAP, dict.clothTypes)
  mergeNumericMap(CLOTH_STATE_MAP, dict.clothStates)
  mergeNumericMap(EUREKA_ATTACHMENT_MAP, dict.eurekaAttachments)
  mergeStringMap(TASK_TYPE_MAP, dict.taskTypes)
  mergeNumericMap(WORLD_MAP, dict.worlds)

  dictVersion += 1
  for (const listener of dictListeners) {
    listener()
  }
}

function subscribeNikkiDict(listener: () => void): () => void {
  dictListeners.add(listener)
  return () => {
    dictListeners.delete(listener)
  }
}

function getNikkiDictVersion(): number {
  return dictVersion
}

export function useNikkiDictVersion(): number {
  return useSyncExternalStore(subscribeNikkiDict, getNikkiDictVersion, getNikkiDictVersion)
}
