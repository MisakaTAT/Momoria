import { useEffect, useState } from 'react'
import { ArrowRight, Copy, Image, Images, Loader2, QrCode, Wifi, WifiOff } from 'lucide-react'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select'
import { commands, type LanShareInfo } from '@/types/app-bindings'

export type LanShareRequest =
  | { kind: 'photo'; title: string; path: string }
  | { kind: 'mobile'; title: string; root: string; uid: string | null; names: Record<string, string> }

interface LanShareDialogProps {
  request: LanShareRequest | null
  session: LanShareInfo | null
  onShareChange: (session: LanShareInfo | null) => void
  onClose: () => void
  onCopyLink: (url: string) => void
}

export function LanShareDialog({ request, session, onShareChange, onClose, onCopyLink }: LanShareDialogProps) {
  const [addresses, setAddresses] = useState<string[]>([])
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [networkError, setNetworkError] = useState('')
  const [networkLoading, setNetworkLoading] = useState(true)
  const [networkRefresh, setNetworkRefresh] = useState(0)
  const open = request !== null
  const single = request?.kind === 'photo'

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setNetworkLoading(true)
    setNetworkError('')
    void commands
      .lanShareAddresses()
      .then((items) => {
        if (cancelled) return
        setAddresses(items)
        setAddress((previous) => (items.includes(previous) ? previous : (items[0] ?? '')))
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setAddresses([])
        setAddress('')
        setNetworkError(String(error))
      })
      .finally(() => {
        if (!cancelled) setNetworkLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, networkRefresh])

  const start = async () => {
    if (!request || !address || busy) return
    setBusy(true)
    setError('')
    try {
      const info =
        request.kind === 'photo'
          ? await commands.startPhotoShare(address, request.path)
          : await commands.startMobileMomoria(address, request.root, request.uid, request.names)
      onShareChange(info)
    } catch (error) {
      setError(String(error))
    } finally {
      setBusy(false)
    }
  }

  const stop = async () => {
    setBusy(true)
    setError('')
    try {
      if (single) await commands.stopPhotoShare()
      else await commands.stopMobileMomoria()
      onShareChange(null)
      return true
    } catch (error) {
      setError(String(error))
      return false
    } finally {
      setBusy(false)
    }
  }

  const activeShare = session
  const title = single ? '扫码分享照片' : '移动端 Momoria'
  const canStart = request?.kind === 'photo' || Boolean(request?.root)
  const scopeTitle = activeShare?.title ?? request?.title
  const ScopeIcon = single ? Image : Images

  const close = async () => {
    if (busy) return
    if (single && activeShare && !(await stop())) return
    setError('')
    onClose()
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) void close()
      }}
    >
      <DialogContent className="max-w-[480px] gap-0 rounded-xl p-0" hideClose>
        <header className="flex shrink-0 items-center gap-3 border-b border-[var(--border-line)] px-5 py-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
            <QrCode aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <DialogTitle className="text-base leading-snug">{title}</DialogTitle>
            <DialogDescription className="mt-0.5 leading-relaxed text-[var(--ink-2)]">
              {activeShare
                ? '手机与电脑需连接同一局域网。'
                : single
                  ? '手机扫码可预览并下载这张照片。'
                  : '启动 HTTP 服务，在手机浏览器中浏览当前工作区。'}
            </DialogDescription>
          </div>
        </header>

        <div className="@container min-h-0 space-y-4 overflow-y-auto px-5 py-4">
          {(canStart || activeShare) && (
            <div className="flex items-center gap-3 rounded-lg border border-[var(--border-line)] bg-[var(--bg-app)]/55 px-3 py-2.5">
              <ScopeIcon aria-hidden="true" className="size-4 shrink-0 text-[var(--ink-2)]" />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] text-[var(--ink-2)]">{single ? '分享照片' : '开放的工作区'}</p>
                <p className="truncate text-[13px] font-medium" title={scopeTitle}>
                  {scopeTitle}
                </p>
              </div>
            </div>
          )}

          {activeShare ? (
            <>
              <div className="grid justify-items-center gap-4 rounded-lg border border-[var(--border-line)] bg-[var(--bg-app)]/55 p-3 @[325px]:grid-cols-[auto_minmax(0,1fr)] @[325px]:items-center @[325px]:justify-items-start">
                <img
                  src={activeShare.qrDataUrl}
                  alt={single ? '单张照片分享二维码' : '移动端 Momoria 二维码'}
                  draggable={false}
                  className="size-40 shrink-0 rounded-md bg-white [image-rendering:pixelated]"
                />
                <div className="space-y-1 text-center @[325px]:text-left">
                  <p className="text-sm font-medium">用手机相机扫码</p>
                  <p className="text-xs leading-relaxed text-[var(--ink-2)]">
                    也可以在手机浏览器打开下方链接。
                    {single
                      ? '关闭这个弹窗后，照片链接会失效。'
                      : '持有链接的设备可浏览该工作区。关闭弹窗后服务继续运行。'}
                  </p>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium" htmlFor="lan-share-link">
                  分享链接
                </label>
                <input
                  id="lan-share-link"
                  value={activeShare.url}
                  readOnly
                  onFocus={(event) => event.currentTarget.select()}
                  className="h-9 w-full rounded-md border border-[var(--border-line)] bg-[var(--bg-app)]/55 px-2.5 font-mono text-xs text-[var(--ink-2)] focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:outline-none"
                />
              </div>
            </>
          ) : canStart ? (
            <div className="space-y-3">
              {networkLoading ? (
                <p role="status" className="flex items-center gap-2 py-1 text-xs text-[var(--ink-2)]">
                  <Loader2 aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                  正在获取局域网地址…
                </p>
              ) : addresses.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex min-w-0 flex-1 items-start gap-2 text-xs leading-relaxed text-[var(--ink-2)]">
                    <WifiOff aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                    {networkError || '未找到可用的局域网 IPv4 地址。'}
                  </p>
                  <Button type="button" size="sm" onClick={() => setNetworkRefresh((value) => value + 1)}>
                    刷新地址
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-[var(--ink-2)]" htmlFor="lan-share-address">
                    <Wifi aria-hidden="true" className="size-3.5" />
                    局域网地址
                  </label>
                  <Select value={address} onValueChange={setAddress} disabled={busy}>
                    <SelectTrigger id="lan-share-address" className="h-8 w-auto font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {addresses.map((item) => (
                        <SelectItem key={item} value={item}>
                          {item}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          ) : (
            <p className="rounded-lg border border-[var(--border-line)] bg-[var(--bg-app)]/55 px-3 py-3 text-sm text-[var(--ink-2)]">
              请先在桌面端打开一个游戏目录或本地相册文件夹。
            </p>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-md bg-[var(--danger-soft)] px-3 py-2 text-xs leading-relaxed break-words text-[var(--danger)]"
            >
              {error}
            </p>
          )}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--border-line)] bg-[var(--bg-app)]/40 px-5 py-3">
          {activeShare ? (
            <>
              {!single && (
                <Button type="button" variant="danger" className="mr-auto" disabled={busy} onClick={() => void stop()}>
                  {busy && <Loader2 aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />}
                  停止服务
                </Button>
              )}
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void close()}>
                {single ? '关闭并停止分享' : '关闭'}
              </Button>
              <Button type="button" variant="primary" disabled={busy} onClick={() => onCopyLink(activeShare.url)}>
                <Copy aria-hidden="true" className="size-3.5" />
                复制链接
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void close()}>
                {canStart ? '取消' : '关闭'}
              </Button>
              {canStart && (
                <Button
                  type="button"
                  variant="primary"
                  disabled={!address || busy || networkLoading}
                  onClick={() => void start()}
                >
                  {single ? '生成分享二维码' : '启动移动端 Momoria'}
                  {busy ? (
                    <Loader2 aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                  ) : (
                    <ArrowRight aria-hidden="true" className="size-3.5" />
                  )}
                </Button>
              )}
            </>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  )
}
