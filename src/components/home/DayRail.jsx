import { motion } from 'framer-motion'

// La línea del día: de mañana a noche en una sola franja. Las reuniones son bloques sobre el
// tiempo, una línea marca «ahora», y los huecos libres largos se nombran — así se ve de un vistazo
// dónde puedes enfocarte. Plana y en grises de modo oscuro, como el resto de Inicio.
// Mide el día real: si hay una reunión a las 7:00 o a las 21:00, la franja se amplía.
const SLOW = [0.22, 1, 0.36, 1]
const GOLD = '#C9A24B'
const hh = (d) => d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false })
const hoursText = (min) => {
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`
}

export default function DayRail({ events = [], now, onOpen, className = '' }) {
  const day = new Date(now)
  const key = day.toDateString()
  const timed = events
    .filter((e) => !e.allDay && e.start && new Date(e.start).toDateString() === key)
    .map((e) => ({ ...e, s: new Date(e.start), f: new Date(e.end || e.start) }))
    .sort((a, b) => a.s - b.s)
  const toMin = (d) => d.getHours() * 60 + d.getMinutes()
  const first = timed.length ? Math.min(...timed.map((e) => toMin(e.s))) : 480
  const last = timed.length ? Math.max(...timed.map((e) => toMin(e.f))) : 1140
  const from = Math.max(0, Math.floor(Math.min(480, first) / 60)) * 60
  const to = Math.min(1440, Math.ceil(Math.max(1140, last) / 60)) * 60
  const span = to - from
  const pct = (min) => ((min - from) / span) * 100
  const nowMin = toMin(day)
  const showNow = nowMin >= from && nowMin <= to

  // Dos carriles para reuniones que se cruzan.
  const laneEnds = []
  const placed = timed.map((e) => {
    let lane = laneEnds.findIndex((end) => end <= e.s.getTime())
    if (lane === -1) lane = Math.min(laneEnds.length, 1)
    laneEnds[lane] = Math.max(laneEnds[lane] || 0, e.f.getTime())
    return { ...e, lane }
  })
  const lanes = placed.some((e) => e.lane === 1) ? 2 : 1

  // Huecos libres de más de una hora de aquí en adelante.
  const gaps = []
  let cursor = Math.max(nowMin, from)
  for (const e of timed) {
    const a = toMin(e.s)
    const b = toMin(e.f)
    if (b <= cursor) continue
    if (a - cursor >= 60) gaps.push([cursor, a])
    cursor = Math.max(cursor, b)
  }
  if (to - cursor >= 60 && (timed.length || nowMin < to)) gaps.push([cursor, Math.min(to, 1140 > cursor ? Math.max(1140, cursor) : to)])
  const bigGaps = gaps.filter(([a, b]) => b - a >= 60)
  const freeMin = bigGaps.reduce((n, [a, b]) => n + (b - a), 0)
  const busyLeft = timed.filter((e) => e.f.getTime() > now).length

  const ticks = []
  for (let h = from / 60; h <= to / 60; h += 2) ticks.push(h)

  return (
    <div className={className}>
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <p className="text-[13px] font-medium text-[#A8A8A8]">Tu día, hora por hora</p>
        <p className="text-[12px] text-[#767676]">
          {timed.length === 0 ? 'Sin reuniones — el día es tuyo' : `${busyLeft ? `${busyLeft} ${busyLeft === 1 ? 'reunión' : 'reuniones'} por delante` : 'Sin más reuniones hoy'}${freeMin >= 60 ? ` · ${hoursText(freeMin)} libres` : ''}`}
        </p>
      </div>
      <div className="relative" style={{ height: lanes === 2 ? 76 : 48 }}>
        <div className="absolute inset-0 rounded-2xl bg-white/[0.035]" />
        {bigGaps.map(([a, b]) => (
          <motion.div key={a} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.45, ease: SLOW }} className="absolute inset-y-2 flex items-center justify-center overflow-hidden rounded-xl border border-dashed border-white/[0.09]" style={{ left: `${pct(a)}%`, width: `${pct(b) - pct(a)}%` }}>
            {pct(b) - pct(a) > 11 && <span className="truncate px-2 text-[11px] text-[#6E6E73]">Libre · {hoursText(b - a)}</span>}
          </motion.div>
        ))}
        {placed.map((e, i) => {
          const a = toMin(e.s)
          const b = Math.max(toMin(e.f), a + 20)
          const live = e.s.getTime() <= now && e.f.getTime() > now
          const past = e.f.getTime() <= now
          const h = lanes === 2 ? 30 : 36
          return (
            <motion.button
              key={e.id || i}
              type="button"
              onClick={onOpen}
              title={`${e.title} · ${hh(e.s)}–${hh(e.f)}`}
              initial={{ opacity: 0, scaleX: 0.6 }}
              animate={{ opacity: past ? 0.45 : 1, scaleX: 1 }}
              transition={{ duration: 0.9, delay: 0.5 + i * 0.07, ease: SLOW }}
              className="absolute flex items-center gap-1.5 overflow-hidden rounded-xl px-2.5 text-left"
              style={{
                left: `calc(${pct(a)}% + 1px)`,
                width: `calc(${pct(b) - pct(a)}% - 2px)`,
                top: 6 + e.lane * (h + 4),
                height: h,
                transformOrigin: 'left center',
                background: live ? 'rgba(201,162,75,0.2)' : 'rgba(255,255,255,0.11)',
                boxShadow: live ? 'inset 0 0 0 1px rgba(201,162,75,0.55)' : 'none',
              }}
            >
              {pct(b) - pct(a) >= 7 && <span className="truncate text-[11.5px] font-medium" style={{ color: live ? '#EAD29A' : '#E4E4E4' }}>{e.title}</span>}
            </motion.button>
          )
        })}
        {showNow && (
          <motion.div aria-hidden initial={{ opacity: 0, scaleY: 0 }} animate={{ opacity: 1, scaleY: 1 }} transition={{ duration: 0.8, delay: 0.9, ease: SLOW }} className="pointer-events-none absolute inset-y-0" style={{ left: `${pct(nowMin)}%` }}>
            <span className="absolute -top-[3px] left-0 h-[7px] w-[7px] -translate-x-1/2 rounded-full bg-[#F4EEE2]" />
            <span className="absolute inset-y-0 left-0 w-px -translate-x-1/2 bg-[#F4EEE2]/70" />
          </motion.div>
        )}
      </div>
      <div className="relative mt-1.5 h-4">
        {ticks.map((h) => (
          <span key={h} className="absolute -translate-x-1/2 text-[10.5px] tabular-nums text-[#6E6E73]" style={{ left: `${pct(h * 60)}%` }}>
            {String(h).padStart(2, '0')}
          </span>
        ))}
      </div>
    </div>
  )
}
