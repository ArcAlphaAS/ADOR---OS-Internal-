import { useRef, useState } from 'react'
import { haptic } from '../../lib/haptics'
import { motion } from 'framer-motion'
import { toggleTaskComplete } from '../../lib/firestore'
import { withTimeout, isPendingFor } from '../../lib/workspace'
import { useToast } from '../../hooks/useToast'
import { ArrowLeftIcon, ArrowRightIcon } from '../icons'

// Calendario en el teléfono (de una referencia): el mes arriba, una tira de la
// semana con puntos en los días que tienen algo, y debajo el día elegido en una
// sola tarjeta que mezcla tus reuniones de Google con tus tareas con fecha.
// Lo que lo hace apoyar y no solo mostrar: lo pasado se tacha, lo próximo dice
// "en 1 h 15 min", las tareas se completan desde aquí, y avisa de un hueco libre
// con la tarea que cabría en él.
export const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const sameDay = (a, b) => key(a) === key(b)
export const hhmm = (v) => new Date(v).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false })
const WD = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

export function untilLabel(ms) {
  const min = Math.round(ms / 60000)
  if (min < 60) return `en ${Math.max(1, min)} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return `en ${h} h${m ? ` ${m} min` : ''}`
}

// Huecos entre reuniones de 9:00 a 19:00 (hoy, desde ahora), de ≥ 45 min.
export function freeGap(events, day, now) {
  const start = new Date(day); start.setHours(9, 0, 0, 0)
  const end = new Date(day); end.setHours(19, 0, 0, 0)
  let cursor = sameDay(day, now) ? new Date(Math.max(start.getTime(), now.getTime())) : start
  const busy = events.filter((e) => !e.allDay && e.end).map((e) => [new Date(e.start).getTime(), new Date(e.end).getTime()]).sort((a, b) => a[0] - b[0])
  for (const [s, e] of busy) {
    if (e <= cursor.getTime()) continue
    if (s - cursor.getTime() >= 45 * 60000) return { from: cursor, to: new Date(s) }
    cursor = new Date(Math.max(cursor.getTime(), e))
  }
  return end.getTime() - cursor.getTime() >= 45 * 60000 ? { from: cursor, to: end } : null
}

export const Tag = ({ children, tone }) => (
  <span className="rounded-md px-2 py-[3px] text-[11px] font-medium" style={{ background: tone === 'task' ? 'rgba(232,193,90,0.16)' : 'rgba(244,238,226,0.12)', color: tone === 'task' ? '#E8C15A' : '#E4DCCB' }}>{children}</span>
)

export default function PhoneCalendar({ uid, anchor, setAnchor, events, tasks, actorName, onOpenEvent, onLongPressEvent, onMonth }) {
  const showToast = useToast()
  // Mantener pulsado un evento abre su menú (editar, duplicar, eliminar…), como el clic derecho en escritorio.
  const pressTimer = useRef(null)
  const pressed = useRef(false)
  const press = (ev) => ({
    onTouchStart: (t) => {
      pressed.current = false
      const { clientX: x, clientY: y } = t.touches[0]
      clearTimeout(pressTimer.current)
      pressTimer.current = setTimeout(() => { pressed.current = true; haptic('tap'); onLongPressEvent?.(ev, x, y) }, 480)
    },
    onTouchMove: () => clearTimeout(pressTimer.current),
    onTouchEnd: () => clearTimeout(pressTimer.current),
    onContextMenu: (e) => e.preventDefault(),
    onClick: () => { if (pressed.current) { pressed.current = false; return } onOpenEvent(ev) },
  })
  const [now] = useState(() => new Date())
  const [mode, setMode] = useState('dia') // 'dia' | 'semana'
  const monday = new Date(anchor)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return d })

  const mine = tasks.filter((t) => t.dueDate?.toDate && !isPendingFor(t, uid))
  const eventsOn = (d) => events.filter((e) => e.start && sameDay(new Date(e.start), d))
  const dueOf = (t) => t.dueDate?.toDate?.() || null
  const tasksOn = (d) => mine.filter((t) => { const due = dueOf(t); return due && key(due) === key(d) })

  const dayEvents = eventsOn(anchor).sort((a, b) => (b.allDay ? 1 : 0) - (a.allDay ? 1 : 0) || new Date(a.start) - new Date(b.start))
  const dayTasks = tasksOn(anchor)
  const nowMs = Date.now()
  const isToday = sameDay(anchor, now)
  const gap = isToday || anchor > now ? freeGap(dayEvents, anchor, now) : null
  const suggestion = gap && dayTasks.find((t) => t.status !== 'completado')

  const shiftWeek = (n) => setAnchor((a) => { const d = new Date(a); d.setDate(d.getDate() + n * 7); return d })
  const complete = (t) => withTimeout(toggleTaskComplete(t, actorName)).catch((e) => showToast(`No se pudo actualizar: ${e.message}`))
  const month = anchor.toLocaleDateString('es', { month: 'long' })

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => shiftWeek(-1)} aria-label="Semana anterior" className="flex h-10 w-10 items-center justify-center rounded-full bg-[#1C1C1E] text-[#F5F5F5]"><ArrowLeftIcon size={15} /></button>
        <button type="button" onClick={onMonth} className="text-[20px] font-semibold capitalize text-[#F5F5F5]">
          {month} <span className="font-light text-[#8E8E93]">{anchor.getFullYear()}</span>
        </button>
        <button type="button" onClick={() => shiftWeek(1)} aria-label="Semana siguiente" className="flex h-10 w-10 items-center justify-center rounded-full bg-[#1C1C1E] text-[#F5F5F5]"><ArrowRightIcon size={15} /></button>
      </div>

      <div className="grid grid-cols-7 gap-1.5">
        {days.map((d, i) => {
          const sel = sameDay(d, anchor)
          const ev = eventsOn(d).length
          const tk = tasksOn(d).filter((t) => t.status !== 'completado').length
          return (
            <button key={i} type="button" onClick={() => setAnchor(d)} className="flex flex-col items-center gap-1 rounded-[16px] py-2.5" style={{ background: sel ? '#F5F5F5' : '#1C1C1E', color: sel ? '#0A0A0A' : '#F5F5F5' }}>
              <span className="flex h-[6px] gap-[3px]">
                {ev > 0 && <span className="h-[5px] w-[5px] rounded-full" style={{ background: sel ? '#0A0A0A' : '#F4EEE2' }} />}
                {tk > 0 && <span className="h-[5px] w-[5px] rounded-full" style={{ background: sel ? '#8A6D1C' : '#E8C15A' }} />}
              </span>
              <span className="text-[18px] font-semibold leading-none">{d.getDate()}</span>
              <span className="text-[11px]" style={{ color: sel ? '#555' : '#8E8E93' }}>{WD[i]}</span>
              {sameDay(d, now) && <span className="h-[3px] w-4 rounded-full" style={{ background: sel ? '#0A0A0A' : '#F4EEE2' }} />}
            </button>
          )
        })}
      </div>

      <div className="flex items-center justify-center gap-3">
        <p className="text-center text-[15px] font-medium text-[#8E8E93]">{isToday ? 'Hoy' : anchor.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        {!isToday && <button type="button" onClick={() => setAnchor(new Date())} className="rounded-full bg-[#1C1C1E] px-3 py-1 text-[12.5px] font-medium text-[#F4EEE2]">Ir a hoy</button>}
      </div>

      <div className="mx-auto flex rounded-full bg-[#1C1C1E] p-1">
        {[['dia', 'Día'], ['semana', 'Semana']].map(([id, l]) => (
          <button key={id} type="button" onClick={() => setMode(id)} className="relative rounded-full px-6 py-1.5 text-[13.5px] font-medium transition-colors" style={{ color: mode === id ? '#F5F5F5' : '#A8A8AD' }}>
            {mode === id && <motion.span layoutId="phone-cal-mode" className="absolute inset-0 rounded-full bg-white/[0.14]" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
            <span className="relative">{l}</span>
          </button>
        ))}
      </div>

      {mode === 'semana' ? (
        <WeekAgenda press={press} days={days} eventsOn={eventsOn} tasksOn={tasksOn} now={now} nowMs={nowMs} complete={complete} onOpenEvent={onOpenEvent} onPickDay={(d) => { setAnchor(d); setMode('dia') }} />
      ) : (
      <>
      {suggestion && (
        <div className="rounded-[22px] bg-[#1C1C1E] px-5 py-4">
          <p className="text-[13px] text-[#8E8E93]">Hueco libre · {hhmm(gap.from)} – {hhmm(gap.to)}</p>
          <p className="mt-1 text-[15px] text-[#F5F5F5]">Buen momento para <span className="font-medium">{suggestion.title}</span></p>
        </div>
      )}

      <motion.div
        key={key(anchor)}
        initial={{ opacity: 0, x: 18 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 34 }}
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.22}
        onDragEnd={(_, info) => {
          if (info.offset.x < -70 || info.velocity.x < -450) setAnchor((a) => { const d = new Date(a); d.setDate(d.getDate() + 1); return d })
          else if (info.offset.x > 70 || info.velocity.x > 450) setAnchor((a) => { const d = new Date(a); d.setDate(d.getDate() - 1); return d })
        }}
        className="overflow-hidden rounded-[26px] bg-[#1C1C1E]"
      >
        {dayEvents.length === 0 && dayTasks.length === 0 ? (
          <p className="px-5 py-10 text-center text-[14px] text-[#8E8E93]">Nada este día. Toca <span className="text-[#F5F5F5]">+</span> para crear un evento.</p>
        ) : (
          <ul className="divide-y divide-white/[0.07]">
            {dayEvents.map((e) => {
              const end = e.end ? new Date(e.end).getTime() : 0
              const past = !e.allDay && end && end <= nowMs
              const live = !e.allDay && new Date(e.start).getTime() <= nowMs && end > nowMs
              const startsIn = new Date(e.start).getTime() - nowMs
              return (
                <li key={e.id}>
                  <button type="button" {...press(e)} className="flex w-full items-start gap-3 px-5 py-4 text-left" style={{ opacity: past ? 0.5 : 1 }}>
                    <span className="min-w-0 flex-1">
                      <Tag>{e.isMeeting ? 'Reunión' : 'Evento'}</Tag>
                      <span className="mt-1.5 block truncate text-[16px] font-medium text-[#F5F5F5]" style={{ textDecoration: past ? 'line-through' : 'none' }}>{e.title}</span>
                      {e.location && <span className="block truncate text-[13px] text-[#8E8E93]">{e.location}</span>}
                    </span>
                    <span className="flex-shrink-0 text-right">
                      <span className="block text-[14px] tabular-nums text-[#F5F5F5]" style={{ textDecoration: past ? 'line-through' : 'none' }}>{e.allDay ? 'Todo el día' : `${hhmm(e.start)} – ${hhmm(e.end)}`}</span>
                      {live && <span className="block text-[12.5px] font-medium text-[#E8C15A]">Ahora</span>}
                      {!live && !past && !e.allDay && startsIn > 0 && startsIn < 6 * 3600000 && <span className="block text-[12.5px] font-medium text-[#F4EEE2]">{untilLabel(startsIn)}</span>}
                    </span>
                  </button>
                </li>
              )
            })}
            {dayTasks.map((t) => {
              const done = t.status === 'completado'
              return (
                <li key={t.id} className="flex items-center gap-3 px-5 py-4">
                  <button type="button" aria-label="Completar tarea" onClick={() => complete(t)} className="flex h-[24px] w-[24px] flex-shrink-0 items-center justify-center rounded-full border-[1.5px] text-[12px] font-bold text-[#0A0A0A]" style={{ borderColor: done ? '#F4EEE2' : 'rgba(255,255,255,0.32)', background: done ? '#F4EEE2' : 'transparent' }}>{done ? '✓' : ''}</button>
                  <span className="min-w-0 flex-1">
                    <Tag tone="task">Tarea</Tag>
                    <span className="mt-1.5 block truncate text-[16px] text-[#F5F5F5]" style={{ textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.5 : 1 }}>{t.title}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </motion.div>
      <p className="-mt-2 text-center text-[11.5px] text-[#6E6E73]">Desliza para cambiar de día</p>
      </>
      )}
    </div>
  )
}

// Toda la semana en una lista vertical, agrupada por día (como la vista de lista de iOS):
// cada día con su fecha, y los días sin nada se juntan en una línea para no estirar la pantalla.
function WeekAgenda({ press, days, eventsOn, tasksOn, now, nowMs, complete, onPickDay }) {
  const groups = days.map((d) => ({
    d,
    events: eventsOn(d).sort((a, b) => (b.allDay ? 1 : 0) - (a.allDay ? 1 : 0) || new Date(a.start) - new Date(b.start)),
    tasks: tasksOn(d),
  }))
  const filled = groups.filter((g) => g.events.length || g.tasks.length)
  const empty = groups.filter((g) => !g.events.length && !g.tasks.length)
  const label = (d) => d.toLocaleDateString('es', { weekday: 'long', day: 'numeric' }).replace(/^./, (c) => c.toUpperCase())
  return (
    <div className="flex flex-col gap-4">
      {filled.length === 0 && <p className="rounded-[26px] bg-[#1C1C1E] px-5 py-8 text-center text-[14px] text-[#8E8E93]">Semana libre. Toca + para crear un evento.</p>}
      {filled.map(({ d, events, tasks }) => {
        const today = sameDay(d, now)
        return (
          <section key={key(d)}>
            <button type="button" onClick={() => onPickDay(d)} className="mb-2 flex w-full items-baseline justify-between px-1 text-left">
              <span className="text-[15px] font-semibold" style={{ color: today ? '#F4EEE2' : '#F5F5F5' }}>{today ? 'Hoy · ' : ''}{label(d)}</span>
              <span className="text-[12.5px] text-[#8E8E93]">{events.length + tasks.length} {events.length + tasks.length === 1 ? 'cosa' : 'cosas'}</span>
            </button>
            <ul className="divide-y divide-white/[0.07] overflow-hidden rounded-[22px] bg-[#1C1C1E]">
              {events.map((e) => {
                const end = e.end ? new Date(e.end).getTime() : 0
                const past = !e.allDay && end && end <= nowMs
                return (
                  <li key={e.id}>
                    <button type="button" {...press(e)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left" style={{ opacity: past ? 0.5 : 1 }}>
                      <span className="w-[74px] flex-shrink-0 text-[13px] tabular-nums text-[#A8A8AD]">{e.allDay ? 'Todo el día' : hhmm(e.start)}</span>
                      <span className="min-w-0 flex-1 truncate text-[15px] text-[#F5F5F5]" style={{ textDecoration: past ? 'line-through' : 'none' }}>{e.title}</span>
                      {e.isMeeting && <Tag>Reunión</Tag>}
                    </button>
                  </li>
                )
              })}
              {tasks.map((t) => {
                const done = t.status === 'completado'
                return (
                  <li key={t.id} className="flex items-center gap-3 px-4 py-3.5">
                    <button type="button" aria-label="Completar tarea" onClick={() => complete(t)} className="flex h-[22px] w-[22px] flex-shrink-0 items-center justify-center rounded-full border-[1.5px] text-[11px] font-bold text-[#0A0A0A]" style={{ borderColor: done ? '#F4EEE2' : 'rgba(255,255,255,0.32)', background: done ? '#F4EEE2' : 'transparent' }}>{done ? '✓' : ''}</button>
                    <span className="min-w-0 flex-1 truncate text-[15px] text-[#F5F5F5]" style={{ textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.5 : 1 }}>{t.title}</span>
                    <Tag tone="task">Tarea</Tag>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
      {empty.length > 0 && filled.length > 0 && (
        <p className="px-1 text-center text-[12.5px] text-[#6E6E73]">Sin nada: {empty.map((g) => g.d.toLocaleDateString('es', { weekday: 'short', day: 'numeric' }).replace('.', '')).join(' · ')}</p>
      )}
    </div>
  )
}
