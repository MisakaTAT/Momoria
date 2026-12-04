import type { MouseEvent } from 'react'
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Archive,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronsUpDown,
  Cloud,
  Compass,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  ImageOff,
  Layers,
  Moon,
  Palette,
  Pencil,
  RefreshCw,
  Settings,
  Sun,
  Trash2,
  User,
  X,
} from 'lucide-react'
import { toAssetUrl } from '@/features/album/api/album-api'
import type { UidProfileData } from '@/features/album/model/use-uid-profiles'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover'
import { Tooltip } from '@/shared/ui/tooltip'
import type { AlbumSummary, GameRootInfo, ScanWorkspaceResult } from '@/types/app-bindings'

interface AlbumSidebarProps {
  open: boolean
  darkMode: boolean
  onToggleDark: (e: MouseEvent<HTMLButtonElement>) => void
  discoveredRoots: GameRootInfo[]
  workspace: ScanWorkspaceResult | null
  activeAlbumId: string | null
  activeDirectory: string | null
  scanning: boolean
  getUidProfile: (uid: string) => UidProfileData
  onSetUidNickname: (uid: string, nickname: string) => void
  onClearUidAvatar: (uid: string) => void
  onSelectAlbum: (album: AlbumSummary) => void
  onSelectRoot: (path: string) => void
  onAutoDiscover: () => void
  onPickFolder: () => void
  onSelectUid: (uid: string) => void
  onRevealDirectory: (path: string) => void
  settingsOpen: boolean
  onOpenSettings: () => void
  onOpenGithub: () => void
}

function shortenPath(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter(Boolean)
  if (parts.length <= 2) return normalized
  return `…/${parts[parts.length - 2]}/${parts[parts.length - 1]}`
}

function pathBasename(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? normalized
}

function albumIcon(id: string, active: boolean) {
  const cls = cn(
    'h-[15px] w-[15px] shrink-0 transition-colors',
    active ? 'text-[var(--accent)]' : 'text-[var(--ink-3)] group-hover:text-[var(--ink-2)]'
  )
  switch (id) {
    case 'nikkiPhotosHighQuality':
    case 'nikkiPhotosLowQuality':
      return <Camera className={cls} />
    case 'clockInPhoto':
      return <Compass className={cls} />
    case 'magazinePhotos':
      return <BookOpen className={cls} />
    case 'collageHighQuality':
    case 'collageCollagePhoto':
      return <Layers className={cls} />
    case 'diy':
    case 'plantDyeing':
      return <Palette className={cls} />
    case 'cloudPhotos':
      return <Cloud className={cls} />
    case 'customAvatar':
    case 'customCard':
      return <User className={cls} />
    case 'backupNikkiPhotos':
      return <Archive className={cls} />
    case 'recycleBin':
      return <Trash2 className={cls} />
    default:
      return <ImageIcon className={cls} />
  }
}

interface AccountAvatarProps {
  avatarPath: string | null
  label: string
  active?: boolean
}

const AccountAvatar: React.FC<AccountAvatarProps> = ({ avatarPath, label, active = true }) => {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [avatarPath])

  const src = avatarPath && !failed ? (avatarPath.startsWith('data:') ? avatarPath : toAssetUrl(avatarPath)) : null

  return (
    <span
      className={cn(
        'relative flex h-[26px] w-[26px] shrink-0 items-center justify-center overflow-hidden rounded-[6px] transition-colors',
        src
          ? 'ring-1 ring-black/10 ring-inset dark:ring-white/10'
          : active
            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
            : 'bg-[var(--bg-subtle)] text-[var(--ink-3)]'
      )}
    >
      {src ? (
        <img
          src={src}
          alt={label}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        <User className="h-3.5 w-3.5" />
      )}
    </span>
  )
}

interface SidebarSectionProps {
  title: string
  hint?: string
  albums: AlbumSummary[]
  activeAlbumId: string | null
  collapsed?: boolean
  onToggleCollapse?: () => void
  onSelectAlbum: (album: AlbumSummary) => void
  registerItemRef: (id: string, node: HTMLButtonElement | null) => void
}

const SidebarSection: React.FC<SidebarSectionProps> = ({
  title,
  hint,
  albums,
  activeAlbumId,
  collapsed = false,
  onToggleCollapse,
  onSelectAlbum,
  registerItemRef,
}) => {
  if (albums.length === 0) return null

  return (
    <div className="space-y-0.5">
      {onToggleCollapse ? (
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          className="group/sec flex w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2 pt-2 pb-1 text-left transition-colors hover:text-[var(--ink-2)]"
        >
          <span className="flex items-center gap-1 text-[11px] font-medium tracking-wide text-[var(--ink-3)] group-hover/sec:text-[var(--ink-2)]">
            <ChevronDown
              className={cn(
                'h-3 w-3 shrink-0 opacity-65 transition-transform duration-150 group-hover/sec:opacity-100',
                collapsed && '-rotate-90'
              )}
            />
            <span>{title}</span>
          </span>
          {hint && <span className="text-[10px] text-[var(--ink-3)]/80">{hint}</span>}
        </button>
      ) : (
        <div className="flex items-center justify-between gap-2 px-2 pt-2 pb-1">
          <span className="text-[11px] font-medium tracking-wide text-[var(--ink-3)]">{title}</span>
          {hint && <span className="text-[10px] text-[var(--ink-3)]/80">{hint}</span>}
        </div>
      )}

      {!collapsed && (
        <div className="space-y-0.5">
          {albums.map((album) => {
            const active = activeAlbumId === album.id
            return (
              <button
                key={album.id}
                ref={(node) => registerItemRef(album.id, node)}
                type="button"
                onClick={() => onSelectAlbum(album)}
                className={cn(
                  'group relative z-10 flex h-[32px] w-full cursor-pointer items-center justify-between gap-2 rounded-[7px] px-2.5 text-[12.5px] font-normal transition-colors duration-150',
                  active
                    ? 'text-[var(--ink-1)]'
                    : 'text-[var(--ink-2)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-1)]'
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {albumIcon(album.id, active)}
                  <span className="truncate">{album.name}</span>
                </span>
                {album.count > 0 && (
                  <span
                    className={cn(
                      'shrink-0 font-mono text-[11px] tabular-nums transition-colors duration-150',
                      active ? 'text-[var(--ink-2)]' : 'text-[var(--ink-3)]/85 group-hover:text-[var(--ink-2)]'
                    )}
                  >
                    {album.count}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export const AlbumSidebar: React.FC<AlbumSidebarProps> = ({
  open,
  darkMode,
  onToggleDark,
  discoveredRoots,
  workspace,
  activeAlbumId,
  activeDirectory,
  scanning,
  getUidProfile,
  onSetUidNickname,
  onClearUidAvatar,
  onSelectAlbum,
  onSelectRoot,
  onAutoDiscover,
  onPickFolder,
  onSelectUid,
  onRevealDirectory,
  settingsOpen,
  onOpenSettings,
  onOpenGithub,
}) => {
  const [profileOpen, setProfileOpen] = useState(false)
  const [editingUid, setEditingUid] = useState<string | null>(null)
  const [draftNickname, setDraftNickname] = useState('')
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({})

  const navListRef = useRef<HTMLDivElement | null>(null)
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map())
  const [pill, setPill] = useState<{ top: number; height: number; visible: boolean; animate: boolean }>({
    top: 0,
    height: 32,
    visible: false,
    animate: false,
  })

  const registerItemRef = useCallback((id: string, node: HTMLButtonElement | null) => {
    if (node) {
      itemRefs.current.set(id, node)
    } else {
      itemRefs.current.delete(id)
    }
  }, [])

  const syncPill = useCallback(
    (allowAnimate: boolean) => {
      const container = navListRef.current
      const btn = activeAlbumId ? itemRefs.current.get(activeAlbumId) : null
      if (!container || !btn) {
        setPill((prev) => (prev.visible ? { ...prev, visible: false, animate: false } : prev))
        return
      }
      const containerRect = container.getBoundingClientRect()
      const btnRect = btn.getBoundingClientRect()
      const top = btnRect.top - containerRect.top
      const height = btnRect.height
      setPill((prev) => {
        if (prev.visible && Math.abs(prev.top - top) < 0.5 && Math.abs(prev.height - height) < 0.5) {
          return prev
        }
        return {
          top,
          height,
          visible: true,
          animate: allowAnimate && prev.visible,
        }
      })
    },
    [activeAlbumId]
  )

  useLayoutEffect(() => {
    syncPill(true)
  }, [syncPill, collapsedSections, workspace])

  useEffect(() => {
    const el = navListRef.current
    if (!el) return
    const observer = new ResizeObserver(() => syncPill(false))
    observer.observe(el)
    return () => observer.disconnect()
  }, [syncPill])

  const toggleSection = (key: string) => {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const albums = workspace?.albums ?? []
  const accountAlbums = [
    ...albums.filter((a) => a.category === 'primary' && a.requiresUid),
    ...albums.filter((a) => a.category === 'secondary' && a.requiresUid && (a.exists || a.count > 0)),
  ]
  const globalAlbums = [
    ...albums.filter((a) => a.category === 'primary' && !a.requiresUid),
    ...albums.filter((a) => a.category === 'secondary' && !a.requiresUid && (a.exists || a.count > 0)),
  ]
  const systemAlbums = albums.filter(
    (a) =>
      (a.category === 'system' || a.category === 'cache') &&
      (a.exists || a.count > 0 || a.id === 'backupNikkiPhotos' || a.id === 'recycleBin')
  )

  const activeRootInfo = discoveredRoots.find((r) => r.path === workspace?.rootPath)
  const activeUid = workspace?.activeUid ?? null
  const activeProfile = activeUid ? getUidProfile(activeUid) : null
  const activeNickname = activeProfile?.nickname ?? null

  const primaryTitle = activeUid
    ? (activeNickname ?? `UID ${activeUid}`)
    : workspace?.rootPath
      ? pathBasename(workspace.rootPath)
      : '选择目录'

  const triggerSubtitle = activeUid
    ? activeNickname
      ? `UID ${activeUid}`
      : (activeRootInfo?.channel ?? null)
    : workspace
      ? '本地目录'
      : '点击检测或打开'

  const revealTarget = activeDirectory || workspace?.rootPath || null

  const startEditNickname = (uid: string) => {
    setEditingUid(uid)
    setDraftNickname(getUidProfile(uid).nickname ?? '')
  }

  const commitNickname = () => {
    if (editingUid) {
      onSetUidNickname(editingUid, draftNickname)
      setEditingUid(null)
    }
  }

  return (
    <aside
      aria-label="相册导航"
      aria-hidden={!open}
      className={cn(
        'pane-collapse relative z-20 h-full shrink-0 overflow-hidden bg-[var(--bg-sidebar)] select-none',
        open ? 'w-[228px] border-r border-[var(--border-line)]' : 'pointer-events-none w-0 border-r-0'
      )}
    >
      <div className="flex h-full w-[228px] flex-col">
        {/* Top Account / Workspace Switcher (borderless macOS source-list header) */}
        <div className="shrink-0 px-2.5 pt-2.5 pb-1">
          <Popover
            open={profileOpen}
            onOpenChange={(next) => {
              setProfileOpen(next)
              if (!next) setEditingUid(null)
            }}
          >
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(
                  'group flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-[9px] px-2 transition-all duration-150',
                  profileOpen
                    ? 'bg-[var(--bg-sidebar-active)] text-[var(--ink-1)] shadow-[0_1px_2px_rgba(30,29,27,0.07)] ring-1 ring-black/[0.04] dark:shadow-[0_1px_3px_rgba(0,0,0,0.4)] dark:ring-white/[0.07]'
                    : 'text-[var(--ink-1)] hover:bg-[var(--bg-sidebar-hover)]'
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {workspace?.isGameRoot ? (
                    <AccountAvatar avatarPath={activeProfile?.avatarPath ?? null} label={primaryTitle} active />
                  ) : (
                    <span
                      className={cn(
                        'flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[6px] transition-colors',
                        workspace
                          ? 'bg-[var(--bg-subtle)] text-[var(--ink-2)]'
                          : 'bg-[var(--bg-subtle)] text-[var(--ink-3)]'
                      )}
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                    </span>
                  )}
                  <span className="min-w-0 text-left">
                    <span
                      className={cn(
                        'block truncate text-[12px] leading-tight font-semibold text-[var(--ink-1)]',
                        activeUid && !activeNickname && 'font-mono text-[11.5px]'
                      )}
                    >
                      {primaryTitle}
                    </span>
                    {triggerSubtitle && (
                      <span
                        className={cn(
                          'mt-0.5 block truncate text-[10px] leading-tight text-[var(--ink-3)]',
                          activeUid && activeNickname && 'font-mono'
                        )}
                      >
                        {triggerSubtitle}
                      </span>
                    )}
                  </span>
                </span>
                <ChevronsUpDown
                  className={cn(
                    'h-3.5 w-3.5 shrink-0 text-[var(--ink-3)] transition-colors group-hover:text-[var(--ink-2)]',
                    profileOpen && 'text-[var(--ink-1)]'
                  )}
                />
              </button>
            </PopoverTrigger>

            <PopoverContent
              align="start"
              sideOffset={6}
              className="w-[276px] overflow-hidden rounded-[10px] border border-[var(--border-line)] p-0 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.16)] dark:border-[var(--border-strong)] dark:shadow-[0_16px_40px_-8px_rgba(0,0,0,0.55)]"
            >
              {/* Accounts Section */}
              {workspace && workspace.uids.length > 0 && (
                <div className="p-1.5">
                  <div className="px-2 pt-1 pb-1.5 text-[10.5px] font-medium text-[var(--ink-3)]">账号</div>

                  <div className="max-h-52 space-y-0.5 overflow-y-auto">
                    {workspace.uids.map((uid) => {
                      const profile = getUidProfile(uid)
                      const selected = workspace.activeUid === uid
                      const isEditing = editingUid === uid
                      const displayLabel = profile.nickname ?? `UID ${uid}`

                      if (isEditing) {
                        return (
                          <div key={uid} className="flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-subtle)] p-1">
                            <AccountAvatar avatarPath={profile.avatarPath} label={displayLabel} active={selected} />
                            <input
                              type="text"
                              autoFocus
                              value={draftNickname}
                              onChange={(e) => setDraftNickname(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitNickname()
                                if (e.key === 'Escape') setEditingUid(null)
                              }}
                              placeholder={`自定义昵称…`}
                              className="h-7 min-w-0 flex-1 rounded-[5px] border border-[var(--border-strong)] bg-[var(--bg-panel)] px-2 text-xs text-[var(--ink-1)] placeholder:text-[var(--ink-3)] focus:border-[var(--accent)] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={commitNickname}
                              title="保存昵称"
                              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[5px] bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingUid(null)}
                              title="取消"
                              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)]"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )
                      }

                      return (
                        <div
                          key={uid}
                          className={cn(
                            'group flex items-center justify-between gap-1.5 rounded-[6px] px-2 py-1.5 transition-colors',
                            selected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-subtle)]'
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectUid(uid)
                              setProfileOpen(false)
                            }}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                          >
                            <AccountAvatar avatarPath={profile.avatarPath} label={displayLabel} active={selected} />
                            <div className="min-w-0">
                              <div
                                className={cn(
                                  'truncate text-[12px] leading-snug text-[var(--ink-1)]',
                                  selected ? 'font-semibold' : 'font-medium',
                                  !profile.nickname && 'font-mono text-[11.5px]'
                                )}
                              >
                                {displayLabel}
                              </div>
                              {profile.nickname && (
                                <div className="truncate font-mono text-[10px] leading-tight text-[var(--ink-3)]">
                                  UID {uid}
                                </div>
                              )}
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-0.5">
                            {profile.avatarPath && (
                              <button
                                type="button"
                                onClick={() => onClearUidAvatar(uid)}
                                title="清除自定义头像"
                                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-3)] opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--ink-1)] focus-visible:opacity-100"
                              >
                                <ImageOff className="h-3 w-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => startEditNickname(uid)}
                              title="自定义昵称"
                              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-3)] opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--ink-1)] focus-visible:opacity-100"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            {selected && <Check className="mr-0.5 h-3.5 w-3.5 text-[var(--accent)]" />}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Custom Local Folder Context */}
              {workspace && !workspace.isGameRoot && (
                <div className="p-1.5">
                  <div className="px-2 pt-1 pb-1.5 text-[10.5px] font-medium text-[var(--ink-3)]">当前目录</div>
                  <div className="flex items-center gap-2 rounded-[6px] bg-[var(--bg-subtle)]/70 px-2 py-1.5">
                    <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--ink-2)]" />
                    <div className="min-w-0">
                      <div className="truncate text-[12px] font-medium text-[var(--ink-1)]">
                        {pathBasename(workspace.rootPath)}
                      </div>
                      <div className="truncate font-mono text-[10px] text-[var(--ink-3)]" title={workspace.rootPath}>
                        {shortenPath(workspace.rootPath)}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Discovered Game Roots Section */}
              {discoveredRoots.length > 0 && (
                <div
                  className={cn(
                    'p-1.5',
                    workspace &&
                      (workspace.uids.length > 0 || !workspace.isGameRoot) &&
                      'border-t border-[var(--border-line)]'
                  )}
                >
                  <div className="px-2 pt-1 pb-1.5 text-[10.5px] font-medium text-[var(--ink-3)]">游戏目录</div>
                  <div className="max-h-36 space-y-0.5 overflow-y-auto">
                    {discoveredRoots.map((root) => {
                      const active = workspace?.rootPath === root.path
                      return (
                        <button
                          key={root.path}
                          type="button"
                          onClick={() => {
                            onSelectRoot(root.path)
                            setProfileOpen(false)
                          }}
                          className={cn(
                            'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2 py-1.5 text-left transition-colors',
                            active ? 'bg-[var(--bg-subtle)]' : 'hover:bg-[var(--bg-subtle)]'
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <HardDrive
                              className={cn(
                                'h-3.5 w-3.5 shrink-0',
                                active ? 'text-[var(--ink-1)]' : 'text-[var(--ink-3)]'
                              )}
                            />
                            <div className="min-w-0">
                              <div className="truncate text-[12px] font-medium text-[var(--ink-1)]">{root.channel}</div>
                              <div className="truncate font-mono text-[10px] text-[var(--ink-3)]" title={root.path}>
                                {shortenPath(root.path)}
                              </div>
                            </div>
                          </div>
                          {active && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Quick Actions Footer */}
              <div
                className={cn(
                  'space-y-0.5 bg-[var(--bg-app)]/55 p-1.5',
                  (discoveredRoots.length > 0 || (workspace && (workspace.uids.length > 0 || !workspace.isGameRoot))) &&
                    'border-t border-[var(--border-line)]'
                )}
              >
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => {
                    onAutoDiscover()
                    setProfileOpen(false)
                  }}
                  className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-[6px] px-2 text-xs text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)] disabled:pointer-events-none disabled:opacity-50"
                >
                  <RefreshCw className={cn('h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]', scanning && 'animate-spin')} />
                  <span>自动检测游戏目录</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onPickFolder()
                    setProfileOpen(false)
                  }}
                  className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-[6px] px-2 text-xs text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)]"
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
                  <span>选择本地文件夹…</span>
                </button>
                {revealTarget && (
                  <button
                    type="button"
                    title={revealTarget}
                    onClick={() => {
                      onRevealDirectory(revealTarget)
                      setProfileOpen(false)
                    }}
                    className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-[6px] px-2 text-xs text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-1)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
                    <span>在系统中打开当前目录</span>
                  </button>
                )}
              </div>
            </PopoverContent>
          </Popover>
        </div>

        {/* Scrollable Categorized Album List */}
        <div className="flex-1 overflow-y-auto px-2.5 py-1.5">
          {workspace && albums.length > 0 ? (
            <div ref={navListRef} className="relative space-y-2.5">
              <div
                aria-hidden="true"
                style={{
                  transform: `translate3d(0, ${pill.top}px, 0)`,
                  height: `${pill.height}px`,
                }}
                className={cn(
                  'pointer-events-none absolute top-0 right-0 left-0 z-0 rounded-[7px] bg-[var(--bg-sidebar-active)] shadow-[0_1px_2px_rgba(30,29,27,0.07)] ring-1 ring-black/[0.04] dark:shadow-[0_1px_3px_rgba(0,0,0,0.4)] dark:ring-white/[0.07]',
                  pill.visible ? 'opacity-100' : 'opacity-0',
                  pill.animate
                    ? 'transition-[transform,opacity] duration-220 ease-[cubic-bezier(0.22,1,0.36,1)]'
                    : 'transition-opacity duration-150'
                )}
              />
              {workspace.isGameRoot ? (
                <>
                  <SidebarSection
                    title="账号相册"
                    albums={accountAlbums}
                    activeAlbumId={activeAlbumId}
                    collapsed={Boolean(collapsedSections.account)}
                    onToggleCollapse={() => toggleSection('account')}
                    onSelectAlbum={onSelectAlbum}
                    registerItemRef={registerItemRef}
                  />
                  <SidebarSection
                    title="全局相册"
                    hint="跨账号"
                    albums={globalAlbums}
                    activeAlbumId={activeAlbumId}
                    collapsed={Boolean(collapsedSections.global)}
                    onToggleCollapse={() => toggleSection('global')}
                    onSelectAlbum={onSelectAlbum}
                    registerItemRef={registerItemRef}
                  />
                  <SidebarSection
                    title="备份与维护"
                    albums={systemAlbums}
                    activeAlbumId={activeAlbumId}
                    collapsed={Boolean(collapsedSections.system)}
                    onToggleCollapse={() => toggleSection('system')}
                    onSelectAlbum={onSelectAlbum}
                    registerItemRef={registerItemRef}
                  />
                </>
              ) : (
                <SidebarSection
                  title="本地目录"
                  albums={albums}
                  activeAlbumId={activeAlbumId}
                  onSelectAlbum={onSelectAlbum}
                  registerItemRef={registerItemRef}
                />
              )}
            </div>
          ) : (
            <div className="space-y-2 px-1.5 py-4 text-center">
              <p className="text-[11px] text-[var(--ink-3)]">尚未打开相册目录</p>
              <div className="flex flex-col gap-1.5">
                <Button size="sm" variant="secondary" onClick={onAutoDiscover} disabled={scanning}>
                  <RefreshCw className={cn('h-3 w-3', scanning && 'animate-spin')} />
                  自动查找游戏目录
                </Button>
                <Button size="sm" variant="ghost" onClick={onPickFolder}>
                  <FolderOpen className="h-3 w-3" />
                  手动选择文件夹
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Floating Pill Utility Dock */}
        <div className="shrink-0 px-2.5 pt-1.5 pb-2.5">
          <div className="flex items-center gap-1 rounded-[10px] bg-[var(--bg-sidebar-active)]/80 p-1 shadow-[0_1px_3px_rgba(30,29,27,0.06)] ring-1 ring-black/[0.045] dark:bg-[var(--bg-sidebar-active)]/75 dark:shadow-[0_2px_8px_rgba(0,0,0,0.28)] dark:ring-white/[0.07]">
            <button
              type="button"
              onClick={onOpenSettings}
              className={cn(
                'group flex h-[30px] min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[7px] px-2 text-[12px] font-normal transition-colors duration-150',
                settingsOpen
                  ? 'bg-[var(--accent-soft)] text-[var(--ink-1)]'
                  : 'text-[var(--ink-2)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-1)]'
              )}
            >
              <Settings
                className={cn(
                  'h-[14px] w-[14px] shrink-0 transition-colors duration-150',
                  settingsOpen ? 'text-[var(--accent)]' : 'text-[var(--ink-3)] group-hover:text-[var(--ink-2)]'
                )}
              />
              <span className="truncate">设置</span>
            </button>

            <span aria-hidden="true" className="h-4 w-px shrink-0 bg-[var(--border-line)]/80" />

            <div className="flex shrink-0 items-center gap-0.5">
              <Tooltip content={darkMode ? '切换至花愿晨光' : '切换至星海夜幕'} side="top">
                <button
                  type="button"
                  aria-label={darkMode ? '切换至花愿晨光' : '切换至星海夜幕'}
                  onClick={onToggleDark}
                  className="flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-2)] transition-colors duration-150 hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-1)]"
                >
                  {darkMode ? <Sun className="h-[15px] w-[15px]" /> : <Moon className="h-[15px] w-[15px]" />}
                </button>
              </Tooltip>

              <Tooltip content="GitHub" side="top">
                <button
                  type="button"
                  aria-label="GitHub"
                  onClick={onOpenGithub}
                  className="flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-2)] transition-colors duration-150 hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-1)]"
                >
                  <svg viewBox="0 0 24 24" className="h-[15px] w-[15px]" fill="currentColor" aria-hidden="true">
                    <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
                  </svg>
                </button>
              </Tooltip>
            </div>
          </div>
        </div>
      </div>
    </aside>
  )
}
