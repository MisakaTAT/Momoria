interface ContextMenuGuardOptions {
  isProd: boolean
  target?: Document | HTMLElement
}

export function installContextMenuGuard({ isProd, target = document }: ContextMenuGuardOptions) {
  if (!isProd) return

  target.addEventListener('contextmenu', (event) => {
    const el = event.target as HTMLElement | null
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) {
      return
    }
    event.preventDefault()
  })
}
