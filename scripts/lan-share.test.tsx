import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LanShareDialog, type LanShareRequest } from '@/features/album/ui/lan-share-dialog'
import type { LanShareInfo } from '@/types/app-bindings'

let root: Root
let container: HTMLDivElement
const address = '192.168.0.20'
const info = { url: `http://${address}:43120/s/test/`, title: '分享内容', qrDataUrl: 'data:image/png;base64,test' }
const photo: LanShareRequest = { kind: 'photo', title: 'photo.png', path: '/album-a/photo.png' }
const mobile: LanShareRequest = {
  kind: 'mobile',
  title: '暖暖',
  root: '/game',
  uid: '12345',
  names: { '12345': '小号' },
}

function Sharing({ request }: { request: LanShareRequest }) {
  const [open, setOpen] = useState(true)
  const [session, setSession] = useState<LanShareInfo | null>(null)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        重新打开
      </button>
      <LanShareDialog
        request={open ? request : null}
        session={session}
        onShareChange={setSession}
        onClose={() => setOpen(false)}
        onCopyLink={() => {}}
      />
    </>
  )
}

function button(text: string) {
  const result = [...document.querySelectorAll('button')].find((element) => element.textContent === text)
  expect(result, `按钮「${text}」`).toBeDefined()
  return result!
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  clearMocks()
  vi.unstubAllGlobals()
})

it.each([
  ['关闭按钮', () => button('关闭并停止分享').click()],
  ['Escape', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
])('revokes the photo link when the dialog closes via %s', async (_method, close) => {
  const invoke = vi.fn((command: string, _args: unknown) => {
    if (command === 'lan_share_addresses') return [address]
    if (command === 'start_photo_share') return info
  })
  mockIPC(invoke)

  await act(async () => root.render(<Sharing request={photo} />))
  expect(invoke).not.toHaveBeenCalledWith('start_photo_share', expect.anything())
  await act(async () => button('生成分享二维码').click())
  expect(invoke).toHaveBeenCalledWith('start_photo_share', { address, path: photo.path })
  expect(document.querySelector<HTMLInputElement>('#lan-share-link')?.value).toBe(info.url)
  await act(async () => close())
  expect(invoke).toHaveBeenCalledWith('stop_photo_share', {})
  expect(document.querySelector('[role="dialog"]')).toBeNull()
})

it('keeps mobile Momoria running after closing and stops it only on request', async () => {
  const invoke = vi.fn((command: string, _args: unknown) => {
    if (command === 'lan_share_addresses') return [address]
    if (command === 'start_mobile_momoria') return info
  })
  mockIPC(invoke)

  await act(async () => root.render(<Sharing request={mobile} />))
  await act(async () => button('启动移动端 Momoria').click())
  expect(invoke).toHaveBeenCalledWith('start_mobile_momoria', {
    address,
    root: mobile.root,
    uid: mobile.uid,
    names: mobile.names,
  })
  await act(async () => button('关闭').click())
  expect(invoke.mock.calls.some(([command]) => command.startsWith('stop_'))).toBe(false)
  await act(async () => button('重新打开').click())
  expect(document.querySelector<HTMLInputElement>('#lan-share-link')?.value).toBe(info.url)
  await act(async () => button('停止服务').click())
  expect(invoke).toHaveBeenCalledWith('stop_mobile_momoria', {})
  expect(document.querySelector('#lan-share-link')).toBeNull()
})
