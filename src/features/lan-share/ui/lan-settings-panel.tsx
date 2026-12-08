import React, { useEffect, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import QRCode from 'qrcode'
import { Check, Copy, ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import type { LanShareController, PinnedNicPreference } from '@/features/lan-share/model/use-lan-share'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select'

const AUTO_NIC_VALUE = '__auto__'

function encodeNicValue(pref: PinnedNicPreference): string {
  return `${pref.name}::${pref.ip}`
}

function decodeNicValue(raw: string): PinnedNicPreference | null {
  if (raw === AUTO_NIC_VALUE) return null
  const sep = raw.lastIndexOf('::')
  if (sep <= 0) return { name: raw, ip: '' }
  return {
    name: raw.slice(0, sep),
    ip: raw.slice(sep + 2),
  }
}

interface LanSettingsPanelProps {
  lan: LanShareController
}

export const LanSettingsPanel: React.FC<LanSettingsPanelProps> = ({ lan }) => {
  const {
    enabled,
    toggling,
    loading,
    rotating,
    serverInfo,
    pinnedNic,
    activeInterface,
    pinnedNicMissing,
    portalUrl,
    setEnabled,
    setPinnedNic,
    refreshServerInfo,
    handleRotateToken,
  } = lan

  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!portalUrl) {
      setQrDataUrl(null)
      return
    }
    let cancelled = false
    void QRCode.toDataURL(portalUrl, {
      width: 360,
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
  }, [portalUrl])

  const interfaces = serverInfo?.interfaces ?? []

  // Resolve current Select value cleanly (matching active interface if DHCP renewed IP on pinned NIC)
  const selectValue = (() => {
    if (!pinnedNic) return AUTO_NIC_VALUE
    if (activeInterface) {
      return encodeNicValue({ name: activeInterface.name, ip: activeInterface.ip })
    }
    return encodeNicValue(pinnedNic)
  })()

  const handleCopyUrl = async () => {
    if (!portalUrl) return
    try {
      await navigator.clipboard.writeText(portalUrl)
      setCopied(true)
      toast.success('已复制链接')
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      toast.error('复制失败')
    }
  }

  const handleOpenInBrowser = async () => {
    if (!portalUrl) return
    try {
      await openUrl(portalUrl)
    } catch {
      toast.error('无法打开浏览器')
    }
  }

  return (
    <div className="space-y-6">
      {/* Service & Network Settings */}
      <section className="space-y-2.5">
        <h3 className="px-0.5 text-[11.5px] font-medium text-[var(--ink-3)]">局域网相册</h3>

        <div className="divide-y divide-[var(--border-line)] rounded-[10px] border border-[var(--border-line)] bg-[var(--bg-app)]/40">
          {/* Enable / Disable Toggle */}
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[13px] text-[var(--ink-1)]">开启局域网相册</span>
                {enabled && serverInfo?.running && serverInfo.port > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--accent)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />:{serverInfo.port}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--ink-3)]">同一 Wi-Fi 下手机扫码看图、传图</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="开启局域网相册"
              disabled={toggling}
              onClick={() => void setEnabled(!enabled)}
              className={cn(
                'relative inline-flex h-[22px] w-[38px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 disabled:opacity-50',
                enabled ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]/70'
              )}
            >
              <span
                className={cn(
                  'pointer-events-none block h-[18px] w-[18px] rounded-full bg-white shadow-xs transition-transform duration-200',
                  enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                )}
              />
            </button>
          </div>

          {/* Service Network Interface */}
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[13px] text-[var(--ink-1)]">服务接口</span>
                <button
                  type="button"
                  aria-label="刷新服务接口"
                  title="刷新服务接口"
                  disabled={loading}
                  onClick={() => void refreshServerInfo()}
                  className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)] disabled:opacity-40"
                >
                  <RefreshCw className={cn('h-3 w-3', loading && 'animate-spin')} />
                </button>
              </div>
              {pinnedNic && pinnedNicMissing ? (
                <p className="mt-0.5 text-[11px] text-[var(--danger)]">
                  接口「{pinnedNic.name}」未连接，请检查网络或切回自动
                </p>
              ) : (
                <p className="mt-0.5 text-[11px] text-[var(--ink-3)]">默认自动选择，多网卡时可手动指定</p>
              )}
            </div>

            <Select
              value={selectValue}
              onValueChange={(value) => {
                setPinnedNic(decodeNicValue(value))
              }}
            >
              <SelectTrigger aria-label="服务接口" className="h-8 w-[200px] shrink-0 bg-[var(--bg-panel)] text-xs">
                <SelectValue placeholder="自动选择" />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value={AUTO_NIC_VALUE}>自动选择（推荐）</SelectItem>
                {interfaces.map((iface) => (
                  <SelectItem key={`${iface.name}::${iface.ip}`} value={encodeNicValue(iface)}>
                    <span className="font-medium">{iface.name}</span>
                    <span className="ml-1.5 font-mono text-[11px] text-[var(--ink-3)]">{iface.ip}</span>
                    {iface.recommended && <span className="ml-1.5 text-[10px] text-[var(--accent)]">推荐</span>}
                  </SelectItem>
                ))}
                {pinnedNic && pinnedNicMissing && (
                  <SelectItem value={encodeNicValue(pinnedNic)}>
                    <span>{pinnedNic.name}</span>
                    <span className="ml-1.5 text-[11px] text-[var(--danger)]">（未连接）</span>
                  </SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>

          {/* Access Token Rotation */}
          {enabled && (
            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0">
                <div className="text-[13px] text-[var(--ink-1)]">访问令牌</div>
                <p className="mt-0.5 text-[11px] text-[var(--ink-3)]">重置后旧二维码和链接将失效</p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={rotating || !serverInfo?.running}
                onClick={() => void handleRotateToken()}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', rotating && 'animate-spin')} />
                <span>重置令牌</span>
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* Mobile Album Portal QR Card (when enabled) */}
      {enabled && (
        <section className="space-y-2.5">
          <h3 className="px-0.5 text-[11.5px] font-medium text-[var(--ink-3)]">手机访问</h3>

          <div className="rounded-[10px] border border-[var(--border-line)] bg-[var(--bg-app)]/40 p-4">
            {toggling || (loading && !serverInfo) ? (
              <div className="flex h-[132px] items-center justify-center gap-2 text-xs text-[var(--ink-3)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>正在启动…</span>
              </div>
            ) : serverInfo?.error ? (
              <div className="flex h-[132px] flex-col items-center justify-center gap-2 text-center">
                <p className="text-xs font-medium text-[var(--danger)]">服务启动失败</p>
                <p className="text-[11px] text-[var(--ink-3)]">{serverInfo.error}</p>
                <Button type="button" size="sm" variant="secondary" onClick={() => void setEnabled(true)}>
                  重试
                </Button>
              </div>
            ) : !activeInterface || !portalUrl ? (
              <div className="flex h-[132px] flex-col items-center justify-center gap-2 text-center">
                <p className="text-xs text-[var(--ink-2)]">
                  {pinnedNicMissing ? `接口「${pinnedNic?.name}」未连接` : '暂无可用局域网地址'}
                </p>
                <Button type="button" size="sm" variant="secondary" onClick={() => void refreshServerInfo()}>
                  重新检测
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-5">
                <div className="shrink-0 rounded-[8px] bg-white p-2 ring-1 ring-black/[0.08]">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="局域网相册二维码"
                      draggable={false}
                      className="block h-[124px] w-[124px] select-none"
                    />
                  ) : (
                    <div className="flex h-[124px] w-[124px] items-center justify-center">
                      <Loader2 className="h-4 w-4 animate-spin text-[var(--ink-3)]" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-2.5">
                  <div>
                    <div className="text-[13px] font-medium text-[var(--ink-1)]">扫码打开相册</div>
                    <p className="mt-0.5 text-[11.5px] text-[var(--ink-3)]">连接同一 Wi-Fi，扫码浏览当前相册</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[var(--ink-2)]">
                    <span className="rounded-[5px] border border-[var(--border-line)] bg-[var(--bg-panel)] px-2 py-0.5">
                      http://{activeInterface.ip}:{serverInfo?.port}
                    </span>
                    <span className="rounded-[5px] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--ink-3)]">
                      {activeInterface.name}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 pt-0.5">
                    <Button type="button" size="sm" variant="secondary" onClick={() => void handleCopyUrl()}>
                      {copied ? (
                        <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copied ? '已复制' : '复制链接'}</span>
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => void handleOpenInBrowser()}>
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>浏览器打开</span>
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
