import { notifyFail } from '../../lib/notifyFail'
import { PlanCard } from '../common/Plan'
import { releaseAudio } from '../../lib/audioBoost'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { EMOJIS, findDriveLink, driveDocType, splitLinks, splitFormatting, splitMentions, QUICK_REACTIONS, callState, reminderOptions, pollResults, isEmojiOnly } from '../../lib/chat'
import { getChatBlob, subscribeChatCall, respondToChatCall, setChatCallStatus } from '../../lib/firestore'
import { EditIcon, CloseIcon, FileIcon, FolderIcon, PhoneIcon, VideoIcon, SmileIcon, BookmarkIcon, PlayIcon, PauseIcon, MicIcon, ImageIcon, ReplyIcon, ForwardIcon, PollIcon, AlertIcon } from '../icons'
import PersonAvatar from './PersonAvatar'
import MessageActionSheet from './MessageActionSheet'
import MessageContextMenu from './MessageContextMenu'
import { isTouchLayout } from '../../lib/motion'
import usePhone from '../../hooks/usePhone'
import { createPortal } from 'react-dom'
import { driveFileKind } from '../../lib/googleDrive'
import { fetchLinkPreview, firstPreviewableUrl } from '../../lib/linkPreview'
import { haptic } from '../../lib/haptics'

// One message in a conversation: its bubble, attachments (image, voice,
// call card, Drive document), reactions, receipts, thread summary and the
// hover actions. Split out of ChatThread.jsx to keep each file focused.

// Graphite and gold (user's choice over the generic bright blue): your
// own messages are warm graphite with a thin gold edge, and gold marks
// what's yours or new — unread, mentions of you, read receipts, send.
const MINE_BG = '#1C1A16' // voice notes, polls: dark graphite cards
// Your text messages are brighter frosted glass with white ink; what you
// receive is darker glass (a cream/ivory fill was tried and looked beige, not
// Apple). Gold is reserved for what deserves to interrupt: important messages,
// mentions of you, pinned.
const MINE_INK = '#FFFFFF'
const MINE_BORDER = 'rgba(244,238,226,0.28)'

function formatTime(ts) {
  if (!ts?.toDate) return ''
  return ts.toDate().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })
}


export function formatDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Heavy payloads are fetched once per session and kept here, so replaying
// a voice note or reopening an image never re-downloads it.
const blobCache = new Map()
export function loadBlob(blobId) {
  if (!blobCache.has(blobId)) {
    // Un fallo (red, permisos) o un documento que aún no llega NO se queda guardado:
    // si no, la nota no volvería a cargar hasta recargar la app.
    const p = getChatBlob(blobId).then((v) => {
      if (!v) blobCache.delete(blobId)
      return v
    }, (e) => {
      blobCache.delete(blobId)
      throw e
    })
    blobCache.set(blobId, p)
  }
  return blobCache.get(blobId)
}

// ---- Rich text: links → mentions → formatting, all as React nodes ----
export const HighlightContext = createContext('')
// Marca las coincidencias de la búsqueda dentro de la conversación.
function Mark({ value }) {
  const q = useContext(HighlightContext)
  if (!q || !value) return value
  const low = value.toLowerCase()
  const out = []
  let from = 0
  let at
  while ((at = low.indexOf(q, from)) !== -1) {
    if (at > from) out.push(value.slice(from, at))
    out.push(<mark key={at} className="rounded-[3px] bg-[#F4EEE2] px-px text-[#0A0A0A]">{value.slice(at, at + q.length)}</mark>)
    from = at + q.length
  }
  out.push(value.slice(from))
  return out
}

function Formatted({ text }) {
  return splitFormatting(text).map((part, i) => {
    if (part.type === 'bold') return <strong key={i} className="font-semibold"><Mark value={part.value} /></strong>
    if (part.type === 'italic') return <em key={i}><Mark value={part.value} /></em>
    if (part.type === 'strike') return <s key={i} className="opacity-70"><Mark value={part.value} /></s>
    if (part.type === 'code')
      return (
        <code key={i} className="rounded bg-black/30 px-1 py-px font-mono text-[12.5px]">
          {part.value}
        </code>
      )
    return <span key={i}><Mark value={part.value} /></span>
  })
}

function RichText({ text, mentions, currentUid, onIvory = false }) {
  return splitLinks(text).map((part, i) =>
    part.type === 'link' ? (
      <a key={i} href={part.value} target="_blank" rel="noopener noreferrer" className={`break-all underline underline-offset-2 ${onIvory ? 'decoration-black/30 hover:decoration-black/70' : 'decoration-white/30 hover:decoration-white/70'}`}>
        {part.value}
      </a>
    ) : (
      <span key={i}>
        {splitMentions(part.value, mentions).map((seg, j) =>
          seg.type === 'mention' ? (
            <span
              key={j}
              className="rounded px-0.5 font-medium"
              style={onIvory ? (seg.uid === currentUid ? { background: 'rgba(184,134,11,0.22)', color: '#6B4A00' } : { background: 'rgba(0,0,0,0.08)', color: MINE_INK }) : seg.uid === currentUid ? { background: 'rgba(184,134,11,0.25)', color: '#E8C15A' } : { background: 'rgba(255,255,255,0.1)', color: '#F2EBDD' }}
            >
              {seg.value}
            </span>
          ) : (
            <Formatted key={j} text={seg.value} />
          )
        )}
      </span>
    )
  )
}

// The official version of a document lives in Google Drive — this card is
// how that distinction shows up in the thread: a Drive link reads as "the
// record," a pasted image reads as "part of the conversation."
// A task, client or objetivo shared from ADOR OS (attachment.kind 'entity'):
// a card that opens the real thing.
const ENTITY_META = { task: { emoji: '✅', label: 'Tarea' }, client: { emoji: '🏢', label: 'Cliente' }, objetivo: { emoji: '🎯', label: 'Objetivo' } }
function EntityCard({ attachment, onOpen }) {
  const meta = ENTITY_META[attachment.entityType] || ENTITY_META.task
  return (
    <button
      type="button"
      onClick={() => onOpen?.(attachment)}
      className="flex max-w-[320px] items-center gap-2.5 rounded-xl border border-[#F4EEE2]/40 bg-white/[0.04] px-3 py-2 text-left transition-colors hover:bg-white/[0.07]"
    >
      <span className="text-[18px]">{meta.emoji}</span>
      <span className="min-w-0">
        <span className="block truncate text-[12.5px] font-medium text-[#F5F5F5]">{attachment.title}</span>
        <span className="block text-[11px] text-[#BDB7AB]">
          {meta.label}
          {attachment.subtitle ? ` · ${attachment.subtitle}` : ''} · abrir
        </span>
      </span>
    </button>
  )
}

// A file picked from Google Drive (attachment.kind 'drive'): its real name
// and type, opening in Drive.
function DriveFileCard({ attachment }) {
  return (
    <a
      href={attachment.url}
      target="_blank"
      rel="noopener noreferrer"
      className="flex w-[280px] items-center gap-3 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-3 transition-colors duration-150 hover:border-white/[0.2]"
    >
      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg" style={{ background: 'rgba(244,238,226,0.1)', color: '#F4EEE2' }}>
        {attachment.iconUrl ? <img decoding="async" src={attachment.iconUrl} alt="" className="h-4 w-4" /> : <FileIcon size={16} />}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[12.5px] font-medium text-[#F5F5F5]">{attachment.name}</span>
        <span className="block text-[11px] text-[#BDB7AB]">{driveFileKind(attachment.mimeType)} en Google Drive · abrir</span>
      </span>
    </a>
  )
}

function DriveCard({ url }) {
  const type = driveDocType(url)
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="flex w-[280px] items-center gap-3 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-3 transition-colors duration-150 hover:border-white/[0.2]"
    >
      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg" style={{ background: 'rgba(244,238,226,0.1)', color: '#F4EEE2' }}>
        {type === 'Carpeta' ? <FolderIcon size={16} /> : <FileIcon size={16} />}
      </span>
      <span className="min-w-0">
        <span className="block text-[12.5px] font-medium text-[#F5F5F5]">{type} en Google Drive</span>
        <span className="block text-[11px] text-[#BDB7AB]">Documento oficial · abrir en Drive</span>
      </span>
    </a>
  )
}

// Images carry only a small thumbnail inline; the full-size version sits in
// chatBlobs and loads when clicked. Older image messages (before the split)
// have the full `dataUrl` inline and still render the same way.
// After 90 days a conversation file is deleted (lib/chatRetention.js); its
// message keeps this stub so the thread still makes sense.
function ExpiredAttachment({ attachment }) {
  const voice = attachment.kind === 'voice'
  return (
    <span
      className="inline-flex items-center gap-2 rounded-xl border border-dashed border-white/[0.12] px-3 py-2 text-[12.5px] text-[#8A8A8A]"
      title="Los archivos de conversación se borran a los 90 días. Lo importante va en Google Drive."
    >
      {voice ? <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4.5 10v4M8.25 7v10M12 4v16M15.75 8v8M19.5 10.5v3" /></svg> : <ImageIcon size={13} />}
      {voice ? 'Nota de voz expirada' : `Imagen expirada${attachment.name ? ` · ${attachment.name}` : ''}`}
    </span>
  )
}

function ImageAttachment({ attachment, onOpen }) {
  if (attachment.expired) return <ExpiredAttachment attachment={attachment} />
  const src = attachment.thumbUrl || attachment.dataUrl
  return (
    <button type="button" onClick={() => onOpen(attachment)} className="block text-left">
      <img decoding="async" src={src} alt={attachment.name || 'Imagen'} loading="lazy" className="max-h-[320px] max-w-[min(72vw,300px)] rounded-xl border border-white/[0.08] object-cover max-md:rounded-[18px] max-md:border-0" />
      <span className="mt-1 block px-1 text-[11px] text-[#8A8A8A] max-md:hidden">Archivo de conversación · {attachment.name}</span>
    </button>
  )
}

// Several photos sent one after another by the same person show as ONE fanned
// stack of cards with a "N fotos" pill (ChatThread merges them). Tapping opens
// a gallery of all of them; each photo there opens in the lightbox.
function ImageAlbum({ attachments, onOpen }) {
  const [open, setOpen] = useState(false)
  const n = attachments.length
  const pick = [attachments[0], attachments[Math.floor(n / 2)], attachments[n - 1]].filter((a, i, arr) => arr.indexOf(a) === i).slice(0, 3)
  const src = (a) => a.thumbUrl || a.dataUrl
  // back card centered and a little higher; front cards fan out to each side
  const cards = pick.length === 1 ? [{ a: pick[0], x: 70, y: 8, r: 0, z: 1 }] : pick.length === 2 ? [{ a: pick[0], x: 22, y: 14, r: -6, z: 2 }, { a: pick[1], x: 108, y: 10, r: 6, z: 3 }] : [{ a: pick[1], x: 66, y: 2, r: 0, z: 1 }, { a: pick[0], x: 14, y: 16, r: -7, z: 2 }, { a: pick[2], x: 118, y: 16, r: 7, z: 3 }]
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Ver ${n} fotos`} className="relative block h-[214px] w-[270px] max-w-full text-left">
        {cards.map(({ a, x, y, r, z }, i) => (
          <img decoding="async"
            key={i}
            src={src(a)}
            alt=""
            loading="lazy"
            className="absolute h-[184px] w-[138px] rounded-[18px] border-[3px] border-white object-cover shadow-[0_10px_28px_rgba(0,0,0,0.5)]"
            style={{ left: x, top: y, zIndex: z, transform: `rotate(${r}deg)` }}
          />
        ))}
        <span className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border border-white/50 bg-white/35 px-4 py-1.5 text-[14px] font-medium text-white shadow-[0_4px_14px_rgba(0,0,0,0.3)] backdrop-blur-xl">
          {n} {n === 1 ? 'foto' : 'fotos'}
        </span>
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-[70] flex flex-col bg-black/90 backdrop-blur-md" onClick={() => setOpen(false)}>
            <div className="flex items-center justify-between px-5 pb-3 pt-[calc(env(safe-area-inset-top,0px)+16px)]" onClick={(e) => e.stopPropagation()}>
              <p className="text-[15px] font-semibold text-[#F5F5F5]">{n} fotos</p>
              <button type="button" onClick={() => setOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.1] text-[#F5F5F5]" aria-label="Cerrar">
                <CloseIcon size={14} />
              </button>
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-3 content-start gap-1.5 overflow-y-auto px-3 pb-8" onClick={(e) => e.stopPropagation()}>
              {attachments.map((a, i) => (
                <button key={i} type="button" onClick={() => onOpen(a)} className="aspect-square overflow-hidden rounded-xl">
                  <img decoding="async" src={src(a)} alt={a.name || 'Foto'} loading="lazy" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          </div>,
          document.body
        )}
    </>
  )
}

function VoiceNote({ attachment, mine }) {
  if (attachment.expired) return <ExpiredAttachment attachment={attachment} />
  return <VoicePlayer attachment={attachment} mine={mine} />
}

// Solo suena una nota a la vez: al empezar otra, la anterior se pausa y se suelta.
let stopActiveVoice = null

function VoicePlayer({ attachment, mine }) {
  const resumeAt = useRef(0)
  const audioRef = useRef(null)
  const [state, setState] = useState('idle') // idle | loading | playing | paused | error
  const [failMsg, setFailMsg] = useState('')
  const [progress, setProgress] = useState(0)
  const [speed, setSpeed] = useState(1)

  const boostRef = useRef(null)
  useEffect(() => () => { releaseAudio(audioRef.current) }, [])
  // 1× → 1,5× → 2×, como en WhatsApp: escuchar una nota larga sin perder tiempo.
  const cycleSpeed = () => {
    const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1
    setSpeed(next)
    if (audioRef.current) audioRef.current.playbackRate = next
  }

  // Safari solo deja reproducir dentro del toque: la grabación se baja antes (al aparecer la
  // nota en pantalla) para que, al tocar, `play()` sea inmediato.
  const wrapRef = useRef(null)
  useEffect(() => {
    const el = wrapRef.current
    if (!el || !attachment.blobId || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        loadBlob(attachment.blobId).catch(() => {})
        io.disconnect()
      }
    })
    io.observe(el)
    return () => io.disconnect()
  }, [attachment.blobId])

  const fail = (msg, err) => {
    console.error('Nota de voz:', msg, err || '')
    audioRef.current = null
    setFailMsg(msg)
    setState('error')
  }

  const toggle = async () => {
    if (state === 'playing') {
      // Al pausar se suelta el audio por completo (no queda activo en el sistema) y se
      // recuerda el punto para seguir desde ahí.
      resumeAt.current = audioRef.current?.currentTime || 0
      releaseAudio(audioRef.current)
      audioRef.current = null
      setState('paused')
      return
    }
    if (!audioRef.current) {
      setState('loading')
      setFailMsg('')
      let dataUrl = null
      try {
        dataUrl = await loadBlob(attachment.blobId)
      } catch (e) {
        return fail('No se pudo descargar la nota. Toca para reintentar.', e)
      }
      if (!dataUrl) return fail('La grabación no está disponible. Toca para reintentar.')
      const audio = new Audio(dataUrl)
      audio.ontimeupdate = () => setProgress(audio.currentTime / (attachment.duration || (Number.isFinite(audio.duration) ? audio.duration : 0) || 1))
      audio.onended = () => {
        setState('idle')
        setProgress(0)
        releaseAudio(audio)
        resumeAt.current = 0
        if (stopActiveVoice) stopActiveVoice = null
        audioRef.current = null // la próxima vez se vuelve a armar desde la copia en memoria
      }
      audio.onerror = () => fail('Este dispositivo no puede reproducir este audio.', audio.error)
      audio.playbackRate = speed
      if (resumeAt.current > 0) {
        const at = resumeAt.current
        audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = at } catch { /* sin posición */ } }, { once: true })
      }
      audioRef.current = audio
    }
    try {
      stopActiveVoice?.()
      stopActiveVoice = () => {
        releaseAudio(audioRef.current)
        audioRef.current = null
        resumeAt.current = 0
        setState('idle')
        setProgress(0)
      }
      await audioRef.current.play()
      setState('playing')
    } catch (e) {
      fail(e?.name === 'NotAllowedError' ? 'El navegador bloqueó el sonido. Toca otra vez.' : 'No se pudo reproducir. Toca para reintentar.', e)
    }
  }

  const showSpeed = state === 'playing' || state === 'paused' || speed !== 1
  return (
    <div ref={wrapRef} className={`flex w-[280px] max-w-full flex-wrap items-center gap-3 overflow-hidden rounded-[22px] px-3 py-2.5 ${mine ? 'max-md:!border-0 max-md:!bg-[#2C2C2E]' : 'max-md:!bg-[#1C1C1E]'}`} style={{ background: mine ? MINE_BG : 'rgba(255,255,255,0.06)', border: mine ? `1px solid ${MINE_BORDER}` : '1px solid transparent' }}>
      <button type="button" onClick={toggle} aria-label={state === 'playing' ? 'Pausar' : 'Escuchar'} className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full transition-colors duration-150" style={{ background: state === 'playing' ? '#F5F5F5' : 'rgba(255,255,255,0.14)', color: state === 'playing' ? '#0A0A0A' : '#FFFFFF' }}>
        {state === 'playing' ? <PauseIcon size={15} /> : state === 'loading' ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/60 border-t-transparent" /> : <PlayIcon size={14} />}
      </button>
      {attachment.peaks?.length ? (
        // La forma real de la grabación; lo ya reproducido se pinta de blanco.
        <div className="flex h-8 min-w-0 flex-1 items-center gap-[2px]">
          {attachment.peaks.map((p, i) => (
            <span key={i} className="flex-1 rounded-full transition-colors duration-150" style={{ height: `${Math.max(14, p)}%`, minWidth: 1.5, background: i / attachment.peaks.length < progress ? '#FFFFFF' : 'rgba(255,255,255,0.32)' }} />
          ))}
        </div>
      ) : (
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.2]">
          <div className="h-full rounded-full bg-white transition-[width] duration-200" style={{ width: `${Math.min(100, progress * 100)}%` }} />
        </div>
      )}
      <span className="flex-shrink-0 text-[12.5px] tabular-nums text-white/80">{formatDuration(attachment.duration)}</span>
      {state === 'error' && failMsg && <p className="w-full text-[11.5px] leading-snug text-[#FF8A84]">{failMsg}</p>}
      {showSpeed && (
        <button type="button" onClick={cycleSpeed} aria-label="Velocidad" className="flex-shrink-0 rounded-full bg-white/[0.16] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white">{speed === 1 ? '1×' : speed === 1.5 ? '1,5×' : '2×'}</button>
      )}
    </div>
  )
}

const CALL_TONE = {
  ringing: { color: '#4CAF50', bg: 'rgba(76,175,80,0.14)' },
  active: { color: '#4CAF50', bg: 'rgba(76,175,80,0.14)' },
  missed: { color: '#EF5350', bg: 'rgba(239,83,80,0.12)' },
  declined: { color: '#EF5350', bg: 'rgba(239,83,80,0.12)' },
  cancelled: { color: '#888888', bg: 'rgba(255,255,255,0.05)' },
  ended: { color: '#888888', bg: 'rgba(255,255,255,0.05)' },
  unknown: { color: '#888888', bg: 'rgba(255,255,255,0.05)' },
}

// Only recent calls keep a live listener on their chatCalls doc; older
// cards in a long thread render from the message alone.
const LIVE_CALL_MS = 6 * 60 * 60 * 1000

// Teams-style call card: its state changes live in the thread —
// Llamando… → En curso (with who's in) → Finalizada · 12 min, or
// Perdida / Rechazada / Cancelada. Unirse from the card also counts you in.
function CallCard({ call, authorName, mine, createdAt, currentUid, userName }) {
  const [callDoc, setCallDoc] = useState(null)
  const [, setTick] = useState(0)
  const live = call.callId && (!createdAt?.toMillis || Date.now() - createdAt.toMillis() < LIVE_CALL_MS)

  useEffect(() => (live ? subscribeChatCall(call.callId, setCallDoc) : undefined), [live, call.callId])

  const state = callDoc ? callState(callDoc, currentUid) : { key: call.callId ? 'unknown' : 'legacy', label: '' }
  // Re-check every few seconds while ringing so it flips to "perdida" on time.
  useEffect(() => {
    if (state.key !== 'ringing') return
    const t = setInterval(() => setTick((n) => n + 1), 3000)
    return () => clearInterval(t)
  }, [state.key])

  const video = call.type === 'video'
  const tone = CALL_TONE[state.key] || CALL_TONE.unknown
  // An old card (no live listener) or a finished call is just a quiet line —
  // a green "Unirse" on a call from hours ago reads as if it were still on.
  const stale = Boolean(createdAt?.toMillis && Date.now() - createdAt.toMillis() > 3 * 60 * 60 * 1000)
  const finished = ['ended', 'missed', 'declined', 'cancelled'].includes(state.key) || (stale && !callDoc)
  const canJoin = !finished && (!callDoc || state.key === 'ringing' || state.key === 'active')
  const joined = callDoc?.joinedUids?.includes(currentUid)
  const title = `${video ? 'Videollamada' : 'Llamada'}${state.label && state.key !== 'unknown' ? ` ${state.label}` : ''}`
  const subtitle =
    state.key === 'active'
      ? `${(state.joined || []).map((uid) => (userName(uid) || '').split(' ')[0]).join(', ')} ${state.joined.length === 1 ? 'está' : 'están'} en la llamada`
      : `${mine ? 'Iniciaste' : `${authorName} inició`} una reunión en Google Meet`

  const join = () => {
    if (call.callId && !joined) respondToChatCall(call.callId, currentUid, 'joined').catch(() => {})
    window.open(call.url, '_blank', 'noopener,noreferrer')
  }

  if (finished) {
    const bad = state.key === 'missed' || state.key === 'declined'
    const label = state.label && state.key !== 'unknown' ? state.label : 'terminó'
    return (
      <div className="flex w-fit max-w-full items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] py-1.5 pl-2.5 pr-3.5 text-[12px]" style={{ color: bad ? '#EF8A88' : '#9A9A9A' }}>
        {video ? <VideoIcon size={13} /> : <PhoneIcon size={13} />}
        <span className="truncate">
          {video ? 'Videollamada' : 'Llamada'} · {label}
        </span>
        {state.key === 'missed' && !mine && (
          <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('ador:chat-call', { detail: { type: video ? 'video' : 'audio' } }))} className="ml-1 rounded-full bg-white/[0.1] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#F5F5F5] hover:bg-white/[0.16]">
            Devolver llamada
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="flex w-[300px] flex-col gap-2.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-3">
      <div className="flex items-center gap-3">
        <span className="relative flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full" style={{ background: tone.bg, color: tone.color }}>
          {state.key === 'ringing' && <span className="absolute inset-0 rounded-full" style={{ background: tone.bg, animation: 'ador-pulse 1.4s ease-in-out infinite' }} />}
          {video ? <VideoIcon size={16} /> : <PhoneIcon size={15} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] font-medium" style={{ color: state.key === 'missed' || state.key === 'declined' ? '#EF8A88' : '#F5F5F5' }}>
            {title}
          </span>
          <span className="block truncate text-[11px] text-[#858585]">{subtitle}</span>
        </span>
      </div>
      {(canJoin || (mine && state.key === 'ringing')) && (
        <div className="flex items-center gap-2">
          {canJoin && (
            <button type="button" onClick={join} className="rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold" style={{ background: '#F4EEE2', color: '#1C1A16' }}>
              {joined ? 'Volver a la llamada' : 'Unirse'}
            </button>
          )}
          {mine && state.key === 'ringing' && (
            <button type="button" onClick={() => setChatCallStatus(call.callId, 'cancelled', currentUid).catch(notifyFail)} className="rounded-full border border-white/[0.12] px-3 py-1.5 text-[12.5px] text-[#CCCCCC] hover:text-[#F5F5F5]">
              Cancelar
            </button>
          )}
          {state.key === 'active' && joined && (
            <button type="button" onClick={() => setChatCallStatus(call.callId, 'ended', currentUid).catch(notifyFail)} className="ml-auto rounded-full border border-[#EF5350]/40 px-3 py-1.5 text-[12.5px] text-[#EF8A88] hover:bg-[#EF5350]/10">
              Finalizar
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Reactions({ reactions, currentUid, userName, onReact, mine, phone }) {
  const entries = Object.entries(reactions || {}).filter(([, uids]) => uids?.length)
  if (!entries.length) return null
  // Teléfono: las reacciones son un globito pegado al borde de abajo de la burbuja (se montan
  // sobre ella), con un aro del color del fondo, como el tapback de iOS.
  return (
    <div className={`flex flex-wrap gap-1 ${phone ? `-mt-3 mb-1 ${mine ? 'justify-end pr-3' : 'justify-start pl-3'} relative z-[1]` : ''}`}>
      {entries.map(([emoji, uids]) => {
        const mine = uids.includes(currentUid)
        return (
          <button
            key={emoji}
            type="button"
            title={uids.map(userName).join(', ')}
            onClick={() => onReact(emoji, mine)}
            className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[12.5px] transition-colors ${phone ? 'border-0' : 'border'}`}
            style={phone ? { background: mine ? '#4a4a4d' : '#2c2c2e', boxShadow: '0 0 0 2.5px #000', color: '#F2F2F2' } : {
              borderColor: mine ? 'rgba(244,238,226,0.4)' : 'rgba(255,255,255,0.1)',
              background: mine ? 'rgba(244,238,226,0.12)' : 'rgba(255,255,255,0.03)',
              color: '#DDDDDD',
            }}
          >
            {emoji} <span className="text-[11px]">{uids.length}</span>
          </button>
        )
      })}
    </div>
  )
}

// ✓ sent · ✓✓ read (blue) · a small clock while the server hasn't
// confirmed it yet. Hover says who has read it in a group.
function Ticks({ receipt, userName, onIvory = false }) {
  if (!receipt) return null
  if (receipt.state === 'sending') return <span className="text-[10px] text-[#8A8A8A]" title="Enviando">◷</span>
  const read = receipt.state === 'read'
  const title = read ? 'Leído' : receipt.readers.length ? `Leído por ${receipt.readers.map(userName).join(', ')}` : 'Enviado'
  return (
    <span title={title} className="inline-flex items-center" style={{ color: onIvory ? (read ? MINE_INK : 'rgba(26,24,20,0.45)') : read ? '#F4EEE2' : '#858585' }}>
      <svg width={read ? 16 : 11} height="10" viewBox={read ? '0 0 16 10' : '0 0 11 10'} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M1 5.2 3.8 8 10 1.8" />
        {read && <path d="M6.5 7.3 7.2 8 13.4 1.8" />}
      </svg>
    </span>
  )
}

function timeAgoShort(ts) {
  if (!ts?.toMillis) return ''
  const min = Math.floor((Date.now() - ts.toMillis()) / 60000)
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${min} min`
  if (min < 1440) return `hace ${Math.floor(min / 60)} h`
  return ts.toDate().toLocaleDateString('es', { day: 'numeric', month: 'short' })
}

// Slack's thread summary under a message: who's in it, how many replies,
// when the last one landed. Click opens the thread panel.
function ThreadSummary({ message, userName, onOpen }) {
  if (!message.replyCount) return null
  const uids = (message.replyUids || []).slice(0, 4)
  return (
    <button type="button" onClick={onOpen} className="group/thread flex items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-white/[0.04]">
      <span className="flex -space-x-1.5">
        {uids.map((uid) => (
          <span key={uid} className="rounded-full ring-2 ring-[#000000]">
            <PersonAvatar uid={uid} name={userName(uid)} size={18} />
          </span>
        ))}
      </span>
      <span className="whitespace-nowrap text-[12.5px] font-medium text-[#F4EEE2] group-hover/thread:underline">
        {message.replyCount} {message.replyCount === 1 ? 'respuesta' : 'respuestas'}
      </span>
      <span className="whitespace-nowrap text-[11px] text-[#8A8A8A]">Última {timeAgoShort(message.lastReplyAt)}</span>
    </button>
  )
}

// "Responder citando": the quoted message sits on top of the reply, inside
// the same bubble column, WhatsApp-style. Click jumps to the original.
function QuoteBlock({ quote, mine, onJump }) {
  return (
    <button
      type="button"
      onClick={() => onJump?.(quote.id)}
      title="Ir al mensaje original"
      className="block max-w-[360px] rounded-xl border-l-2 px-3 py-1.5 text-left transition-colors hover:bg-white/[0.06]"
      style={{ borderColor: '#F4EEE2', background: mine ? 'rgba(244,238,226,0.06)' : 'rgba(255,255,255,0.04)' }}
    >
      <span className="flex items-center gap-1 text-[11px] font-medium text-[#F4EEE2]">
        {quote.authorName || 'Mensaje'}
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="opacity-60"><path d="M7 17 17 7M8 7h9v9" /></svg>
      </span>
      <span className="line-clamp-2 block text-[12.5px] text-[#AAAAAA]">{quote.text}</span>
    </button>
  )
}

// Encuesta: each option is a button with its live result bar behind it,
// your choice in gold, and who voted (faces). The author can close it;
// once closed, the results stay and nobody can vote.
function PollCard({ message, mine, currentUid, userName, onVote, onClose }) {
  const { poll } = message
  const { options, totalVoters, max } = pollResults(message)
  const closed = poll.closed
  return (
    <div className="flex w-[320px] flex-col gap-2 rounded-2xl border px-3.5 py-3" style={{ borderColor: mine ? MINE_BORDER : 'rgba(255,255,255,0.1)', background: mine ? MINE_BG : 'rgba(255,255,255,0.04)' }}>
      <p className="flex items-start gap-2 text-[13.5px] font-medium leading-snug text-[#F5F5F5]">
        <PollIcon size={14} className="mt-0.5 flex-shrink-0 text-[#F4EEE2]" />
        {poll.question}
      </p>
      <div className="flex flex-col gap-1.5">
        {options.map((o) => {
          const voted = o.uids.includes(currentUid)
          const pct = totalVoters ? Math.round((o.count / totalVoters) * 100) : 0
          const leading = closed && o.count > 0 && o.count === max
          return (
            <button
              key={o.id}
              type="button"
              disabled={closed}
              onClick={() => onVote(o.id)}
              title={o.uids.length ? o.uids.map(userName).join(', ') : 'Sin votos'}
              className="relative overflow-hidden rounded-lg border px-3 py-2 text-left transition-colors enabled:hover:border-white/[0.25] disabled:cursor-default"
              style={{ borderColor: voted ? 'rgba(244,238,226,0.55)' : 'rgba(255,255,255,0.1)' }}
            >
              <span className="absolute inset-y-0 left-0 transition-[width] duration-300" style={{ width: `${pct}%`, background: voted || leading ? 'rgba(244,238,226,0.14)' : 'rgba(255,255,255,0.06)' }} />
              <span className="relative flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[12.5px]" style={{ color: voted ? '#F4EEE2' : '#DDDDDD', fontWeight: voted || leading ? 600 : 400 }}>
                  {voted && '✓ '}
                  {o.label}
                </span>
                {o.uids.length > 0 && (
                  <span className="flex -space-x-1">
                    {o.uids.slice(0, 3).map((uid) => (
                      <span key={uid} className="rounded-full ring-1 ring-[#141414]">
                        <PersonAvatar uid={uid} name={userName(uid)} size={16} />
                      </span>
                    ))}
                  </span>
                )}
                <span className="w-9 flex-shrink-0 text-right text-[11px] text-[#AAAAAA]">{pct}%</span>
              </span>
            </button>
          )
        })}
      </div>
      <p className="flex items-center gap-1.5 text-[11px] text-[#858585]">
        {totalVoters} {totalVoters === 1 ? 'voto' : 'votos'} · {closed ? 'Encuesta cerrada' : poll.multi ? 'Varias respuestas' : 'Una respuesta'}
        {mine && (
          <button type="button" onClick={() => onClose(!closed)} className="ml-auto text-[#F4EEE2] hover:underline">
            {closed ? 'Reabrir' : 'Cerrar encuesta'}
          </button>
        )}
      </p>
    </div>
  )
}

// Importante: the author sees who has confirmed and who's missing; everyone
// else gets a "Confirmar lectura" button until they press it.
function ImportantFooter({ message, mine, currentUid, audienceUids, userName, onAck }) {
  const expected = (audienceUids || []).filter((uid) => uid !== message.authorUid)
  const acks = message.acks || []
  const confirmed = expected.filter((uid) => acks.includes(uid))
  const missing = expected.filter((uid) => !acks.includes(uid))
  if (mine) {
    return (
      <p className="flex items-center gap-1.5 px-1 text-[11px]" style={{ color: missing.length ? '#E8C15A' : '#8FD19A' }} title={missing.length ? `Falta: ${missing.map(userName).join(', ')}` : 'Todos confirmaron'}>
        <AlertIcon size={11} />
        Confirmado por {confirmed.length} de {expected.length}
        {missing.length > 0 && missing.length <= 3 && <span className="text-[#858585]"> · falta {missing.map((uid) => (userName(uid) || '').split(' ')[0]).join(', ')}</span>}
      </p>
    )
  }
  if (acks.includes(currentUid)) return <p className="px-1 text-[11px] text-[#8FD19A]">✓ Confirmaste la lectura</p>
  return (
    <button type="button" onClick={onAck} className="rounded-full border border-[#B8860B]/60 bg-[#B8860B]/[0.12] px-3 py-1 text-[12.5px] font-medium text-[#E8C15A] hover:bg-[#B8860B]/[0.2]">
      Confirmar lectura
    </button>
  )
}

function ActionIcon({ title, onClick, children, danger, active }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-white/[0.08]"
      style={{ color: danger ? '#EF5350' : active ? '#F4EEE2' : '#888888' }}
    >
      {children}
    </button>
  )
}

// Hover reveals the message's actions — react, save, and (your own) edit
// and delete. All inline in the row, never a floating menu, so nothing
// needs portaling. Call cards and media can be deleted but not edited.
export function MessageBubble({ message, mine, groupStart = true, groupEnd = true, showAvatar = false, currentUid, saved, userName, userPhoto, receipt, onEdit, onDelete, onOpenProfile, onReact, onToggleSave, onOpenImage, onOpenThread, pinned, onTogglePin, onRemind, onCreateTask, onCreateEvent, onOpenEvent, onOpenTask, onOpenEntity, onReply, onForward, onJump, onVote, onClosePoll, onPlan, onAck, audienceUids, album }) {
  const phone = usePhone()
  const [editing, setEditing] = useState(false)
  const [ctx, setCtx] = useState(null) // desktop right-click position
  const [swipe, setSwipe] = useState(0) // phones: swipe right to reply
  const [draft, setDraft] = useState(message.text)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [picking, setPicking] = useState(false)
  const [grid, setGrid] = useState(false)
  // 'more' = the ⋯ menu (fijar · recordar · tarea); 'remind' = its time picker
  const [menu, setMenu] = useState(null)
  // Phones: press and hold → MessageActionSheet (no hover on a touch screen).
  const [sheet, setSheet] = useState(false)
  const press = useRef(null)
  const touch = isTouchLayout()
  const startPress = (e) => {
    if (!touch) return
    const t = e.touches?.[0]
    swipeRef.current = { x: t?.clientX, y: t?.clientY, locked: false }
    press.current = { x: t?.clientX, y: t?.clientY, timer: setTimeout(() => {
      press.current = null
      haptic()
      setSheet(true)
    }, 420) }
  }
  const swipeRef = useRef(null)
  const movePress = (e) => {
    const p = press.current
    const t = e.touches?.[0]
    if (p && t && Math.hypot(t.clientX - p.x, t.clientY - p.y) > 8) cancelPress()
    // Mostly-horizontal drag to the right = swipe to reply (WhatsApp/iMessage).
    const s = swipeRef.current
    if (s && t && onReply) {
      const dx = t.clientX - s.x
      const dy = t.clientY - s.y
      if (!s.locked && dx > 10 && dx > Math.abs(dy) * 1.6) s.locked = true
      if (s.locked) setSwipe(Math.max(0, Math.min(72, dx)))
    }
  }
  // Doble toque en el teléfono = reaccionar con ❤️ (como en Instagram y WhatsApp).
  const lastTap = useRef(0)
  const [heart, setHeart] = useState(false)
  const endPress = () => {
    const wasTap = Boolean(press.current) && !swipeRef.current?.locked
    cancelPress()
    if (wasTap && onReact) {
      const now = Date.now()
      if (now - lastTap.current < 320) {
        lastTap.current = 0
        haptic('heavy')
        setHeart(true)
        setTimeout(() => setHeart(false), 700)
        if (!(message.reactions?.['❤️'] || []).includes(currentUid)) onReact('❤️', false)
      } else lastTap.current = now
    }
    const s = swipeRef.current
    swipeRef.current = null
    if (s?.locked && swipe >= 56 && onReply) {
      haptic()
      onReply()
    }
    setSwipe(0)
  }
  const cancelPress = () => {
    if (press.current) clearTimeout(press.current.timer)
    press.current = null
  }
  const driveUrl = findDriveLink(message.text)
  const hasText = Boolean(message.text)
  // A message that's nothing but a Drive link shows just the card — the
  // raw URL in a bubble above it would say the same thing twice.
  const showBubble = hasText && message.text.trim() !== driveUrl
  // 1–3 emoji and nothing else: big, no bubble (a reply or an important
  // flag still needs the bubble to carry its marker).
  const emojiOnly = showBubble && isEmojiOnly(message.text) && !message.replyTo && !message.important

  if (editing) {
    return (
      <div className="flex max-w-[70%] flex-col items-end gap-1">
        <textarea
          autoFocus
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && draft.trim()) {
              e.preventDefault()
              onEdit(draft.trim())
              setEditing(false)
            }
            if (e.key === 'Escape') setEditing(false)
          }}
          className="w-[min(360px,75vw)] resize-none rounded-2xl border border-white/[0.2] bg-[#141414] px-3.5 py-2 text-[13.5px] text-[#F5F5F5] outline-none"
        />
        <p className="flex items-center gap-3 px-1 text-[11px] text-[#858585]">
          <span className="hidden lg:inline">Enter para guardar · Esc para cancelar</span>
          <button type="button" onClick={() => setEditing(false)} className="text-[12.5px] text-[#9A9A9A]">
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => {
              if (!draft.trim()) return
              onEdit(draft.trim())
              setEditing(false)
            }}
            className="text-[12.5px] font-semibold text-[#F4EEE2]"
          >
            Guardar
          </button>
        </p>
      </div>
    )
  }

  const messageOptions = [
    onReply && { label: 'Responder', onClick: onReply },
    onOpenThread && { label: 'Responder en hilo', onClick: onOpenThread },
    hasText && { label: 'Copiar texto', onClick: () => navigator.clipboard?.writeText(message.text).catch(notifyFail) },
    { label: saved ? 'Quitar de guardados' : 'Guardar', onClick: onToggleSave },
    onForward && !message.call && !message.poll && !message.plan && { label: 'Reenviar', onClick: onForward },
    onTogglePin && { label: pinned ? 'Desfijar' : 'Fijar', onClick: onTogglePin },
    onRemind && { label: 'Recordármelo…', remind: true },
    onCreateTask && !message.task && { label: 'Crear tarea', onClick: onCreateTask },
    onCreateEvent && !message.event && !message.call && { label: 'Crear evento', onClick: onCreateEvent },
    mine && hasText && !message.call && { label: 'Editar', onClick: () => setEditing(true) },
    mine && { label: 'Eliminar', delete: true, onClick: onDelete },
  ].filter(Boolean)

  const menuButton = (label, onClick) => (
    <button type="button" onClick={onClick} className="whitespace-nowrap rounded-full px-2.5 py-1 text-[12.5px] text-[#CCCCCC] hover:bg-white/[0.08] hover:text-[#F5F5F5]">
      {label}
    </button>
  )

  const actions = menu ? (
    // Inline, in the row itself — never a floating menu (no portal needed).
    <span className="flex flex-wrap items-center gap-0.5 rounded-2xl border border-white/[0.1] bg-[#141414] px-1 py-0.5 shadow-[0_6px_20px_rgba(0,0,0,0.45)]">
      {menu === 'more' ? (
        <>
          {onForward &&
            !message.call &&
            !message.poll &&
            menuButton('Reenviar', () => {
              onForward()
              setMenu(null)
            })}
          {onTogglePin &&
            menuButton(pinned ? 'Desfijar' : 'Fijar', () => {
              onTogglePin()
              setMenu(null)
            })}
          {onRemind && menuButton('Recordármelo', () => setMenu('remind'))}
          {onCreateTask &&
            !message.task &&
            menuButton('Crear tarea', () => {
              onCreateTask()
              setMenu(null)
            })}
          {onCreateEvent &&
            !message.event &&
            !message.call &&
            menuButton('Crear evento', () => {
              onCreateEvent()
              setMenu(null)
            })}
        </>
      ) : (
        reminderOptions().map((o) =>
          menuButton(o.label, () => {
            onRemind(o.at)
            setMenu(null)
          })
        )
      )}
      <button type="button" onClick={() => setMenu(null)} className="flex h-6 w-6 items-center justify-center rounded-full text-[#858585] hover:text-[#F5F5F5]">
        <CloseIcon size={10} />
      </button>
    </span>
  ) : (
    <span className="flex items-center gap-0.5 whitespace-nowrap rounded-full border border-white/[0.08] bg-[#141414] px-1 py-0.5 opacity-0 shadow-[0_6px_20px_rgba(0,0,0,0.45)] transition-opacity duration-150 group-hover:opacity-100">
      {/* Inside a group only the last message shows its time; the others
          reveal theirs on hover, like Slack. */}
      {!groupEnd && <span className="px-1 text-[11px] text-[#8A8A8A]">{formatTime(message.createdAt)}</span>}
      {picking ? (
        <span className="flex items-center gap-0.5 rounded-full border border-white/[0.1] bg-[#141414] px-1 py-0.5">
          {QUICK_REACTIONS.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => {
                onReact(e, (message.reactions?.[e] || []).includes(currentUid))
                setPicking(false)
              }}
              className="flex h-6 w-6 items-center justify-center rounded-full text-[15px] hover:bg-white/[0.08]"
            >
              {e}
            </button>
          ))}
          <button type="button" onClick={() => setGrid(true)} title="Más emojis" className="flex h-6 w-6 items-center justify-center rounded-full text-[15px] text-[#9A9A9A] hover:bg-white/[0.08]">＋</button>
        </span>
      ) : (
        <ActionIcon title="Reaccionar" onClick={() => setPicking(true)}>
          <SmileIcon size={14} />
        </ActionIcon>
      )}
      {onReply && (
        <ActionIcon title="Responder citando" onClick={onReply}>
          <ReplyIcon size={14} />
        </ActionIcon>
      )}
      {onOpenThread && (
        <ActionIcon title="Responder en hilo" onClick={onOpenThread}>
          <ThreadIcon />
        </ActionIcon>
      )}
      <ActionIcon title={saved ? 'Quitar de guardados' : 'Guardar mensaje'} onClick={onToggleSave} active={saved}>
        <BookmarkIcon size={13} filled={saved} />
      </ActionIcon>
      {(onForward || onTogglePin || onRemind || onCreateTask || onCreateEvent) && (
        <ActionIcon title="Más: reenviar, fijar, recordármelo, crear tarea o evento" onClick={() => setMenu('more')}>
          <span className="text-[15px] leading-none">⋯</span>
        </ActionIcon>
      )}
      {mine && hasText && !message.call && (
        <ActionIcon title="Editar" onClick={() => setEditing(true)}>
          <EditIcon size={12} />
        </ActionIcon>
      )}
      {mine && (
        <span onBlur={() => setConfirmDelete(false)}>
          <ActionIcon title={confirmDelete ? 'Pulsa otra vez para confirmar' : 'Eliminar'} danger={confirmDelete} onClick={() => (confirmDelete ? onDelete() : setConfirmDelete(true))}>
            <CloseIcon size={11} />
          </ActionIcon>
        </span>
      )}
    </span>
  )

  // Others' messages in channels and groups carry the author's face at the
  // top of each block (a spacer keeps the rest of the block aligned); DMs
  // skip it — it's always the same person.
  const avatarColumn =
    !mine && showAvatar ? (
      groupStart ? (
        <button type="button" onClick={() => onOpenProfile(message.authorUid)} className="mt-0.5 flex-shrink-0" title={message.authorName}>
          <PersonAvatar uid={message.authorUid} name={message.authorName} size={28} />
        </button>
      ) : (
        <span className="w-7 flex-shrink-0" />
      )
    ) : null

  return (
    // Capped at a comfortable reading width: on a wide screen, 75% of the
    // column made lines far too long to read.
    <div className={`group relative flex max-w-[86%] gap-2 md:max-w-[min(75%,600px)] ${mine ? 'flex-row-reverse' : ''}`} onMouseLeave={() => {
        setPicking(false)
        setMenu(null)
      }}>
      {avatarColumn}
      <div className={`flex min-w-0 flex-col gap-1 ${mine ? 'items-end' : 'items-start'}`}>
      {!mine && groupStart && showAvatar && (
        <button type="button" onClick={() => onOpenProfile(message.authorUid)} className="px-1 text-[12.5px] font-semibold text-[#CFC6B8] hover:underline">
          {message.authorName}
        </button>
      )}
      {/* Slack-style: the hover actions float over the bubble's top edge
          (absolute), anchored to the side with room — they used to sit in
          the row and took width even while invisible, squeezing the bubble
          in narrow layouts. */}
      <div className="relative flex items-center">
        {swipe > 8 && (
          <span className="pointer-events-none absolute -left-9 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full" style={{ background: swipe >= 56 ? '#F4EEE2' : 'rgba(255,255,255,0.1)', color: swipe >= 56 ? '#1C1A16' : '#BBBBBB', opacity: Math.min(1, swipe / 40), transform: `translateY(-50%) scale(${0.7 + Math.min(0.3, swipe / 180)})` }}>
            <ReplyIcon size={14} />
          </span>
        )}
        <div
          className={`absolute -top-4 z-10 max-w-[420px] ${touch ? 'hidden' : ''} ${mine ? 'right-0' : 'left-0'} ${menu ? '' : 'pointer-events-none group-hover:pointer-events-auto'}`}
        >
          {actions}
        </div>
        <div
          className={`flex flex-col gap-1.5 ${mine ? 'items-end' : 'items-start'} ${touch ? 'select-none' : ''}`}
          style={touch ? { WebkitTouchCallout: 'none', touchAction: 'pan-y', transform: swipe ? `translateX(${swipe}px)` : undefined, transition: swipe ? 'none' : 'transform 0.2s ease-out' } : undefined}
          onTouchStart={startPress}
          onTouchMove={movePress}
          onTouchEnd={endPress}
          onTouchCancel={endPress}
          onContextMenu={(e) => {
            if (touch) return e.preventDefault()
            // Links and images keep the browser's own menu (copy image, open link…).
            if (e.target.closest?.('a,img,textarea,input')) return
            e.preventDefault()
            setCtx({ x: e.clientX, y: e.clientY })
          }}
        >
          {message.forwarded && (
            <span className="flex items-center gap-1 px-1 text-[11px] italic text-[#8A8A8A]">
              <ForwardIcon size={11} /> Reenviado{message.forwarded.authorName ? ` · de ${message.forwarded.authorName.split(' ')[0]}` : ''}
              {message.forwarded.from ? ` en ${message.forwarded.from}` : ''}
            </span>
          )}
          {/* Importante reads as a gold edge on the bubble (below); the
              label only shows when there's no text bubble to carry it. */}
          {message.important && !showBubble && (
            <span className="flex items-center gap-1 px-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#F4EEE2]">
              <AlertIcon size={11} /> Importante
            </span>
          )}
          {message.replyTo && <QuoteBlock quote={message.replyTo} mine={mine} onJump={onJump} />}
          {message.plan && <PlanCard plan={message.plan} votes={message.planVotes} currentUid={currentUid} canManage={message.plan.createdByUid === currentUid} onAction={(a) => onPlan?.(a)} />}
          {message.poll && <PollCard message={message} mine={mine} currentUid={currentUid} userName={userName} onVote={(id) => onVote?.(id)} onClose={(closed) => onClosePoll?.(closed)} />}
          {message.call && <CallCard call={message.call} authorName={message.authorName} mine={mine} createdAt={message.createdAt} currentUid={currentUid} userName={userName} />}
          {album?.length > 1 ? <ImageAlbum attachments={album.map((m) => m.attachment)} onOpen={onOpenImage} /> : message.attachment?.kind === 'image' && <ImageAttachment attachment={message.attachment} onOpen={onOpenImage} />}
          {message.attachment?.kind === 'voice' && <VoiceNote attachment={message.attachment} mine={mine} />}
          {message.attachment?.kind === 'drive' && <DriveFileCard attachment={message.attachment} />}
          {message.attachment?.kind === 'gif' && <img decoding="async" src={message.attachment.url} alt={message.attachment.title || 'GIF'} loading="lazy" className="max-h-[240px] max-w-[260px] rounded-2xl" />}
          {message.attachment?.kind === 'entity' && <EntityCard attachment={message.attachment} onOpen={onOpenEntity} />}
          {showBubble && emojiOnly && (
            <div className="select-text px-1 py-0.5 text-[46px] leading-none" title={message.important ? 'Mensaje importante' : undefined}>
              {message.text.trim()}
            </div>
          )}
          {showBubble && !emojiOnly && (
            <div
              className={`whitespace-pre-wrap break-words leading-relaxed ${phone ? `rounded-[20px] px-4 py-2.5 text-[14.5px] ${mine ? 'ador-lg-mine' : 'ador-lg-theirs'} ${groupEnd && !message.important ? `ador-tail ${mine ? 'ador-tail-r' : 'ador-tail-l'}` : ''}` : 'rounded-[20px] px-4 py-2.5 text-[15px]'}`}
              style={{
                // Phones: flat Apple dark-mode greys (index.css .ador-lg-*) —
                // yours the elevated grey, what you receive the darker one.
                // Computers keep the flat look below.
                ...(phone
                  ? { '--b': mine ? '#3a3a3c' : '#1a1a1c' }
                  : {
                      background: mine ? '#3A3A3C' : '#1A1A1C',
                      border: '1px solid transparent',
                    }),
                color: mine ? MINE_INK : phone ? '#E8E8E8' : '#DDDDDD',
                // Only the last bubble of a block gets the "tail" corner;
                // bubbles inside a block keep softer inner corners.
                borderTopRightRadius: mine && !groupStart ? 8 : undefined,
                borderBottomRightRadius: mine ? (groupEnd ? 5 : 8) : undefined,
                borderTopLeftRadius: !mine && !groupStart ? 8 : undefined,
                borderBottomLeftRadius: !mine ? (groupEnd ? 5 : 8) : undefined,
                ...(message.important ? { borderLeft: '3px solid #E8C15A', ...(phone ? {} : { background: mine ? '#2C2C2E' : 'rgba(184,134,11,0.08)' }) } : {}),
              }}
              title={message.important ? 'Mensaje importante — pide confirmación de lectura' : undefined}
            >
              {phone ? (
                // On phones the time sits inside the bubble, at the end of the
                // last line (iOS/WhatsApp style): text and time share a row
                // when they fit, and the time drops below, right-aligned,
                // when the text is long.
                <span className="flex flex-wrap items-end justify-end gap-x-3">
                  <span className="min-w-0 flex-1 basis-auto">
                    <RichText text={message.text} mentions={message.mentions} currentUid={currentUid} />
                  </span>
                  <span className="inline-flex flex-shrink-0 items-center gap-1 whitespace-nowrap pb-px text-[10.5px] opacity-60">
                    {formatTime(message.createdAt)}
                    {message.editedAt ? ' · editado' : ''}
                    {pinned && <span title="Mensaje fijado">📌</span>}
                    {mine && <Ticks receipt={receipt} userName={userName} />}
                  </span>
                </span>
              ) : (
                <RichText text={message.text} mentions={message.mentions} currentUid={currentUid} />
              )}
            </div>
          )}
          {driveUrl && <DriveCard url={driveUrl} />}
          {!driveUrl && firstPreviewableUrl(message.text) && <LinkPreviewCard url={firstPreviewableUrl(message.text)} />}
          {message.task && (
            <button
              type="button"
              onClick={() => onOpenTask?.(message.task.id)}
              className="flex items-center gap-1.5 rounded-full border border-[#4CAF50]/30 bg-[#4CAF50]/[0.08] px-2.5 py-1 text-[11px] text-[#8FD19A] hover:border-[#4CAF50]/60"
              title="Abrir en Workspace"
            >
              ✓ Tarea: <span className="max-w-[200px] truncate">{message.task.title}</span>
            </button>
          )}
          {message.event && (
            <button
              type="button"
              onClick={() => onOpenEvent?.(message.event)}
              className="flex items-center gap-1.5 rounded-full border border-[#F4EEE2]/25 bg-[#F4EEE2]/[0.07] px-2.5 py-1 text-[11px] text-[#E9E1D0] hover:border-[#F4EEE2]/50"
              title="Abrir en Calendario"
            >
              📅 Evento: <span className="max-w-[200px] truncate">{message.event.title}</span>{message.event.when ? <span className="text-[#A8A290]"> · {message.event.when}</span> : null}
            </button>
          )}
          {message.important && <ImportantFooter message={message} mine={mine} currentUid={currentUid} audienceUids={audienceUids} userName={userName} onAck={onAck} />}
        </div>
      </div>
      {heart && <span className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 text-[56px]" style={{ animation: 'ador-heart-pop 0.7s ease-out forwards' }}>❤️</span>}
      <Reactions reactions={message.reactions} currentUid={currentUid} userName={userName} onReact={onReact} mine={mine} phone={phone} />
      {onOpenThread && <ThreadSummary message={message} userPhoto={userPhoto} userName={userName} onOpen={onOpenThread} />}
      {(groupEnd || message.editedAt || pinned) && !(phone && showBubble && !emojiOnly) && (
        <p className="flex items-center gap-1.5 px-1 text-[11px] text-[#8A8A8A]">
          {groupEnd && formatTime(message.createdAt)}
          {message.editedAt ? `${groupEnd ? ' ' : ''}(editado)` : ''}
          {pinned && <span className="text-[#E8C15A]" title="Mensaje fijado">📌</span>}
          {mine && <Ticks receipt={receipt} userName={userName} />}
        </p>
      )}
      </div>
      {grid && createPortal(
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 md:items-center" onClick={() => { setGrid(false); setPicking(false) }}>
          <div className="w-full max-w-[360px] rounded-t-[26px] bg-[#1C1C1E] p-4 md:rounded-[22px]" onClick={(e) => e.stopPropagation()}>
            <p className="mb-2 px-1 text-[13px] font-medium text-[#8E8E93]">Reaccionar con…</p>
            <div className="grid grid-cols-8 gap-1">
              {EMOJIS.map((e) => (
                <button key={e} type="button" onClick={() => { onReact(e, (message.reactions?.[e] || []).includes(currentUid)); setGrid(false); setPicking(false) }} className="flex h-9 w-9 items-center justify-center rounded-lg text-[20px] hover:bg-white/[0.08]">{e}</button>
              ))}
            </div>
          </div>
        </div>,
        document.body
      )}
      {ctx && (
        <MessageContextMenu
          x={ctx.x}
          y={ctx.y}
          reactions={QUICK_REACTIONS}
          onReact={(e) => onReact(e, (message.reactions?.[e] || []).includes(currentUid))}
          options={messageOptions}
          reminderOptions={reminderOptions()}
          onRemind={(at) => onRemind(at)}
          onClose={() => setCtx(null)}
        />
      )}
      {sheet && (
        <MessageActionSheet
          preview={message.text ? message.text.slice(0, 200) : null}
          reactions={QUICK_REACTIONS}
          onReact={(e) => onReact(e, (message.reactions?.[e] || []).includes(currentUid))}
          reminderOptions={reminderOptions()}
          onRemind={(at) => onRemind(at)}
          onClose={() => setSheet(false)}
          options={messageOptions}
        />
      )}
    </div>
  )
}

// Tarjeta con título, descripción e imagen del primer enlace de un mensaje.
function LinkPreviewCard({ url }) {
  const [p, setP] = useState(null)
  useEffect(() => {
    let alive = true
    fetchLinkPreview(url).then((d) => alive && setP(d))
    return () => { alive = false }
  }, [url])
  if (!p || (!p.title && !p.image)) return null
  return (
    <a href={p.url} target="_blank" rel="noreferrer" className="mt-1.5 flex w-full max-w-[340px] overflow-hidden rounded-[18px] bg-white/[0.06] text-left">
      {p.image && <img decoding="async" src={p.image} alt="" loading="lazy" className="h-[84px] w-[84px] flex-shrink-0 object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} />}
      <span className="min-w-0 px-3 py-2.5">
        <span className="block text-[11.5px] text-[#8E8E93]">{p.site || p.host}</span>
        {p.title && <span className="line-clamp-2 text-[13.5px] font-medium leading-snug text-[#F0F0F0]">{p.title}</span>}
        {p.description && <span className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-[#9A9A9A]">{p.description}</span>}
      </span>
    </a>
  )
}

function ThreadIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 5.5h16v10H11l-4 3.5v-3.5H4v-10Z" />
      <path d="M8 9.5h8M8 12.5h5" />
    </svg>
  )
}

