import { useEffect, useRef, useState } from 'react'
import { check, type Update } from '@tauri-apps/plugin-updater'
import dayjs from 'dayjs'
import prettyBytes from 'pretty-bytes'
import { toast } from 'sonner'

type UpdateStatus = 'idle' | 'checking' | 'available' | 'latest' | 'downloading' | 'installed' | 'error'

function formatProgress(downloaded: number, total?: number) {
  if (!Number.isFinite(downloaded) || downloaded <= 0) return '准备下载…'
  const bytes = (value: number) => prettyBytes(value, { binary: true, maximumFractionDigits: 2 })
  if (!total || !Number.isFinite(total) || total <= 0) return `已下载 ${bytes(downloaded)}`
  return `${bytes(downloaded)} / ${bytes(total)} (${Math.min(100, Math.round((downloaded / total) * 100))}%)`
}

export function useAppUpdate() {
  const [status, setStatus] = useState<UpdateStatus>('idle')
  const [pending, setPending] = useState<Update | null>(null)
  const [downloaded, setDownloaded] = useState(0)
  const [total, setTotal] = useState<number>()
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(
    () => () => {
      void pending?.close().catch(() => undefined)
    },
    [pending]
  )

  const checkUpdate = async () => {
    setStatus('checking')
    try {
      const update = await check()
      if (!mounted.current) {
        await update?.close()
        return
      }
      setPending(update)
      if (update) {
        setStatus('available')
        toast.info(`发现新版本 ${update.version}`, { description: update.body?.trim() || '可以开始下载并安装更新' })
      } else {
        setStatus('latest')
        toast.success('当前已经是最新版本')
      }
    } catch (error) {
      if (!mounted.current) return
      setStatus('error')
      toast.error('检查更新失败', { description: String(error) })
    }
  }

  const installUpdate = async () => {
    if (!pending) return
    setStatus('downloading')
    setDownloaded(0)
    setTotal(undefined)
    try {
      await pending.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          setDownloaded(0)
          setTotal(event.data.contentLength)
        } else if (event.event === 'Progress') {
          setDownloaded((current) => current + event.data.chunkLength)
        }
      })
      setStatus('installed')
      toast.success(`Momoria ${pending.version} 已安装`, { description: '更新包已经安装完成，请重启应用以使用新版本' })
    } catch (error) {
      setStatus('error')
      toast.error('安装更新失败', { description: String(error) })
    }
  }

  const available = `发现新版本 ${pending?.version ?? ''}`
  const summary = {
    idle: '尚未检查',
    checking: '正在检查更新',
    available,
    latest: '已是最新版本',
    downloading: '正在下载更新',
    installed: '等待重启',
    error: pending ? '安装更新失败' : '检查更新失败',
  }[status]
  let description = '检查并安装最新版本'
  if (status === 'downloading') description = `正在下载更新包，${formatProgress(downloaded, total)}`
  else if (status === 'installed') description = '新版本已准备完成，重启应用后即可生效'
  else if (status === 'latest') description = '当前已经是最新版本'
  else if (pending) {
    const date = dayjs(pending.date)
    description = pending.date
      ? `${available}，发布于 ${date.isValid() ? date.format('YYYY/MM/DD HH:mm:ss') : pending.date}`
      : available
  }

  const busy = status === 'checking' || status === 'downloading'
  const actionLabel =
    status === 'checking'
      ? '正在检查…'
      : status === 'downloading'
        ? '正在下载安装…'
        : pending
          ? `安装 ${pending.version}`
          : '检查更新'
  return {
    summary,
    description,
    actionLabel,
    busy,
    disabled: busy || status === 'installed',
    available: !!pending,
    run: pending ? installUpdate : checkUpdate,
  }
}
