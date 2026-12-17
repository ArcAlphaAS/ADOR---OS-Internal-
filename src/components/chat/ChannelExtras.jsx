import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import PersonAvatar from './PersonAvatar'
import { membersOf, isPrivate, userLabel } from '../../lib/chat'
import { BellIcon, PlusIcon, GlobeIcon, LockIcon } from '../icons'

// Piezas de "canal vivo": la bienvenida al inicio del historial, la fila de marcadores bajo el título,
// y el selector de avisos del canal.

const when = (ts) => (ts?.toDate ? ts.toDate().toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' }) : null)

// Al inicio del canal: qué es, para qué sirve, quién lo creó y quién está dentro.
export function ChannelWelcome({ conversation, users }) {
  const isGroup = conversation.kind === 'group'
  const priv = isPrivate(conversation)
  const uids = membersOf(conversation, users)
  const byId = Object.fromEntries(users.map((u) => [u.id, u]))
  const people = uids.map((id) => byId[id]).filter(Boolean)
  const created = when(conversation.createdAt)
  return (
    <div className="mx-1 mb-6 rounded-[24px] bg-white/[0.04] px-5 pb-5 pt-6">
      <span className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-[#2C2C2E] text-[22px] text-[#F4EEE2]" aria-hidden="true">{isGroup ? '💬' : '#'}</span>
      <h2 className="mt-3 text-[22px] font-semibold tracking-[-0.015em] text-[#F5F5F5]">{isGroup ? conversation.name : `#${conversation.name}`}</h2>
      <p className="mt-1 text-[14px] leading-snug text-[#9A9A9F]">
        {conversation.description || (isGroup ? 'Un grupo privado para hablar de algo puntual.' : 'Aquí empieza el canal. Cuéntales a los demás para qué sirve.')}
      </p>
      <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-[#6E6E73]">
        {priv ? <LockIcon size={12} /> : <GlobeIcon size={12} />}
        {priv ? 'Solo por invitación' : 'Toda la empresa'}
        {conversation.createdBy && <span>· Creado por {conversation.createdBy.split(' ')[0]}{created ? ` el ${created}` : ''}</span>}
      </p>
      {people.length > 0 && (
        <div className="mt-4 flex items-center gap-3">
          <div className="flex -space-x-2">
            {people.slice(0, 6).map((u) => (
              <span key={u.id} className="rounded-full ring-2 ring-[#1A1A1C]"><PersonAvatar uid={u.id} size={28} /></span>
            ))}
          </div>
          <span className="text-[13px] text-[#9A9A9F]">{people.length} {people.length === 1 ? 'persona' : 'personas'} · {people.slice(0, 2).map((u) => userLabel(u).split(' ')[0]).join(', ')}{people.length > 2 ? ` y ${people.length - 2} más` : ''}</span>
        </div>
      )}
    </div>
  )
}

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }
const clean = (url) => (/^https?:\/\//i.test(url) ? url : `https://${url}`)

// Enlaces clave del canal (el Drive del cliente, el documento del proceso), siempre a la vista.
export function BookmarksBar({ bookmarks = [], onChange }) {
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const add = () => {
    if (!url.trim()) return
    const item = { id: `b${Date.now().toString(36)}`, title: title.trim() || hostOf(clean(url.trim())), url: clean(url.trim()) }
    onChange([...bookmarks, item])
    setTitle(''); setUrl(''); setAdding(false)
  }
  if (bookmarks.length === 0 && !adding) {
    return (
      <button type="button" onClick={() => setAdding(true)} className="mt-2 flex items-center gap-1.5 self-start rounded-full px-2.5 py-1 text-[12.5px] text-[#8A8A8A] transition-colors hover:bg-white/[0.06] hover:text-[#F4EEE2]">
        <PlusIcon size={11} /> Añadir un marcador
      </button>
    )
  }
  return (
    <div className="mt-2">
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
        {bookmarks.map((b) => (
          <span key={b.id} className="group flex flex-shrink-0 items-center gap-1 rounded-full bg-white/[0.07] pl-3 pr-1.5 py-1 text-[12.5px]">
            <a href={b.url} target="_blank" rel="noreferrer" className="max-w-[180px] truncate text-[#E4E4E4]">🔗 {b.title}</a>
            <button type="button" aria-label={`Quitar ${b.title}`} onClick={() => onChange(bookmarks.filter((x) => x.id !== b.id))} className="flex h-4 w-4 items-center justify-center rounded-full text-[#8A8A8A] hover:bg-white/[0.1] hover:text-[#F5F5F5]">×</button>
          </span>
        ))}
        {!adding && (
          <button type="button" onClick={() => setAdding(true)} aria-label="Añadir marcador" className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-[#8A8A8A] hover:text-[#F4EEE2]"><PlusIcon size={12} /></button>
        )}
      </div>
      {adding && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-[14px] bg-white/[0.05] p-2">
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nombre (opcional)" className="min-w-[110px] flex-1 rounded-lg bg-[#141414] px-3 py-1.5 text-[14px] text-[#F5F5F5] outline-none placeholder:text-[#858585]" />
          <input value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="Enlace" inputMode="url" className="min-w-[140px] flex-[2] rounded-lg bg-[#141414] px-3 py-1.5 text-[14px] text-[#F5F5F5] outline-none placeholder:text-[#858585]" />
          <button type="button" onClick={add} disabled={!url.trim()} className="rounded-full bg-[#F5F5F5] px-3.5 py-1.5 text-[13px] font-semibold text-[#0A0A0A] disabled:opacity-40">Añadir</button>
          <button type="button" onClick={() => { setAdding(false); setTitle(''); setUrl('') }} className="px-1 text-[13px] text-[#8A8A8A]">Cancelar</button>
        </div>
      )}
    </div>
  )
}

const LEVELS = [
  { id: 'all', label: 'Todos los mensajes', hint: 'Cada mensaje te avisa' },
  { id: 'mentions', label: 'Solo menciones', hint: 'Cuando te nombran o te responden' },
  { id: 'none', label: 'Silenciado', hint: 'Sin avisos; verás el punto de novedades' },
]

// Avisos de este canal a mano, en la cabecera (antes solo en Detalles): un toque, tres opciones.
export function NotifyLevelButton({ level = 'mentions', onChange }) {
  const [open, setOpen] = useState(false)
  const [btn, setBtn] = useState(null)
  const [rect, setRect] = useState(null)
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  const current = LEVELS.find((l) => l.id === level) || LEVELS[1]
  const toggle = () => { if (btn) setRect(btn.getBoundingClientRect()); setOpen((v) => !v) }
  return (
    <>
      <button ref={setBtn} type="button" onClick={toggle} title={`Avisos: ${current.label}`} aria-label={`Avisos: ${current.label}`} className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.07] text-[#F5F5F5] transition-colors hover:bg-white/[0.12]">
        <BellIcon size={16} />
        {level === 'none' && <span className="absolute right-[7px] top-[17px] h-px w-[18px] -rotate-45 bg-[#F5F5F5]" />}
        {level === 'all' && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#F4EEE2] ring-2 ring-[#1C1C1E]" />}
      </button>
      {open && rect && createPortal(
        <>
          <div className="fixed inset-0 z-[998]" onClick={() => setOpen(false)} />
          <motion.div initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.16, ease: 'easeOut' }} className="z-[999]" style={{ position: 'fixed', top: rect.bottom + 8, right: Math.max(12, window.innerWidth - rect.right), width: Math.min(280, window.innerWidth - 24) }}>
            <div className="ador-modal-surface rounded-[20px] p-1.5">
              {LEVELS.map((l) => (
                <button key={l.id} type="button" onClick={() => { onChange(l.id); setOpen(false) }} className="flex w-full items-start gap-3 rounded-[14px] px-3 py-2.5 text-left hover:bg-white/[0.06]">
                  <span className="mt-0.5 w-4 text-[14px] text-[#F4EEE2]">{level === l.id ? '✓' : ''}</span>
                  <span>
                    <span className="block text-[14.5px] text-[#F5F5F5]">{l.label}</span>
                    <span className="block text-[12.5px] text-[#8E8E93]">{l.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </motion.div>
        </>,
        document.body
      )}
    </>
  )
}
