import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { CakeIcon } from '../icons'
import EmphasisText from '../common/EmphasisText'
import Avatar from './Avatar'
import useDeferredReveal from '../../hooks/useDeferredReveal'
import { subscribeDirectoryPeople, dmIdFor } from '../../lib/firestore'
import { setDraft } from '../../lib/chatDrafts'

// The little cake in the top bar: it only exists on a day someone at ADOR has
// a birthday, with a gold dot until you've opened it today. It opens a glass
// card (portaled and measured from the button, like the bell) with the
// person's photo, name, role and date, and one action that opens a direct
// message with a greeting already written — you can edit it or just send.
// On your own birthday it's a greeting to you, no action.
const SEEN_KEY = 'ador_birthday_seen'
const MOMENT_KEY = 'ador_birthday_moment'
const todayStamp = () => new Date().toDateString()

function wasSeen() {
  try {
    return localStorage.getItem(SEEN_KEY) === todayStamp()
  } catch {
    return false
  }
}

function longDate(birthday) {
  if (!birthday) return null
  const [, m, d] = birthday.split('-').map(Number)
  return new Date(2000, m - 1, d).toLocaleDateString('es', { day: 'numeric', month: 'long' })
}

function ageOf(birthday) {
  const y = Number(birthday?.slice(0, 4))
  const now = new Date().getFullYear()
  return y >= 1930 && y <= now - 14 ? now - y : null
}

// Saludo hecho desde cualquier sitio (la tarjeta o la campana): deja el mensaje escrito como borrador.
export function greetBirthday(user, person, onNavigate) {
  const first = person.displayName.split(' ')[0]
  setDraft(dmIdFor(user.uid, person.uid), `¡Feliz cumpleaños, ${first}! Te deseamos un gran día de parte de todo el equipo.`)
  onNavigate?.('chat', { type: 'chat', convType: 'dm', participantUids: [user.uid, person.uid] })
}

function Card({ person, directoryEntry, isSelf, onGreet }) {
  const first = person.displayName.split(' ')[0]
  const role = [directoryEntry?.role, directoryEntry?.area].filter(Boolean).join(' · ')
  const age = ageOf(person.birthday)
  const text = isSelf
    ? `Hoy es **tu cumpleaños**${age ? `: **${age} años**` : ''}. Todo el equipo ADOR te desea **un gran día**.`
    : `Hoy **${first}** cumple${age ? ` **${age} años**` : ' años'}. Mándale **un saludo** y hazle el día.`
  return (
    <div className="w-full flex-shrink-0 snap-center px-6 pb-6 pt-6">
      <div className="flex items-start justify-between">
        <div>
          <span className="flex h-9 w-9 items-center justify-center text-[#F5F5F5]"><CakeIcon size={26} /></span>
          <p className="mt-3 text-[18px] font-semibold leading-tight text-[#F5F5F5]">{isSelf ? '¡Tu cumpleaños!' : 'Cumpleaños'}</p>
          <p className="mt-0.5 text-[15px] text-[#6E6E73]">Hoy · {longDate(person.birthday)}</p>
        </div>
        <span className="rounded-full p-[2px] ring-2 ring-white">
          <Avatar photoURL={directoryEntry?.photoDataUrl || person.photoDataUrl} displayName={person.displayName} size={64} />
        </span>
      </div>
      <EmphasisText text={text} className="mt-6 text-[22px] font-medium leading-[1.25] tracking-[-0.015em]" />
      {role && <p className="mt-3 text-[13px] text-[#6E6E73]">{person.displayName} · {role}</p>}
      {!isSelf && (
        <button type="button" onClick={onGreet} className="mt-5 w-full rounded-full bg-[#F5F5F5] py-3 text-[14px] font-semibold text-[#0A0A0A] transition-opacity duration-200 hover:opacity-85">
          Salúdalo por su cumpleaños
        </button>
      )}
    </div>
  )
}

export default function BirthdayCenter({ birthdays, user, onNavigate }) {
  const [open, setOpen] = useState(false)
  const [rect, setRect] = useState(null)
  const [seen, setSeen] = useState(wasSeen)
  const [button, setButton] = useState(null)
  const [directory, setDirectory] = useState([])
  const ready = useDeferredReveal()
  const hasBirthdays = birthdays.length > 0

  useEffect(() => (hasBirthdays ? subscribeDirectoryPeople(setDirectory) : undefined), [hasBirthdays])

  // Measured from the button, and again on resize (same rule as every other
  // floating surface — see CLAUDE.md §1).
  useEffect(() => {
    if (!button) return undefined
    const measure = () => setRect(button.getBoundingClientRect())
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [button, hasBirthdays])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  // La primera vez del día que abres ADOR OS, la tarjeta se abre sola un momento (si no la tocas, se
  // guarda en la campana, donde queda todo el día) y el pastel sigue arriba hasta la noche.
  const hover = useRef(false)
  useEffect(() => {
    if (!hasBirthdays || !ready || !button) return undefined
    let done = false
    try { done = localStorage.getItem(MOMENT_KEY) === todayStamp() } catch { /* ignore */ }
    if (done) return undefined
    const t1 = setTimeout(() => {
      try { localStorage.setItem(MOMENT_KEY, todayStamp()) } catch { /* ignore */ }
      setRect(button.getBoundingClientRect())
      setOpen(true)
    }, 1400)
    const t2 = setTimeout(() => { if (!hover.current) setOpen(false) }, 1400 + 9000)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, [hasBirthdays, ready, button])

  // Páginas (varios cumpleañeros): un punto por persona, como el carrusel de Apple.
  const pager = useRef(null)
  const [page, setPage] = useState(0)
  const onScroll = () => { const el = pager.current; if (el) setPage(Math.round(el.scrollLeft / el.clientWidth)) }

  if (!hasBirthdays) return null

  const toggle = () => {
    if (button) setRect(button.getBoundingClientRect())
    setOpen((v) => !v)
    if (!seen) {
      setSeen(true)
      try {
        localStorage.setItem(SEEN_KEY, todayStamp())
      } catch {
        /* ignore */
      }
    }
  }

  const greet = (person) => {
    setOpen(false)
    greetBirthday(user, person, onNavigate)
  }

  const visible = open && ready
  const width = Math.min(340, window.innerWidth - 24)

  return (
    <div className="relative">
      <button
        ref={setButton}
        type="button"
        onClick={toggle}
        title="Cumpleaños de hoy"
        aria-label="Cumpleaños de hoy"
        className="relative flex h-8 w-8 items-center justify-center rounded-full text-[#E8C15A] transition-colors duration-150 hover:bg-white/[0.06]"
      >
        <CakeIcon size={18} />
        {!seen && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#E8C15A]" />}
      </button>

      {open && createPortal(<div className="fixed inset-0 z-[998]" onClick={() => setOpen(false)} />, document.body)}
      {rect &&
        createPortal(
          // Transform lives on this wrapper; the glass element below carries
          // the backdrop blur (Chromium drops the blur if both are on one
          // element — CLAUDE.md §11).
          <motion.div
            animate={{ opacity: visible ? 1 : 0.001, y: visible ? 0 : -8, scale: visible ? 1 : 0.98 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="z-[999]"
            style={{
              position: 'fixed',
              pointerEvents: visible ? 'auto' : 'none',
              top: rect.bottom + 12,
              right: Math.max(12, window.innerWidth - rect.right),
              width,
            }}
          >
            <div className="ador-glass ador-grain overflow-hidden rounded-[28px]" onMouseEnter={() => { hover.current = true }} onMouseLeave={() => { hover.current = false }}>
              <div ref={pager} onScroll={onScroll} className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style={{ overscrollBehaviorX: 'contain' }}>
                {birthdays.map((person) => (
                  <Card key={person.uid} person={person} directoryEntry={directory.find((d) => d.linkedUserId === person.uid)} isSelf={person.uid === user?.uid} onGreet={() => greet(person)} />
                ))}
              </div>
              {birthdays.length > 1 && (
                <div className="flex justify-center gap-1.5 pb-4" aria-hidden="true">
                  {birthdays.map((p, i) => (
                    <motion.span key={p.uid} animate={{ width: i === page ? 18 : 6, opacity: i === page ? 1 : 0.35 }} transition={{ type: 'spring', stiffness: 500, damping: 34 }} className="h-1.5 rounded-full bg-[#F5F5F5]" />
                  ))}
                </div>
              )}
            </div>
          </motion.div>,
          document.body
        )}
    </div>
  )
}
