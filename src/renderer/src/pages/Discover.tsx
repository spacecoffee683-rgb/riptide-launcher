import { useState } from 'react'
import { Compass, ExternalLink, Globe2, Plus, RotateCcw, Search, Trash2, UserRound } from 'lucide-react'
import type { Bookmark } from '../../../shared/types'
import { api } from '../lib/bridge'
import { useApp } from '../store'
import { Field, Modal } from '../components/ui'
import { defaultBookmarks } from '../lib/presets'

const COLORS = ['#4cc9f0', '#38bdf8', '#8b5cf6', '#f472b6', '#34d399', '#fbbf24', '#fb7185', '#a3e635']

export function DiscoverPage() {
  const settings = useApp((s) => s.settings)
  const setSettings = useApp((s) => s.setSettings)
  const toast = useApp((s) => s.toast)
  const account = settings.accounts.find((a) => a.id === settings.selectedAccountId) ?? settings.accounts[0] ?? null
  const [editing, setEditing] = useState<Bookmark | null>(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [emoji, setEmoji] = useState('🌐')
  const [description, setDescription] = useState('')
  const [color, setColor] = useState(COLORS[0])
  const [search, setSearch] = useState('')

  const bookmarks = settings.bookmarks ?? []
  const filtered = bookmarks.filter((b) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return b.name.toLowerCase().includes(q) || b.url.toLowerCase().includes(q) || (b.description ?? '').toLowerCase().includes(q)
  })

  const open = (target: Bookmark | string): void => {
    const link = typeof target === 'string' ? target : target.url
    void api.invoke('system.openExternal', link)
  }

  const startCreate = (): void => {
    setEditing(null)
    setCreating(true)
    setName('')
    setUrl('https://')
    setEmoji('🌐')
    setDescription('')
    setColor(COLORS[Math.floor(Math.random() * COLORS.length)])
  }

  const startEdit = (bookmark: Bookmark): void => {
    setEditing(bookmark)
    setCreating(true)
    setName(bookmark.name)
    setUrl(bookmark.url)
    setEmoji(bookmark.emoji ?? '🌐')
    setDescription(bookmark.description ?? '')
    setColor(bookmark.color ?? COLORS[0])
  }

  const save = async (): Promise<void> => {
    let normalized = url.trim()
    if (!normalized) {
      toast('warn', '请填写网址')
      return
    }
    if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`
    const next: Bookmark = {
      id: editing?.id ?? `bm-${Date.now().toString(36)}`,
      name: name.trim() || normalized.replace(/^https?:\/\//, '').split('/')[0],
      url: normalized,
      description: description.trim() || undefined,
      emoji: emoji.trim() || '🌐',
      color,
    }
    const list = editing ? bookmarks.map((b) => (b.id === editing.id ? next : b)) : [...bookmarks, next]
    await setSettings({ bookmarks: list })
    setCreating(false)
    setEditing(null)
    toast('success', editing ? '已保存书签' : '已添加书签')
  }

  const remove = async (id: string): Promise<void> => {
    await setSettings({ bookmarks: bookmarks.filter((b) => b.id !== id) })
    toast('success', '已删除书签')
  }

  const reset = async (): Promise<void> => {
    await setSettings({ bookmarks: defaultBookmarks() })
    toast('success', '已恢复默认网站')
  }

  const shortcuts = [
    {
      icon: <UserRound size={16} />,
      title: '查看当前账号皮肤',
      desc: account ? `${account.name} 的 NameMC 页面` : '登录后可直达',
      disabled: !account,
      run: () => open(`https://namemc.com/search?q=${encodeURIComponent(account?.name ?? '')}`),
    },
    {
      icon: <Search size={16} />,
      title: '在 Wiki 搜索',
      desc: '快速查询方块、物品与机制',
      disabled: false,
      run: () => open('https://zh.minecraft.wiki/'),
    },
    {
      icon: <Globe2 size={16} />,
      title: '查询服务器状态',
      desc: 'mcsrvstat 服务器状态查询',
      disabled: false,
      run: () => open('https://mcsrvstat.us/'),
    },
    {
      icon: <Compass size={16} />,
      title: 'Chunkbase 种子地图',
      desc: '定位结构与生物群系',
      disabled: false,
      run: () => open('https://www.chunkbase.com/apps/seed-map'),
    },
  ]

  return (
    <div className="page fade-up">
      <div className="page-head">
        <div>
          <div className="page-title">发现</div>
          <div className="page-sub">常用网站与工具入口，可自由添加、编辑和删除</div>
        </div>
        <div className="page-actions">
          <button className="btn ghost" onClick={() => void reset()}>
            <RotateCcw size={15} /> 恢复默认
          </button>
          <button className="btn primary" onClick={startCreate}>
            <Plus size={16} /> 添加网站
          </button>
        </div>
      </div>

      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: 220, maxWidth: 360 }}>
          <Search size={15} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--muted)' }} />
          <input className="input" style={{ paddingLeft: 34 }} placeholder="搜索网站…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <span className="hint">共 {bookmarks.length} 个网站</span>
      </div>

      <div className="bookmark-grid">
        {filtered.map((bookmark) => (
          <button key={bookmark.id} className="bookmark-card" style={{ ['--bookmark-color' as string]: bookmark.color ?? 'var(--accent)' }} onClick={() => open(bookmark)}>
            <div className="bookmark-emoji">{bookmark.emoji ?? '🌐'}</div>
            <div className="bookmark-body">
              <div className="bookmark-name ellipsis">{bookmark.name}</div>
              <div className="bookmark-desc">{bookmark.description ?? '自定义网站'}</div>
              <div className="bookmark-url ellipsis">{bookmark.url.replace(/^https?:\/\//, '')}</div>
            </div>
            <div className="bookmark-actions" onClick={(e) => e.stopPropagation()}>
              <button className="btn icon sm ghost" title="编辑" onClick={() => startEdit(bookmark)}>
                <Compass size={12} />
              </button>
              <button className="btn icon sm ghost" title="删除" onClick={() => void remove(bookmark.id)}>
                <Trash2 size={12} />
              </button>
            </div>
          </button>
        ))}
        <button className="bookmark-card" style={{ ['--bookmark-color' as string]: 'var(--muted)', borderStyle: 'dashed' }} onClick={startCreate}>
          <div className="bookmark-emoji">＋</div>
          <div className="bookmark-body">
            <div className="bookmark-name">添加自定义网站</div>
            <div className="bookmark-desc">支持任意 http/https 地址</div>
          </div>
        </button>
      </div>

      <section className="panel pad">
        <div className="panel-title" style={{ marginBottom: 12 }}>
          <ExternalLink size={15} className="dim" /> 快捷入口
        </div>
        <div className="bookmark-grid">
          {shortcuts.map((item) => (
            <button key={item.title} className="bookmark-card" style={{ ['--bookmark-color' as string]: 'var(--accent)' }} disabled={item.disabled} onClick={item.run}>
              <div className="bookmark-emoji">{item.icon}</div>
              <div className="bookmark-body">
                <div className="bookmark-name">{item.title}</div>
                <div className="bookmark-desc">{item.desc}</div>
              </div>
            </button>
          ))}
        </div>
      </section>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title={editing ? '编辑网站' : '添加网站'}
        subtitle="网址会在系统默认浏览器中打开"
        icon={<Globe2 size={15} />}
        footer={
          <>
            <button className="btn ghost" onClick={() => setCreating(false)}>
              取消
            </button>
            <button className="btn primary" onClick={() => void save()}>
              保存
            </button>
          </>
        }
      >
        <div className="col" style={{ gap: 14 }}>
          <div className="row" style={{ gap: 12 }}>
            <div style={{ width: 88 }}>
              <Field label="图标">
                <input className="input" style={{ textAlign: 'center', fontSize: 18 }} value={emoji} maxLength={4} onChange={(e) => setEmoji(e.target.value)} />
              </Field>
            </div>
            <div style={{ flex: 1 }}>
              <Field label="名称">
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如 Minecraft Wiki" />
              </Field>
            </div>
          </div>
          <Field label="网址">
            <input className="input mono" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com" />
          </Field>
          <Field label="描述">
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="一句话说明这个网站" />
          </Field>
          <div>
            <div className="label" style={{ marginBottom: 8 }}>颜色</div>
            <div className="palette">
              {COLORS.map((c) => (
                <button key={c} className={`swatch ${color === c ? 'active' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
              ))}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  )
}
