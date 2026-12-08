import React, { useEffect, useState } from 'react'
import { Archive, CheckCheck, Download, QrCode, RotateCcw, Trash2, X } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'

interface BatchDockProps {
  visible: boolean
  selectedCount: number
  totalCount: number
  canBackup: boolean
  isBackupAlbum: boolean
  isRecycleBin: boolean
  canShareQr: boolean
  onSelectAll: () => void
  onClearSelection: () => void
  onExitBatch: () => void
  onExport: () => void
  onShareQr: () => void
  onBackup: () => void
  onRestore: () => void
  onRecycle: () => void
  onRestoreRecycled: () => void
  onDeletePermanently: () => void
}

export const BatchDock: React.FC<BatchDockProps> = ({
  visible,
  selectedCount,
  totalCount,
  canBackup,
  isBackupAlbum,
  isRecycleBin,
  canShareQr,
  onSelectAll,
  onClearSelection,
  onExitBatch,
  onExport,
  onShareQr,
  onBackup,
  onRestore,
  onRecycle,
  onRestoreRecycled,
  onDeletePermanently,
}) => {
  const [mounted, setMounted] = useState(visible)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    if (visible) {
      setMounted(true)
      let raf2 = 0
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setShown(true))
      })
      return () => {
        cancelAnimationFrame(raf1)
        cancelAnimationFrame(raf2)
      }
    }
    setShown(false)
    const timer = window.setTimeout(() => setMounted(false), 260)
    return () => window.clearTimeout(timer)
  }, [visible])

  if (!mounted) return null

  const hasSelection = selectedCount > 0

  return (
    <div
      data-open={shown ? 'true' : 'false'}
      className={cn(
        'batch-dock absolute bottom-4 left-1/2 z-30 max-w-[calc(100%-24px)]',
        shown ? 'pointer-events-auto' : 'pointer-events-none'
      )}
    >
      <div className="flex items-center gap-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-3 py-2 shadow-xl">
        <div className="flex items-center gap-2.5 text-xs">
          <span className="font-mono font-semibold text-[var(--ink-1)] tabular-nums">
            已选 {selectedCount} / {totalCount}
          </span>

          <button
            type="button"
            onClick={onSelectAll}
            className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-[var(--ink-2)] transition-colors hover:text-[var(--ink-1)]"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            全选
          </button>

          {hasSelection && (
            <button
              type="button"
              onClick={onClearSelection}
              className="cursor-pointer text-[11px] text-[var(--ink-3)] transition-colors hover:text-[var(--ink-1)]"
            >
              清空
            </button>
          )}
        </div>

        <div className="h-4 w-px bg-[var(--border-line)]" />

        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="primary" disabled={!hasSelection} onClick={onExport}>
            <Download className="h-3.5 w-3.5" />
            导出原图
          </Button>
          {canShareQr && (
            <Button size="sm" variant="secondary" disabled={!hasSelection} onClick={onShareQr}>
              <QrCode className="h-3.5 w-3.5" />
              扫码传图
            </Button>
          )}

          {isRecycleBin ? (
            <>
              <Button size="sm" variant="secondary" disabled={!hasSelection} onClick={onRestoreRecycled}>
                <RotateCcw className="h-3.5 w-3.5" />
                恢复到原相册
              </Button>
              <Button size="sm" variant="dangerSolid" disabled={!hasSelection} onClick={onDeletePermanently}>
                <Trash2 className="h-3.5 w-3.5" />
                彻底删除
              </Button>
            </>
          ) : (
            <>
              {canBackup && (
                <Button size="sm" variant="secondary" disabled={!hasSelection} onClick={onBackup}>
                  <Archive className="h-3.5 w-3.5" />
                  移出备份
                </Button>
              )}

              {isBackupAlbum && (
                <Button size="sm" variant="secondary" disabled={!hasSelection} onClick={onRestore}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  恢复
                </Button>
              )}

              <Button size="sm" variant="dangerSolid" disabled={!hasSelection} onClick={onRecycle}>
                <Trash2 className="h-3.5 w-3.5" />
                移入回收站
              </Button>
            </>
          )}

          <button
            type="button"
            onClick={onExitBatch}
            title="退出多选"
            className="ml-0.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}
