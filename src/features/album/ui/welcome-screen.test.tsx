import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WelcomeScreen } from '@/features/album/ui/welcome-screen'
import { TooltipProvider } from '@/shared/ui/tooltip'

type DragDropHandler = (event: {
  payload:
    | { type: 'enter'; paths: string[]; position: { x: number; y: number } }
    | { type: 'over'; position: { x: number; y: number } }
    | { type: 'drop'; paths: string[]; position: { x: number; y: number } }
    | { type: 'leave' }
}) => void

const mockUnlisten = vi.fn()
let capturedDragHandler: DragDropHandler | null = null

vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: vi.fn(async (handler: DragDropHandler) => {
      capturedDragHandler = handler
      return mockUnlisten
    }),
  }),
}))

let container: HTMLDivElement
let root: Root

async function renderWelcome(overrides: Partial<React.ComponentProps<typeof WelcomeScreen>> = {}) {
  const props: React.ComponentProps<typeof WelcomeScreen> = {
    initializing: false,
    scanning: false,
    darkMode: false,
    settingsOpen: false,
    onToggleDark: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenGithub: vi.fn(),
    onAutoDiscover: vi.fn(),
    onPickFolder: vi.fn(),
    onDropPath: vi.fn(),
    ...overrides,
  }

  await act(async () => {
    root.render(
      <TooltipProvider>
        <WelcomeScreen {...props} />
      </TooltipProvider>
    )
  })
  return props
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  capturedDragHandler = null
  mockUnlisten.mockClear()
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

describe('WelcomeScreen', () => {
  it('shows a quiet loading state during startup initialization without flashing action buttons', async () => {
    await renderWelcome({ initializing: true })

    expect(container.textContent).toContain('正在检测相册目录…')
    expect(container.textContent).not.toContain('自动检测游戏目录')
    expect(container.textContent).not.toContain('选择文件夹')
  })

  it('renders a single unified pair of folder actions and top-right utility buttons', async () => {
    const props = await renderWelcome()

    const autoButtons = Array.from(container.querySelectorAll('button')).filter((b) =>
      b.textContent?.includes('自动检测游戏目录')
    )
    const pickButtons = Array.from(container.querySelectorAll('button')).filter((b) =>
      b.textContent?.includes('选择文件夹')
    )
    expect(autoButtons).toHaveLength(1)
    expect(pickButtons).toHaveLength(1)

    await act(async () => {
      autoButtons[0].click()
      pickButtons[0].click()
    })
    expect(props.onAutoDiscover).toHaveBeenCalledTimes(1)
    expect(props.onPickFolder).toHaveBeenCalledTimes(1)

    const themeBtn = container.querySelector<HTMLButtonElement>('button[aria-label="切换至星海夜幕"]')
    const settingsBtn = container.querySelector<HTMLButtonElement>('button[aria-label="设置"]')
    const githubBtn = container.querySelector<HTMLButtonElement>('button[aria-label="GitHub"]')
    expect(themeBtn).not.toBeNull()
    expect(settingsBtn).not.toBeNull()
    expect(githubBtn).not.toBeNull()

    await act(async () => {
      themeBtn?.click()
      settingsBtn?.click()
      githubBtn?.click()
    })
    expect(props.onToggleDark).toHaveBeenCalledTimes(1)
    expect(props.onOpenSettings).toHaveBeenCalledTimes(1)
    expect(props.onOpenGithub).toHaveBeenCalledTimes(1)
  })

  it('disables action buttons while scanning', async () => {
    await renderWelcome({ scanning: true })

    const autoBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('自动检测游戏目录')
    )
    const pickBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('选择文件夹'))
    expect(autoBtn?.disabled).toBe(true)
    expect(pickBtn?.disabled).toBe(true)
  })

  it('toggles drop overlay on drag events and opens the first dropped path', async () => {
    const props = await renderWelcome()
    expect(capturedDragHandler).not.toBeNull()

    await act(async () => {
      capturedDragHandler?.({
        payload: { type: 'enter', paths: ['/tmp/X6Game'], position: { x: 100, y: 100 } },
      })
    })
    expect(container.textContent).toContain('松开以打开目录')

    await act(async () => {
      capturedDragHandler?.({ payload: { type: 'leave' } })
    })
    expect(container.textContent).not.toContain('松开以打开目录')

    await act(async () => {
      capturedDragHandler?.({
        payload: { type: 'enter', paths: ['/tmp/X6Game', '/tmp/Other'], position: { x: 100, y: 100 } },
      })
      capturedDragHandler?.({
        payload: { type: 'drop', paths: ['/tmp/X6Game', '/tmp/Other'], position: { x: 100, y: 100 } },
      })
    })
    expect(container.textContent).not.toContain('松开以打开目录')
    expect(props.onDropPath).toHaveBeenCalledWith('/tmp/X6Game')

    await act(async () => {
      root.unmount()
    })
    expect(mockUnlisten).toHaveBeenCalledTimes(1)
  })
})
