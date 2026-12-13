import { motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { getActiveSeasons, seasonBadge } from '../../lib/seasons'
import useSeasonsOff from '../../hooks/useSeasons'
import SeasonIcon from '../common/SeasonIcon'

function getGreeting(hour, name) {
  if (hour >= 6 && hour < 12) return `Buenos días, ${name}.`
  if (hour >= 12 && hour < 19) return `Buenas tardes, ${name}.`
  return `Buenas noches, ${name}.`
}

// Semana ISO del año (lunes a domingo), para dar contexto de en qué punto del año estamos.
function weekOfYear(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  return Math.ceil(((d - new Date(Date.UTC(d.getUTCFullYear(), 0, 1))) / 86400000 + 1) / 7)
}

function formatDate(date) {
  const text = date.toLocaleDateString('es', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

// A few phrases per time-of-day so the greeting doesn't read identically
// every single day. Picked via a day-of-year seed — stable within a day,
// rotates day to day, no randomness that would feel erratic on refresh.
const SUBTEXT_VARIANTS = {
  morning: ['Hoy es un buen día para construir.', 'Un nuevo día, foco claro.', 'Empecemos con intención.'],
  afternoon: ['Sigamos avanzando.', 'A mitad de camino, sin perder el rumbo.', 'La tarde para ejecutar.'],
  evening: ['Cerrando el día con ADOR.', 'Buen momento para revisar lo avanzado.', 'El día casi termina — bien hecho.'],
}

// Monday and Friday have a rhythm of their own (the summary card follows it).
const WEEKDAY_VARIANTS = {
  1: {
    morning: ['Arranca la semana. Que sea con intención.', 'Lunes: la semana empieza ahora.'],
    afternoon: ['Semana en marcha — sigamos.', 'Lunes: primer tramo en camino.'],
  },
  5: {
    morning: ['Viernes: a cerrar la semana bien.', 'Último día de la semana — con foco.'],
    afternoon: ['Viernes: toca ir cerrando.', 'La semana ya se cierra — buen tramo final.'],
  },
}

function getBucket(hour) {
  if (hour >= 6 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 19) return 'afternoon'
  return 'evening'
}

function dayOfYear(date) {
  const start = new Date(date.getFullYear(), 0, 0)
  return Math.floor((date - start) / 86400000)
}

// Seasonal phrases only on the day itself (`always`): a month-long season
// like October would otherwise repeat "spooky season" every single day.
function getSubtext(date, seasonsOff) {
  const bucket = getBucket(date.getHours())
  const dayItself = seasonsOff ? null : getActiveSeasons(date).find((s) => s.always)
  const variants =
    dayItself?.phrases?.[bucket] || WEEKDAY_VARIANTS[date.getDay()]?.[bucket] || SUBTEXT_VARIANTS[bucket]
  return variants[dayOfYear(date) % variants.length]
}

// Un reconocimiento solo cuando es verdad: cerraste cosas hoy, o cerraste todo.
function praise(done, total) {
  if (!done) return null
  if (total > 0 && done >= total) return done === 1 ? 'Cerraste lo que tenías para hoy. Buen trabajo.' : `Cerraste las ${done} tareas de hoy. Buen trabajo.`
  return done === 1 ? 'Ya cerraste una tarea hoy. Así se empieza.' : `Ya llevas ${done} tareas cerradas hoy.`
}

export default function GreetingBlock({ name, doneToday = 0, totalToday = 0 }) {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(interval)
  }, [])

  const seasonsOff = useSeasonsOff()
  const badge = seasonsOff ? null : seasonBadge(now)

  return (
    <div className="lg:flex lg:items-end lg:justify-between lg:gap-10">
      <div className="min-w-0">
      {(() => {
        // "Buenas noches," pequeño y suave arriba; el nombre grande y brillante abajo.
        const full = getGreeting(now.getHours(), name)
        const cut = full.indexOf(',')
        const lead = cut > -1 ? full.slice(0, cut + 1) : ''
        const rest = cut > -1 ? full.slice(cut + 1).trim() : full
        return (
          <h1 className="tracking-[-0.03em] lg:leading-none">
            {lead && (
              <motion.span initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }} className="block text-[42px] font-medium leading-tight tracking-[-0.015em] text-[#9A9AA0] md:text-[42px] lg:mr-4 lg:inline lg:text-[50px] lg:leading-none">
                {lead}
              </motion.span>
            )}
            <motion.span
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.9, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
              className="block text-[length:var(--fs)] font-bold leading-[1.04] lg:inline lg:text-[56px]"
              style={{ paddingBottom: '0.24em', marginBottom: '-0.12em', '--fs': `min(88px, ${(88 / Math.max(5, rest.length * 0.6)).toFixed(1)}vw)`, backgroundImage: 'linear-gradient(180deg, #FFFFFF 10%, rgba(255,255,255,0.78) 100%)', backgroundClip: 'text', WebkitBackgroundClip: 'text', color: 'transparent' }}
            >
              {rest}
            </motion.span>
          </h1>
        )
      })()}
      </div>
      <div className="mt-3 lg:mt-0 lg:flex-shrink-0 lg:pb-2 lg:text-right">
        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="text-[11.5px] font-medium uppercase tracking-[0.18em] text-[#8A8A8A]"
        >
          {now.toLocaleDateString('es', { weekday: 'long' })} · Semana {weekOfYear(now)} · T{Math.floor(now.getMonth() / 3) + 1}
        </motion.p>
        <motion.p
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="mt-1.5 text-[26px] font-light leading-none tracking-[-0.025em] text-[#F5F5F5] lg:text-[32px]"
        >
          {now.getDate()} <span className="text-[#9A9AA0]">de {now.toLocaleDateString('es', { month: 'long' })}</span>
        </motion.p>
        {badge && (
          <span
            title={badge.label}
            className="relative mt-3 inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.04] py-1 pl-2.5 pr-3 text-[11.5px] font-medium tracking-[0.01em] text-[#C4C4C4]"
          >
            <span className="flex items-center gap-1">
              {badge.items.map((item, i) => (
                <SeasonIcon key={item.icon + i} name={item.icon} color={item.color} />
              ))}
            </span>
            {badge.label}
            {badge.lights && (
              <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
                <rect x="0.5" y="0.5" width="calc(100% - 1px)" height="calc(100% - 1px)" rx="999" fill="none" stroke="#F5D77A" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="0.01 22" className="ador-pill-light" />
                <rect x="0.5" y="0.5" width="calc(100% - 1px)" height="calc(100% - 1px)" rx="999" fill="none" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" strokeDasharray="0.01 22" strokeDashoffset="-11" className="ador-pill-light ador-pill-light--b" />
              </svg>
            )}
          </span>
        )}
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.9, delay: 0.55 }}
          className="mt-3 text-[13.5px] font-light leading-snug text-[#A6A6A6] lg:ml-auto lg:max-w-[300px] lg:text-[14px]"
        >
          {praise(doneToday, totalToday) || getSubtext(now, seasonsOff)}
        </motion.p>
      </div>
    </div>
  )
}
