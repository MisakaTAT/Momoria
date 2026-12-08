import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveActiveInterface, type LanShareController } from '@/features/lan-share/model/use-lan-share'
import { LanSettingsPanel } from '@/features/lan-share/ui/lan-settings-panel'
import type { LanInterfaceInfo } from '@/types/app-bindings'

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn(async () => 'data:image/png;base64,FAKEQR'),
  },
}))

const INTERFACES: LanInterfaceInfo[] = [
  { name: 'en0', ip: '192.168.1.20', recommended: true },
  { name: 'eth0', ip: '10.0.0.15', recommended: false },
]

function createMockLan(overrides: Partial<LanShareController> = {}): LanShareController {
  return {
    enabled: false,
    toggling: false,
    open: false,
    setOpen: vi.fn(),
    loading: false,
    rotating: false,
    serverInfo: {
      running: false,
      port: 0,
      token: 'tok-123',
      hostName: 'TestMac',
      interfaces: INTERFACES,
      defaultIp: '192.168.1.20',
      error: null,
    },
    pinnedNic: null,
    activeInterface: INTERFACES[0],
    pinnedNicMissing: false,
    shareState: null,
    portalUrl: null,
    shareUrl: null,
    setEnabled: vi.fn(async () => undefined),
    setPinnedNic: vi.fn(),
    refreshServerInfo: vi.fn(async () => undefined),
    sharePhotos: vi.fn(async () => undefined),
    handleRotateToken: vi.fn(async () => undefined),
    ...overrides,
  }
}

describe('resolveActiveInterface', () => {
  it('picks the recommended/default interface in auto mode', () => {
    const result = resolveActiveInterface(INTERFACES, '192.168.1.20', null)
    expect(result).toEqual({ activeInterface: INTERFACES[0], pinnedNicMissing: false })
  })

  it('tracks a pinned interface by name even after DHCP IP renewal', () => {
    const renewed: LanInterfaceInfo[] = [
      { name: 'en0', ip: '192.168.1.20', recommended: true },
      { name: 'eth0', ip: '10.0.0.99', recommended: false },
    ]
    const result = resolveActiveInterface(renewed, '192.168.1.20', { name: 'eth0', ip: '10.0.0.15' })
    expect(result).toEqual({ activeInterface: renewed[1], pinnedNicMissing: false })
  })

  it('reports pinnedNicMissing instead of silently falling back when the pinned NIC is offline', () => {
    const result = resolveActiveInterface(INTERFACES, '192.168.1.20', { name: 'wlan2', ip: '192.168.50.8' })
    expect(result).toEqual({ activeInterface: null, pinnedNicMissing: true })
  })
})

describe('LanSettingsPanel', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    vi.unstubAllGlobals()
  })

  it('hides portal QR and token rotation when disabled and toggles service on click', async () => {
    const lan = createMockLan({ enabled: false })
    await act(async () => {
      root.render(<LanSettingsPanel lan={lan} />)
    })

    expect(container.textContent).not.toContain('手机访问')
    expect(container.textContent).not.toContain('重置令牌')

    const toggle = container.querySelector<HTMLButtonElement>('button[role="switch"]')
    expect(toggle?.getAttribute('aria-checked')).toBe('false')

    await act(async () => {
      toggle?.click()
    })
    expect(lan.setEnabled).toHaveBeenCalledWith(true)
  })

  it('shows running port badge, portal QR address, and token reset when enabled', async () => {
    const lan = createMockLan({
      enabled: true,
      serverInfo: {
        running: true,
        port: 18923,
        token: 'tok-123',
        hostName: 'TestMac',
        interfaces: INTERFACES,
        defaultIp: '192.168.1.20',
        error: null,
      },
      activeInterface: INTERFACES[1],
      pinnedNic: { name: 'eth0', ip: '10.0.0.15' },
      portalUrl: 'http://10.0.0.15:18923/?t=tok-123',
    })

    await act(async () => {
      root.render(<LanSettingsPanel lan={lan} />)
    })

    expect(container.textContent).toContain(':18923')
    expect(container.textContent).toContain('http://10.0.0.15:18923')
    expect(container.textContent).toContain('eth0')
    expect(container.textContent).toContain('重置令牌')

    const rotateBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('重置令牌'))
    await act(async () => {
      rotateBtn?.click()
    })
    expect(lan.handleRotateToken).toHaveBeenCalledTimes(1)
  })

  it('warns clearly when a pinned interface is offline', async () => {
    const lan = createMockLan({
      enabled: true,
      serverInfo: {
        running: true,
        port: 18923,
        token: 'tok-123',
        hostName: 'TestMac',
        interfaces: INTERFACES,
        defaultIp: '192.168.1.20',
        error: null,
      },
      pinnedNic: { name: 'wlan2', ip: '192.168.50.8' },
      activeInterface: null,
      pinnedNicMissing: true,
      portalUrl: null,
    })

    await act(async () => {
      root.render(<LanSettingsPanel lan={lan} />)
    })

    expect(container.textContent).toContain('接口「wlan2」未连接')
  })
})
