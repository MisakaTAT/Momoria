import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { mockIPC, clearMocks } from '@tauri-apps/api/mocks'
import type { Channel } from '@tauri-apps/api/core'
import type { DownloadEvent } from '@tauri-apps/plugin-updater'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SettingsDialog } from '@/features/album/ui/settings-dialog'

let root: Root
const change = vi.fn()
const props = {
  onOpenChange: change,
  theme: 'system',
  onThemeChange: change,
  layout: 'grid',
  onLayoutChange: change,
  columns: 3,
  onColumnsChange: change,
  sortMode: 'newest',
  onSortChange: change,
  chainDeleteLowQuality: true,
  onChainDeleteLowQualityChange: change,
  onResetPreferences: change,
} as const

function showSettings(open = true) {
  return act(async () => root.render(<SettingsDialog {...props} open={open} />))
}

function button(label: string) {
  const found = Array.from(document.querySelectorAll('button')).find((element) => element.textContent === label)
  expect(found, `按钮「${label}」`).toBeDefined()
  return found!
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot(document.createElement('div'))
})
afterEach(async () => {
  await act(async () => root.unmount())
  clearMocks()
  vi.unstubAllGlobals()
})

it('checks only on request and lets the user retry a failed check', async () => {
  const check = vi.fn().mockRejectedValueOnce('offline').mockResolvedValue(null)
  mockIPC((cmd) => (cmd === 'plugin:updater|check' ? check() : '1.0.0'))
  await showSettings()
  expect(document.body.textContent).not.toContain('检查更新')
  await act(async () => button('更新').click())
  expect(check).not.toHaveBeenCalled()
  await act(async () => button('检查更新').click())
  expect(document.body.textContent).toContain('检查更新失败')
  await act(async () => button('检查更新').click())
  expect(document.body.textContent).toContain('已是最新版本')
})

it('shows a release, retries installation, and retains download progress while settings are closed', async () => {
  let finish!: () => void
  const download = vi
    .fn()
    .mockRejectedValueOnce('connection lost')
    .mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
  mockIPC((cmd, args) => {
    if (cmd === 'plugin:updater|check')
      return { rid: 42, version: '1.1.0', date: '2026-10-20T12:00:00Z', body: '更新说明' }
    if (cmd === 'plugin:updater|download_and_install') {
      const channel = (args as { onEvent: Channel<DownloadEvent> }).onEvent
      channel.onmessage({ event: 'Started', data: { contentLength: 2048 } })
      channel.onmessage({ event: 'Progress', data: { chunkLength: 1024 } })
      return download()
    }
    return '1.0.0'
  })
  await showSettings()
  await act(async () => button('更新').click())
  await act(async () => button('检查更新').click())
  expect(document.body.textContent).toContain('发布于 2026/10/20')
  expect(download).not.toHaveBeenCalled()
  await act(async () => button('安装 1.1.0').click())
  await act(async () => button('安装 1.1.0').click())
  await act(async () => button('通用').click())
  expect(document.body.textContent).not.toContain('正在下载安装…')
  await act(async () => button('更新').click())
  await showSettings(false)
  await showSettings()
  expect(button('正在下载安装…').disabled).toBe(true)
  expect(document.body.textContent).toContain('1 KiB / 2 KiB (50%)')
  await act(async () => finish())
  expect(document.body.textContent).toContain('等待重启')
  expect(button('安装 1.1.0').disabled).toBe(true)
})
