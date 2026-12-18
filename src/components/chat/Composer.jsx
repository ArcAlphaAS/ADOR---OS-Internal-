import { PlanForm } from '../common/Plan'
import { playSound } from '../../lib/sounds'
import { useEffect, useRef, useState } from 'react'
import { mentionQueryAt, EMOJIS, FORMATS, scheduleOptions, formatReminderTime, MAX_POLL_OPTIONS } from '../../lib/chat'
import { getDraft, setDraft } from '../../lib/chatDrafts'
import { useDrivePicker } from '../../hooks/useDrivePicker'
import ItemPicker from './ItemPicker'
import { resizeImageToDataUrl } from '../../lib/image'
import { ArrowRightIcon, CloseIcon, PaperclipIcon, ImageIcon, SmileIcon, ClockIcon, ReplyIcon, PollIcon, AlertIcon, PlusIcon, PlayIcon, PauseIcon } from '../icons'
import { formatDuration } from './MessageBubble'
import PersonAvatar from './PersonAvatar'
import GifPicker, { gifsEnabled } from './GifPicker'
import { releaseAudio } from '../../lib/audioBoost'
import { readVoiceQuality } from '../../lib/voiceQuality'
import { haptic } from '../../lib/haptics'

// Firestore caps a document at 1MB; full-size images and voice notes live
// in their own chatBlobs doc, so each can use most of that on its own.
const MAX_BLOB_CHARS = 900_000
const MAX_VOICE_SECONDS = 60

function ToolButton({ title, onClick, active, disabled, children, className = '' }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-8 min-w-8 items-center justify-center rounded-full px-1.5 text-[#888888] transition-colors duration-150 hover:bg-white/[0.06] hover:text-[#F5F5F5] disabled:cursor-not-allowed disabled:opacity-35 ${className}`}
      style={active ? { background: 'rgba(255,255,255,0.08)', color: '#F5F5F5' } : undefined}
    >
      {children}
    </button>
  )
}

// The recording's real shape, ~36 bars (0–100), measured by decoding the
// audio — stored on the message so the player can draw a true waveform.
// Best effort: if the browser can't decode it the note just has no waveform.
async function computePeaks(blob, bars = 36) { // → { peaks, boost } | null
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return null
  const ctx = new AC()
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer())
    const data = buf.getChannelData(0)
    const size = Math.max(1, Math.floor(data.length / bars))
    const raw = []
    for (let i = 0; i < bars; i++) {
      let max = 0
      for (let j = i * size; j < Math.min(data.length, (i + 1) * size); j++) max = Math.max(max, Math.abs(data[j]))
      raw.push(max)
    }
    const top = Math.max(...raw) || 1
    // Cuánto subirla al reproducir para que suene a buen volumen (pico objetivo 0,8, hasta 8 veces).
    const boost = top < 0.8 ? Math.min(8, Math.round((0.8 / Math.max(top, 0.02)) * 10) / 10) : 1
    return { peaks: raw.map((v) => Math.round((v / top) * 100)), boost }
  } catch {
    return null
  } finally {
    ctx.close?.().catch(() => {})
  }
}

function useVoiceRecorder({ onDone, onError }) {
  const [recording, setRecording] = useState(false)
  const [preparing, setPreparing] = useState(false) // el micrófono se está abriendo: aún no se graba
  const [seconds, setSeconds] = useState(0)
  const [levels, setLevels] = useState([]) // volumen en vivo, una barra cada 0,6 s (para dibujar la onda mientras grabas)
  const [review, setReview] = useState(null) // nota ya grabada, esperando "enviar" o "descartar"
  const recRef = useRef(null)
  const cancelRef = useRef(false)
  const meterRef = useRef(null)
  const streamRef = useRef(null)
  const ctxRef = useRef(null)

  // Suelta el micrófono POR COMPLETO: pistas detenidas (se apaga el punto naranja del
  // sistema), medidor y contexto de audio cerrados. Se llama al parar, cancelar, enviar,
  // descartar, si algo falla, al salir de la conversación y al ocultar la página.
  const releaseMic = () => {
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop())
    } catch { /* ya detenido */ }
    streamRef.current = null
    if (meterRef.current?.timer) clearInterval(meterRef.current.timer)
    meterRef.current = null
    ctxRef.current?.close?.().catch(() => {})
    ctxRef.current = null
  }

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return onError('Este navegador no permite grabar audio.')
    if (preparing || recording) return
    setPreparing(true)
    const clickedAt = performance.now()
    const quality = readVoiceQuality()
    // El contexto de audio se crea y despierta MIENTRAS el navegador abre el micrófono, no después:
    // así lo que tarda en estar lista la grabación (lo que se pierde si hablas antes) es menor.
    let earlyCtx = null
    let earlyResume = null
    if (quality === 'alta') {
      try {
        const AC0 = window.AudioContext || window.webkitAudioContext
        earlyCtx = new AC0()
        earlyResume = earlyCtx.resume?.()
      } catch { earlyCtx = null }
    }
    let stream
    try {
      // Igual que la primera versión, que sonaba nítida: sin restricciones de audio.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: quality === 'alta' ? { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } : true,
      })
      streamRef.current = stream
    } catch {
      earlyCtx?.close?.().catch(() => {})
      setPreparing(false)
      return onError('Necesitamos permiso para usar el micrófono.')
    }
    const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t))
    // El medidor de la onda mira el volumen. En alta fidelidad el micrófono llega sin nivel
    // automático (bajo), así que la voz pasa por compresor, ganancia y limitador antes de grabarse.
    let ctx = null
    let an = null
    let recStream = stream
    try {
      const AC = window.AudioContext || window.webkitAudioContext
      ctx = earlyCtx || new AC()
      an = ctx.createAnalyser()
      an.fftSize = 256
      const src = ctx.createMediaStreamSource(stream)
      if (quality === 'alta') {
        await earlyResume
        await ctx.resume?.()
        const comp = ctx.createDynamicsCompressor()
        comp.threshold.value = -32
        comp.knee.value = 24
        comp.ratio.value = 3.5
        comp.attack.value = 0.004
        comp.release.value = 0.22
        const gain = ctx.createGain()
        gain.gain.value = 2.4
        const limiter = ctx.createDynamicsCompressor()
        limiter.threshold.value = -6
        limiter.knee.value = 0
        limiter.ratio.value = 20
        limiter.attack.value = 0.002
        limiter.release.value = 0.08
        const dest = ctx.createMediaStreamDestination()
        src.connect(comp)
        comp.connect(gain)
        gain.connect(limiter)
        limiter.connect(dest)
        limiter.connect(an)
        recStream = dest.stream
      } else {
        src.connect(an)
      }
      ctxRef.current = ctx
    } catch {
      ctx?.close?.().catch(() => {})
      ctx = null
      an = null
      recStream = stream
    }
    let rec
    try {
      rec = new MediaRecorder(recStream, { mimeType, audioBitsPerSecond: quality === 'alta' ? 48000 : 24000 })
    } catch {
      releaseMic()
      setPreparing(false)
      return onError('No se pudo iniciar la grabación en este dispositivo.')
    }
    // Diagnóstico a la vista: con qué calidad capturó el micrófono (un teléfono en "modo
    // llamada" suele dar 8 o 16 kHz y suena como radio).
    let info = ''
    let readyMs = 0
    try {
      const st = stream.getAudioTracks()[0]?.getSettings?.() || {}
      info = [st.sampleRate ? `${Math.round(st.sampleRate / 1000)} kHz` : null, quality === 'alta' ? 'alta fidelidad' : 'voz', st.echoCancellation ? 'eco sí' : 'eco no'].filter(Boolean).join(' · ')
    } catch { /* sin datos */ }
    const chunks = []
    let startedAt = Date.now()
    cancelRef.current = false
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    rec.onstop = () => {
      releaseMic()
      setRecording(false)
      if (cancelRef.current) return
      const duration = (Date.now() - startedAt) / 1000
      if (duration < 1) return
      const blob = new Blob(chunks, { type: rec.mimeType })
      const reader = new FileReader()
      reader.onload = async () => {
        if (reader.result.length > MAX_BLOB_CHARS) return onError('La nota de voz es demasiado larga.')
        const analysis = await computePeaks(blob)
        setReview({ dataUrl: reader.result, duration, peaks: analysis?.peaks || null, boost: analysis?.boost || 1, info: readyMs ? `${info} · listo en ${(readyMs / 1000).toFixed(1)} s` : info }) // se escucha y se decide: enviar o descartar
      }
      reader.readAsDataURL(blob)
    }
    // La grabadora ya está abierta cuando aparece "grabando": nada de lo que digas
    // al tocar el botón se pierde. El medidor de onda se prepara después, sin retrasarla.
    rec.onerror = () => {
      releaseMic()
      setRecording(false)
      setPreparing(false)
      onError('Se interrumpió la grabación.')
    }
    rec.onstart = () => {
      readyMs = Math.round(performance.now() - clickedAt)
      startedAt = Date.now()
      setSeconds(0)
      setLevels([])
      setReview(null)
      setPreparing(false)
      setRecording(true)
      haptic('tap')
    }
    rec.start()
    recRef.current = rec
    // Medidor de volumen: alimenta la onda que se dibuja mientras grabas.
    if (ctx && an) {
      const buf = new Uint8Array(an.fftSize)
      const t0 = Date.now()
      const arr = []
      const timer = setInterval(() => {
        an.getByteTimeDomainData(buf)
        let sum = 0
        for (let i = 0; i < buf.length; i++) sum += ((buf[i] - 128) / 128) ** 2
        const rms = Math.min(1, Math.sqrt(sum / buf.length) * 3)
        const slot = Math.min(99, Math.floor((Date.now() - t0) / 600))
        arr[slot] = Math.max(arr[slot] || 0, rms)
        setLevels([...arr].map((v) => v || 0.04))
      }, 90)
      meterRef.current = { ctx, timer }
    } else {
      meterRef.current = null
    }

  }

  useEffect(() => {
    if (!recording) return
    const timer = setInterval(() => {
      setSeconds((s) => {
        if (s + 1 >= MAX_VOICE_SECONDS) recRef.current?.stop()
        return s + 1
      })
    }, 1000)
    return () => clearInterval(timer)
  }, [recording])

  useEffect(() => {
    const onHide = () => {
      if (recRef.current?.state === 'recording') {
        cancelRef.current = true
        recRef.current.stop()
      }
      releaseMic()
    }
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      onHide()
    }
  }, [])

  return {
    recording,
    preparing,
    seconds,
    levels,
    review,
    send: () => {
      if (review) onDone(review)
      setReview(null)
      releaseMic()
    },
    discard: () => {
      setReview(null)
      releaseMic()
    },
    start,
    stop: () => recRef.current?.stop(),
    cancel: () => {
      cancelRef.current = true
      if (recRef.current?.state === 'recording') recRef.current.stop()
      else releaseMic()
      setPreparing(false)
      setRecording(false)
    },
  }
}

// Escuchar la nota antes de enviarla: reproducir/pausar, su onda y duración, descartar y enviar.
export function VoiceReview({ review, onSend, onDiscard }) {
  const audioRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const boostRef = useRef(null)
  useEffect(() => () => { releaseAudio(audioRef.current) }, [])
  const resumeAt = useRef(0)
  const toggle = () => {
    if (!audioRef.current) {
      const a = new Audio(review.dataUrl)
      if (resumeAt.current > 0) { const at = resumeAt.current; a.addEventListener('loadedmetadata', () => { try { a.currentTime = at } catch { /* sin posición */ } }, { once: true }) }
      a.ontimeupdate = () => setProgress(a.currentTime / (review.duration || a.duration || 1))
      a.onended = () => { setPlaying(false); setProgress(0); resumeAt.current = 0; releaseAudio(a); audioRef.current = null }
      audioRef.current = a
    }
    if (playing) { resumeAt.current = audioRef.current.currentTime || 0; releaseAudio(audioRef.current); audioRef.current = null; setPlaying(false) } else { audioRef.current.play().catch(() => {}); setPlaying(true) }
  }
  const peaks = review.peaks?.length ? review.peaks : Array.from({ length: 36 }, () => 30)
  return (
    <div>
    <div className="flex items-center gap-2.5 pt-1">
      <button type="button" onClick={onDiscard} aria-label="Descartar" className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-[#2C2C2E] text-[#FF8A84]">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
      </button>
      <div className="flex min-w-0 flex-1 items-center gap-3 rounded-full bg-[#2C2C2E] py-2 pl-2 pr-2">
        <button type="button" onClick={toggle} aria-label={playing ? 'Pausar' : 'Escuchar'} className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-white/[0.12] text-white">
          {playing ? <PauseIcon size={15} /> : <PlayIcon size={14} />}
        </button>
        <div className="flex h-8 min-w-0 flex-1 items-center gap-[2px]">
          {peaks.map((p, i) => (
            <span key={i} className="flex-1 rounded-full" style={{ height: `${Math.max(12, p)}%`, minWidth: 1, background: i / peaks.length < progress ? '#FFFFFF' : 'rgba(255,255,255,0.35)' }} />
          ))}
        </div>
        <span className="flex-shrink-0 rounded-full bg-white/[0.1] px-2.5 py-1 text-[13px] tabular-nums text-[#E4E4E4]">{formatDuration(review.duration)}</span>
        <button type="button" onClick={onSend} aria-label="Enviar nota de voz" className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-[#F5F5F5] text-[#0A0A0A]">
          <ArrowRightIcon size={17} />
        </button>
      </div>
    </div>
    {review.info && <p className="mt-1.5 px-14 text-[11px] text-[#6F6F6F]">Grabado: {review.info}</p>}
    </div>
  )
}

// Icono de "audio": barritas de distinta altura, en vez de un micrófono.
function WaveIcon({ size = 19 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2" />
    </svg>
  )
}

// The composer, following the reference layout: text in the middle, tools
// on the right (Aa formato · emoji · adjuntar · imagen · voz) and send.
// Every panel it opens (format bar, emoji grid, attach options, @-mention
// suggestions) sits in normal flow directly above the input — nothing
// floats, so nothing needs a portal. The reference's separate "+" was left
// out: it duplicated the paperclip.
//
// `draftKey` keeps what you half-wrote per conversation (lib/chatDrafts.js).
// `replyTo` shows "Respondiendo a…" above the box. `onSchedule(draft, at)`
// enables "Enviar más tarde" (text only — images and voice go now).
// `canPoll` adds "Encuesta"; `canMarkImportant` adds "Importante" (asks
// everyone in the conversation to confirm they read it).
export default function Composer({ onSend, onError, onTyping, mentionCandidates = [], placeholder, compact, draftKey, replyTo, onCancelReply, onSchedule, canPoll, canMarkImportant, planAuthor }) {
  const [text, setText] = useState(() => getDraft(draftKey))
  const [panel, setPanel] = useState(null) // 'more' | 'format' | 'emoji' | 'schedule' | 'poll' | 'item' | null
  const [customAt, setCustomAt] = useState('')
  const [important, setImportant] = useState(false)
  // "Archivo de Google Drive": files stay in the company's Drive; the
  // message carries a link card (a pasted Drive link still works too).
  const drive = useDrivePicker('chat')
  const [pendingImage, setPendingImage] = useState(null)
  const [processing, setProcessing] = useState(false)
  const [mentions, setMentions] = useState([])
  const [mentionQuery, setMentionQuery] = useState(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef(null)
  const inputRef = useRef(null)
  const lastTypingRef = useRef(0)

  // "Escribiendo…" signal, throttled to one write every 3s while typing.
  const signalTyping = (value) => {
    if (!onTyping) return
    const now = Date.now()
    if (value.trim() && now - lastTypingRef.current > 3000) {
      lastTypingRef.current = now
      onTyping(true)
    }
  }
  const voice = useVoiceRecorder({ onDone: (v) => onSend({ voice: v }), onError })

  const suggestions = mentionQuery
    ? mentionCandidates.filter((c) => c.name.toLowerCase().includes(mentionQuery.query.toLowerCase())).slice(0, 5)
    : []

  // Auto-grow up to ~6 lines, then scroll inside. Also re-measured when the
  // box changes width (window resized, a side panel opened), otherwise it
  // could stay tall from an earlier, narrower layout.
  const fitHeight = () => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }
  useEffect(fitHeight, [text])
  useEffect(() => {
    setDraft(draftKey, text)
  }, [text, draftKey])
  // "Responder" on a message puts the cursor here, ready to type.
  useEffect(() => {
    if (replyTo) inputRef.current?.focus()
  }, [replyTo?.id])
  useEffect(() => {
    const el = inputRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let lastWidth = el.clientWidth
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === lastWidth) return
      lastWidth = el.clientWidth
      fitHeight()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const reset = () => {
    if (lastTypingRef.current) {
      lastTypingRef.current = 0
      onTyping?.(false)
    }
    setText('')
    setPendingImage(null)
    setPanel(null)
    setMentions([])
    setMentionQuery(null)
    setImportant(false)
  }

  const hasContent = Boolean(text.trim() || pendingImage)
  const submit = () => {
    if (!text.trim() && !pendingImage) return
    const finalMentions = mentions.filter((m) => text.includes(`@${m.name}`))
    haptic()
    playSound('send')
    onSend({ text: text.trim(), image: pendingImage || undefined, mentions: finalMentions, important: important || undefined })
    reset()
  }

  const schedule = (at) => {
    if (!text.trim()) return onError('Escribe el mensaje antes de programarlo.')
    if (pendingImage) return onError('Las imágenes se envían al momento — quita la imagen para programar el texto.')
    if (important) return onError('Los mensajes importantes se envían al momento — quita “Importante” para programarlo.')
    if (!(at instanceof Date) || Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 60_000) return onError('Elige una hora al menos un minuto en el futuro.')
    const finalMentions = mentions.filter((m) => text.includes(`@${m.name}`))
    onSchedule({ text: text.trim(), mentions: finalMentions }, at)
    reset()
    setCustomAt('')
  }

  const updateText = (value, cursor) => {
    setText(value)
    signalTyping(value)
    setMentionQuery(mentionCandidates.length ? mentionQueryAt(value, cursor) : null)
    setMentionIndex(0)
  }

  const insertMention = (candidate) => {
    const el = inputRef.current
    const cursor = el.selectionStart
    const before = text.slice(0, mentionQuery.start)
    const after = text.slice(cursor)
    const token = `@${candidate.name} `
    setText(before + token + after)
    setMentions((m) => (m.some((x) => x.uid === candidate.uid) ? m : [...m, { uid: candidate.uid, name: candidate.name }]))
    setMentionQuery(null)
    requestAnimationFrame(() => {
      el.focus()
      const pos = before.length + token.length
      el.setSelectionRange(pos, pos)
    })
  }

  const insertAtCursor = (str) => {
    const el = inputRef.current
    const start = el.selectionStart ?? text.length
    const end = el.selectionEnd ?? text.length
    setText(text.slice(0, start) + str + text.slice(end))
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + str.length, start + str.length)
    })
  }

  const applyFormat = (wrap) => {
    const el = inputRef.current
    const start = el.selectionStart
    const end = el.selectionEnd
    const selected = text.slice(start, end) || 'texto'
    setText(text.slice(0, start) + wrap + selected + wrap + text.slice(end))
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + wrap.length, start + wrap.length + selected.length)
    })
  }

  const pickImage = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) attachImage(file)
  }

  // Ctrl+V / ⌘V of a screenshot or copied image, and drag-and-drop, both
  // land here — same compression path as the image button.
  const onPaste = (e) => {
    const item = [...(e.clipboardData?.items || [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'))
    if (!item) return
    e.preventDefault()
    const file = item.getAsFile()
    attachImage(new File([file], file.name && file.name !== 'image.png' ? file.name : `Captura ${new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}.png`, { type: file.type }))
  }

  const onDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    const file = [...(e.dataTransfer?.files || [])].find((f) => f.type.startsWith('image/'))
    if (file) attachImage(file)
    else if (e.dataTransfer?.files?.length) onError('Solo imágenes por ahora — los documentos oficiales se comparten desde Google Drive.')
  }

  const attachImage = async (file) => {
    if (!file.type.startsWith('image/')) return onError('Solo imágenes aquí — los documentos oficiales se comparten desde Google Drive.')
    setProcessing(true)
    try {
      const [thumbUrl, fullDataUrl] = await Promise.all([resizeImageToDataUrl(file, 400, 0.7), resizeImageToDataUrl(file, 1280, 0.78)])
      if (fullDataUrl.length > MAX_BLOB_CHARS) return onError('La imagen es demasiado pesada incluso comprimida. Prueba con una más pequeña.')
      setPendingImage({ thumbUrl, fullDataUrl, name: file.name })
      setPanel(null)
      inputRef.current?.focus()
    } catch (err) {
      onError(err.message)
    } finally {
      setProcessing(false)
    }
  }

  const togglePanel = (id) => setPanel((p) => (p === id ? null : id))

  if (voice.preparing && !voice.recording) {
    return (
      <div className="flex items-center gap-2.5 pt-1">
        <div className="flex min-h-[44px] min-w-0 flex-1 items-center justify-center gap-2.5 rounded-full bg-[#2C2C2E] px-5 text-[13.5px] text-[#9A9A9A]">
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/50 border-t-transparent" />
          Abriendo el micrófono… habla cuando veas la onda roja
        </div>
      </div>
    )
  }

  if (voice.recording) {
    // Grabando: una cápsula con la onda en vivo (rojo), el tiempo y el botón de parar.
    const slots = 100
    return (
      <div className="flex items-center gap-2.5 pt-1">
        <button type="button" onClick={voice.cancel} aria-label="Cancelar grabación" className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-[#2C2C2E] text-[#9A9A9A]">
          <CloseIcon size={15} />
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-3 rounded-full bg-[#2C2C2E] py-2 pl-5 pr-2">
          <div className="flex h-8 min-w-0 flex-1 items-center gap-[2px] overflow-hidden">
            {Array.from({ length: slots }).map((_, i) => {
              const v = voice.levels[i]
              return <span key={i} className="w-[2px] flex-1 flex-shrink-0 rounded-full" style={{ height: v != null ? `${Math.max(14, Math.min(100, v * 100))}%` : 3, background: v != null ? '#FF6B63' : 'rgba(255,107,99,0.35)', minWidth: 1 }} />
            })}
          </div>
          <span className="flex-shrink-0 text-[15px] tabular-nums text-[#FF8A84]">{formatDuration(voice.seconds)}</span>
          <button type="button" onClick={voice.stop} aria-label="Parar" className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full" style={{ background: 'rgba(255,107,99,0.28)' }}>
            <span className="h-4 w-4 rounded-[4px]" style={{ background: '#FF6B63' }} />
          </button>
        </div>
      </div>
    )
  }

  if (voice.review) {
    // Ya grabada: se puede escuchar, descartar o enviar.
    return <VoiceReview review={voice.review} onSend={voice.send} onDiscard={voice.discard} />
  }

  return (
    <div
      className={`relative flex flex-col gap-2 ${compact ? '' : 'md:border-t md:border-white/[0.06]'} pt-0 md:pt-3`}
      onDragOver={(e) => {
        if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')) {
          e.preventDefault()
          setDragging(true)
        }
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setDragging(false)}
      onDrop={onDrop}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-2xl border-2 border-dashed border-[#F4EEE2]/60 bg-[#000000]/80 text-[13.5px] text-[#F4EEE2]">
          Suelta la imagen para adjuntarla
        </div>
      )}
      {suggestions.length > 0 && (
        <div className="flex flex-col gap-0.5 rounded-xl border border-white/[0.1] bg-[#141414] p-1.5">
          <p className="px-2 pb-1 text-[11px] uppercase tracking-[0.08em] text-[#8A8A8A]">Mencionar</p>
          {suggestions.map((c, i) => (
            <button
              key={c.uid}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                insertMention(c)
              }}
              className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[12.5px] text-[#DDDDDD]"
              style={i === mentionIndex ? { background: 'rgba(255,255,255,0.06)' } : undefined}
            >
              <PersonAvatar uid={c.uid} name={c.name} size={20} />
              {c.name}
            </button>
          ))}
        </div>
      )}

      {panel === 'gif' && <GifPicker onClose={() => setPanel(null)} onPick={(g) => { onSend({ gif: { url: g.url, title: g.title } }); setPanel(null) }} />}
      {panel === 'more' && (
        <div className={`grid gap-1 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1.5 ${compact ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {[
            { id: 'format', icon: <span className="text-[12.5px] font-semibold">Aa</span>, label: 'Formato', hint: 'Negrita, cursiva, tachado, código', onPick: () => setPanel('format') },
            {
              id: 'drive',
              icon: <PaperclipIcon size={14} />,
              label: drive.busy ? 'Abriendo Google Drive…' : 'Archivo de Google Drive',
              hint: 'PDF, Excel, contratos… o súbelo desde tu computadora',
              onPick: async () => {
                setPanel(null)
                const files = await drive.pick({ multiple: true, title: 'Compartir en la conversación' })
                for (const f of files) onSend({ driveFile: f })
              },
            },
            gifsEnabled && { id: 'gif', icon: <span className="text-[11px] font-bold">GIF</span>, label: 'GIF', hint: 'Busca uno y responde con humor', onPick: () => setPanel('gif') },
            { id: 'item', icon: <span className="text-[13px]">🔗</span>, label: 'Tarea, cliente u objetivo', hint: 'Compártelo como tarjeta que se abre con un clic', onPick: () => setPanel('item') },
            canPoll && { id: 'plan', icon: <span className="text-[13px]">🗓️</span>, label: 'Plan', hint: 'Decidan juntos dónde y cuándo', onPick: () => setPanel('plan') },
            canPoll && { id: 'poll', icon: <PollIcon size={14} />, label: 'Encuesta', hint: 'Pregunta rápida, todos votan con un clic', onPick: () => setPanel('poll') },
            canMarkImportant && {
              id: 'important',
              icon: <AlertIcon size={14} />,
              label: important ? 'Quitar “Importante”' : 'Marcar importante',
              hint: 'Pide a todos confirmar que lo leyeron',
              active: important,
              onPick: () => {
                setImportant((v) => !v)
                setPanel(null)
                inputRef.current?.focus()
              },
            },
            onSchedule && { id: 'schedule', icon: <ClockIcon size={14} />, label: 'Enviar más tarde', hint: 'Elige día y hora de envío', onPick: () => setPanel('schedule') },
          ]
            .filter(Boolean)
            .map((o) => (
              <button
                key={o.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={o.onPick}
                className="flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/[0.05]"
                style={o.active ? { background: 'rgba(244,238,226,0.08)' } : undefined}
              >
                <span className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-white/[0.06]" style={{ color: o.active ? '#F4EEE2' : '#CCCCCC' }}>
                  {o.icon}
                </span>
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-medium" style={{ color: o.active ? '#F4EEE2' : '#E5E5E5' }}>
                    {o.label}
                  </span>
                  <span className="block text-[11px] leading-snug text-[#858585]">{o.hint}</span>
                </span>
              </button>
            ))}
        </div>
      )}

      {panel === 'item' && (
        <ItemPicker
          onClose={() => setPanel(null)}
          onPick={(entity) => {
            setPanel(null)
            onSend({ entity })
          }}
        />
      )}

      {panel === 'format' && (
        <div className="flex items-center gap-1">
          {FORMATS.map((f) => (
            <button
              key={f.id}
              type="button"
              title={f.title}
              onMouseDown={(e) => {
                e.preventDefault()
                applyFormat(f.wrap)
              }}
              className="flex h-7 min-w-7 items-center justify-center rounded-md border border-white/[0.08] px-2 text-[12.5px] text-[#CCCCCC] hover:border-white/[0.2] hover:text-[#F5F5F5]"
              style={{ fontWeight: f.id === 'bold' ? 700 : 400, fontStyle: f.id === 'italic' ? 'italic' : 'normal', textDecoration: f.id === 'strike' ? 'line-through' : 'none', fontFamily: f.id === 'code' ? 'monospace' : undefined }}
            >
              {f.label}
            </button>
          ))}
          <span className="ml-2 text-[11px] text-[#8A8A8A]">Selecciona texto y aplica · Shift+Enter para nueva línea</span>
        </div>
      )}

      {panel === 'emoji' && (
        <div className="grid grid-cols-12 gap-0.5 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1.5">
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              onMouseDown={(ev) => {
                ev.preventDefault()
                insertAtCursor(e)
              }}
              className="flex h-8 items-center justify-center rounded-md text-[17px] hover:bg-white/[0.08]"
            >
              {e}
            </button>
          ))}
        </div>
      )}

      {panel === 'schedule' && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1.5">
          <span className="px-1.5 text-[11px] text-[#8A8A8A]">Enviar</span>
          {scheduleOptions().map((o) => (
            <button
              key={o.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                schedule(o.at)
              }}
              className="rounded-full border border-white/[0.1] px-2.5 py-1 text-[12.5px] text-[#CCCCCC] hover:border-white/[0.2] hover:text-[#F5F5F5]"
            >
              {o.label}
            </button>
          ))}
          <span className="flex items-center gap-1.5">
            <input
              type="datetime-local"
              value={customAt}
              onChange={(e) => setCustomAt(e.target.value)}
              className="rounded-full border border-white/[0.1] bg-transparent px-2.5 py-1 text-[12.5px] text-[#CCCCCC] outline-none [color-scheme:dark]"
            />
            {customAt && (
              <button type="button" onClick={() => schedule(new Date(customAt))} className="rounded-full px-2.5 py-1 text-[12.5px] font-medium text-[#1C1A16]" style={{ background: '#F4EEE2' }}>
                Programar {formatReminderTime(new Date(customAt))}
              </button>
            )}
          </span>
          <span className="basis-full px-1.5 text-[11px] text-[#8A8A8A]">Sale solo a esa hora desde el ADOR OS de quien esté conectado — tú o quien lo recibe.</span>
        </div>
      )}

      {panel === 'plan' && (
        <PlanForm uid={planAuthor?.uid} name={planAuthor?.name} onCancel={() => setPanel(null)} onPublish={(plan) => { onSend({ plan }); setPanel(null) }} />
      )}

      {panel === 'poll' && (
        <PollForm
          onCancel={() => setPanel(null)}
          onError={onError}
          onPublish={(poll) => {
            onSend({ poll })
            setPanel(null)
          }}
        />
      )}

      {important && (
        <div className="flex items-center gap-2 px-1 text-[12.5px] text-[#E8C15A]">
          <AlertIcon size={13} />
          Importante — se pedirá a todos que confirmen que lo leyeron.
          <button type="button" onClick={() => setImportant(false)} className="ml-auto text-[11px] text-[#858585] hover:text-[#F5F5F5]">
            Quitar
          </button>
        </div>
      )}

      {replyTo && (
        <div className="flex items-center gap-2.5 rounded-xl border-l-2 border-[#F4EEE2] bg-white/[0.03] py-1.5 pr-2 pl-3">
          <ReplyIcon size={13} className="flex-shrink-0 text-[#F4EEE2]" />
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-medium text-[#F4EEE2]">Respondiendo a {replyTo.authorName}</span>
            <span className="block truncate text-[12.5px] text-[#AAAAAA]">{replyTo.text}</span>
          </span>
          <button type="button" onClick={onCancelReply} title="Cancelar respuesta" className="flex-shrink-0 text-[#858585] hover:text-[#F5F5F5]">
            <CloseIcon size={11} />
          </button>
        </div>
      )}

      {pendingImage && (
        <div className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-2 pr-3">
          <img decoding="async" src={pendingImage.thumbUrl} alt="" className="h-12 w-12 rounded-lg object-cover" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] text-[#DDDDDD]">{pendingImage.name}</p>
            <p className="text-[11px] text-[#8A8A8A]">Archivo de conversación · se borra a los 90 días — lo importante, súbelo a Drive</p>
          </div>
          <button type="button" onClick={() => setPendingImage(null)} className="text-[#858585] hover:text-[#F5F5F5]">
            <CloseIcon size={12} />
          </button>
        </div>
      )}

      {drive.prompt}

      {/* Tools wrap onto their own line under the text when the column is
          narrow (a side panel open, or the thread composer), instead of
          squeezing the text box down to a few characters. */}
      {/* Teléfono (como WhatsApp): [+]  [ caja de texto ]  [cámara] [micrófono o enviar].
            Cada cosa va suelta, sin una barra que las envuelva; en computadora sigue la barra de siempre. */}
      <div className="flex flex-nowrap items-end gap-x-2 md:gap-x-2 md:gap-y-1 md:flex-wrap md:rounded-[24px] md:border md:border-white/[0.1] md:bg-white/[0.05] md:py-2.5 md:pr-2 md:pl-5">
        <textarea
          ref={inputRef}
          rows={1}
          value={text}
          onChange={(e) => updateText(e.target.value, e.target.selectionStart)}
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (suggestions.length) {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                return setMentionIndex((i) => (i + 1) % suggestions.length)
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                return setMentionIndex((i) => (i - 1 + suggestions.length) % suggestions.length)
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault()
                return insertMention(suggestions[mentionIndex])
              }
              if (e.key === 'Escape') return setMentionQuery(null)
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
            if (e.key === 'Escape') {
              if (replyTo && onCancelReply) return onCancelReply()
              reset()
            }
          }}
          placeholder={placeholder || (typeof window !== 'undefined' && window.innerWidth < 768 ? 'Mensaje' : 'Escribe un mensaje...')}
          className={`max-h-[140px] min-w-0 flex-1 resize-none self-center bg-transparent py-1.5 text-[16px] leading-relaxed text-[#F5F5F5] placeholder:text-[#858585] outline-none max-md:order-2 max-md:rounded-[22px] max-md:bg-[#1C1C1E] max-md:px-4 max-md:py-2 md:text-[15px] ${compact ? 'md:basis-full' : 'md:basis-[220px]'}`}
        />
        <div className="flex flex-shrink-0 items-center gap-0.5 max-md:contents md:ml-auto">
          {/* Only the everyday tools stay in view (emoji, imagen, voz);
              everything else lives behind "+" with its name and what it
              does — nine buttons in a row read as clutter. */}
          <span className="relative max-md:order-1 max-md:[&>button]:h-11 max-md:[&>button]:w-11 max-md:[&>button]:text-[#F5F5F5]">
            <ToolButton title="Más opciones" active={panel === 'more'} onClick={() => togglePanel('more')}>
              <PlusIcon size={22} />
            </ToolButton>
            {(important || panel === 'format' || panel === 'poll' || panel === 'schedule') && panel !== 'more' && (
              <span className="pointer-events-none absolute top-1 right-1 h-1.5 w-1.5 rounded-full" style={{ background: '#F4EEE2' }} />
            )}
          </span>
          <span className="hidden md:inline-flex">
            <ToolButton title="Emoji" active={panel === 'emoji'} onClick={() => togglePanel('emoji')}>
              <SmileIcon size={17} />
            </ToolButton>
          </span>
          <ToolButton className={`max-md:order-3 max-md:h-11 max-md:w-11 max-md:text-[#F5F5F5] ${hasContent ? 'max-md:hidden' : ''}`} title={processing ? 'Procesando imagen…' : 'Imagen'} disabled={processing} onClick={() => fileRef.current?.click()}>
            <ImageIcon size={16} />
          </ToolButton>
          <ToolButton className={`max-md:order-4 max-md:h-11 max-md:w-11 max-md:bg-[#2C2C2E] max-md:text-[#F5F5F5] ${hasContent ? 'max-md:hidden' : ''}`} title="Nota de voz (máx. 1 min)" onClick={voice.start}>
            <WaveIcon size={19} />
          </ToolButton>
          <button
            type="button"
            onClick={submit}
            disabled={!text.trim() && !pendingImage}
            className={`ador-pop-in ador-lg-white ml-1 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-[#F4EEE2] text-[#1A1814] transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 active:scale-95 disabled:opacity-40 max-md:order-4 max-md:ml-0 max-md:h-11 max-md:w-11 ${hasContent ? '' : 'max-md:hidden'}`}
            title="Enviar"
          >
            <ArrowRightIcon size={15} />
          </button>
        </div>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={pickImage} />
      </div>
    </div>
  )
}


// Inline poll builder, in normal flow above the text box like every other
// composer panel. Starts with Sí / No filled in — the most common quick
// vote between partners — editable, up to MAX_POLL_OPTIONS options.
let optionSeq = 0
const newOption = (label = '') => ({ id: `o${Date.now().toString(36)}${optionSeq++}`, label })

function PollForm({ onPublish, onCancel, onError }) {
  const [question, setQuestion] = useState('')
  const [options, setOptions] = useState(() => [newOption('Sí'), newOption('No')])
  const [multi, setMulti] = useState(false)
  const inputClass = 'w-full rounded-lg border border-white/[0.1] bg-[#141414] px-3 py-1.5 text-[13.5px] text-[#F5F5F5] placeholder:text-[#8A8A8A] outline-none focus:border-white/[0.22]'

  const publish = () => {
    const clean = options.map((o) => ({ ...o, label: o.label.trim() })).filter((o) => o.label)
    if (!question.trim()) return onError('Escribe la pregunta de la encuesta.')
    if (clean.length < 2) return onError('La encuesta necesita al menos dos opciones.')
    onPublish({ question: question.trim(), options: clean, multi })
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
      <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[#8A8A8A]">
        <PollIcon size={12} /> Nueva encuesta
      </p>
      <input autoFocus type="text" value={question} maxLength={200} onChange={(e) => setQuestion(e.target.value)} placeholder="¿Qué quieres preguntar?" className={inputClass} />
      {options.map((o, i) => (
        <div key={o.id} className="flex items-center gap-2">
          <input
            type="text"
            value={o.label}
            maxLength={80}
            onChange={(e) => setOptions((list) => list.map((x) => (x.id === o.id ? { ...x, label: e.target.value } : x)))}
            placeholder={`Opción ${i + 1}`}
            className={inputClass}
          />
          {options.length > 2 && (
            <button type="button" title="Quitar opción" onClick={() => setOptions((list) => list.filter((x) => x.id !== o.id))} className="flex-shrink-0 text-[#858585] hover:text-[#F5F5F5]">
              <CloseIcon size={11} />
            </button>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        {options.length < MAX_POLL_OPTIONS && (
          <button type="button" onClick={() => setOptions((list) => [...list, newOption()])} className="text-[12.5px] text-[#F4EEE2] hover:underline">
            + Opción
          </button>
        )}
        <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-[#AAAAAA]">
          <input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} className="accent-[#F4EEE2]" />
          Permitir varias respuestas
        </label>
        <span className="ml-auto flex items-center gap-2">
          <button type="button" onClick={onCancel} className="text-[12.5px] text-[#858585] hover:text-[#F5F5F5]">
            Cancelar
          </button>
          <button type="button" onClick={publish} className="rounded-full px-3.5 py-1.5 text-[12.5px] font-medium text-[#1C1A16]" style={{ background: '#F4EEE2' }}>
            Publicar encuesta
          </button>
        </span>
      </div>
    </div>
  )
}
