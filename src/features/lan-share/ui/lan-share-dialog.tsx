import React, { useEffect, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import QRCode from 'qrcode'
import { Check, Copy, ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import type { LanShareMode } from '@/features/lan-share/model/use-lan-share'
import { formatFileSize } from '@/shared/lib/nikki-dict'
import { cn } from '@/shared/lib/utils'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select'
import type { LanServerInfo } from '@/types/app-bindings'

interface LanShareDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  loading: boolean
  rotating: boolean
  serverInfo: LanServerInfo | null
  selectedIp: string | null
  mode: LanShareMode
  shareUrl: string | null
  onSelectIp: (ip: string) => void
  onRefresh: () => void
  onRotateToken: () => void
}

export const LanShareDialog: React.FC<LanShareDialogProps> = ({
  open,
  onOpenChange,
  loading,
  rotating,
  serverInfo,
  selectedIp,
  mode,
  shareUrl,
  onSelectIp,
  onRefresh,
  onRotateToken,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!shareUrl) {
      setQrDataUrl(null)
      return
    }
    let cancelled = false
    void QRCode.toDataURL(shareUrl, {
      width: 480,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#1e1d1b',
        light: '#ffffff',
      },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl)
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null)
      })
    return () => {
      cancelled = true
    }
  }, [shareUrl])

  const handleCopyUrl = async () => {
    if (!shareUrl) return
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      toast.success('已复制链接')
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      toast.error('复制失败')
    }
  }

  const handleOpenInBrowser = async () => {
    if (!shareUrl) return
    try {
      await openUrl(shareUrl)
    } catch {
      toast.error('无法打开浏览器')
    }
  }

  const isSingle = mode.kind === 'photos' && mode.photos.length === 1
  const title = mode.kind === 'portal' ? '扫码访问相册' : isSingle ? '扫码传图' : `扫码传图 (${mode.photos.length} 张)`

  const description =
    mode.kind === 'portal'
      ? '同一 Wi-Fi 下手机扫码打开'
      : isSingle
        ? `${mode.photos[0].name} · ${formatFileSize(mode.photos[0].size)}`
        : `共 ${formatFileSize(mode.totalBytes)} · 同一 Wi-Fi 下手机扫码`

  const interfaces = serverInfo?.interfaces ?? []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[310px] max-w-[90vw] gap-4 p-5">
        <div className="pr-7">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="mt-1 truncate" title={description}>
            {description}
          </DialogDescription>
        </div>

        {/* QR Code */}
        <div className="flex flex-col items-center">
          {loading && !qrDataUrl ? (
            <div className="flex h-[220px] w-[220px] items-center justify-center rounded-[8px] border border-[var(--border-line)] bg-[var(--bg-app)]">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--ink-3)]" />
            </div>
          ) : serverInfo?.error ? (
            <div className="flex h-[200px] w-full flex-col items-center justify-center gap-1.5 text-center">
              <p className="text-xs font-medium text-[var(--danger)]">局域网服务未启动</p>
              <p className="text-[11px] text-[var(--ink-3)]">{serverInfo.error}</p>
            </div>
          ) : !selectedIp || !qrDataUrl ? (
            <div className="flex h-[200px] w-full flex-col items-center justify-center gap-2 text-center">
              <p className="text-xs text-[var(--ink-2)]">未检测到局域网地址</p>
              <button
                type="button"
                onClick={onRefresh}
                className="cursor-pointer text-xs text-[var(--accent)] hover:underline"
              >
                重新检测
              </button>
            </div>
          ) : (
            <div className="rounded-[8px] bg-white p-2.5 ring-1 ring-black/[0.08]">
              <img
                src={qrDataUrl}
                alt="局域网二维码"
                draggable={false}
                className="block h-[200px] w-[200px] select-none"
              />
            </div>
          )}
        </div>

        {/* Compact controls */}
        {serverInfo?.running && (
          <div className="space-y-2.5">
            {interfaces.length > 1 && (
              <Select value={selectedIp ?? ''} onValueChange={onSelectIp}>
                <SelectTrigger className="h-8 w-full bg-[var(--bg-app)] font-mono text-xs">
                  <SelectValue placeholder="选择本机 IP" />
                </SelectTrigger>
                <SelectContent>
                  {interfaces.map((iface) => (
                    <SelectItem key={iface.ip} value={iface.ip}>
                      <span className="font-mono">{iface.ip}</span>
                      <span className="ml-1.5 text-[var(--ink-3)]">({iface.name})</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <div className="flex items-center justify-between text-[11.5px] text-[var(--ink-2)]">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  disabled={!shareUrl}
                  className="inline-flex cursor-pointer items-center gap-1 transition-colors hover:text-[var(--ink-1)] disabled:opacity-40"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-[var(--accent)]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? '已复制' : '复制链接'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenInBrowser()}
                  disabled={!shareUrl}
                  className="inline-flex cursor-pointer items-center gap-1 transition-colors hover:text-[var(--ink-1)] disabled:opacity-40"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>浏览器打开</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onRotateToken}
                disabled={rotating}
                title="重置访问令牌，旧二维码立即失效"
                className="inline-flex cursor-pointer items-center gap-1 text-[var(--ink-3)] transition-colors hover:text-[var(--ink-1)] disabled:opacity-40"
              >
                <RefreshCw className={cn('h-3 w-3', rotating && 'animate-spin')} />
                <span>重置</span>
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
