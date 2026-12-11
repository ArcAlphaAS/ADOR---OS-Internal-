// Estados de disponibilidad: reglas puras (sin Firebase) que comparten la pantalla y la lógica de avisos.
//   available → todo normal
//   focus     → Concentrado: no suenan ni salen avisos de canales y grupos; llegan llamadas, menciones y mensajes directos
//   dnd       → No molestar: nada suena ni se muestra (las llamadas quedan como perdidas)
//   ooo       → Fuera de oficina: igual que No molestar, y los demás ven cuándo vuelves
// Más un horario opcional de No molestar (ej. 20:00 a 08:00, todos los días / entre semana / fines de semana).

export const FAR_MS = 200 * 24 * 3600 * 1000 // «sin límite»: se guarda como un año y se muestra sin hora

export const isOpenEnded = (untilMs, now = Date.now()) => untilMs - now > FAR_MS

const toMin = (hhmm) => {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

// ¿Está activo el horario ahora? Devuelve { active, endsAtMs } (endsAtMs = cuándo termina la franja de hoy/anoche).
// `tz` = minutos de diferencia con UTC de quien lo configuró (Date.getTimezoneOffset(), p. ej. 300 para Lima).
export function scheduleState(schedule, nowMs = Date.now()) {
  if (!schedule?.on || !schedule.from || !schedule.to) return { active: false }
  const tz = typeof schedule.tz === 'number' ? schedule.tz : 300
  const local = new Date(nowMs - tz * 60000) // «hora de pared» de esa persona, leída con getUTC*
  const mins = local.getUTCHours() * 60 + local.getUTCMinutes()
  const from = toMin(schedule.from)
  const to = toMin(schedule.to)
  const dayOk = (d) => (schedule.days === 'weekdays' ? d >= 1 && d <= 5 : schedule.days === 'weekends' ? d === 0 || d === 6 : true)
  const wrap = from > to // 20:00 → 08:00 cruza medianoche
  let inWindow = false
  let startDay = local.getUTCDay()
  if (!wrap) {
    inWindow = mins >= from && mins < to && dayOk(startDay)
  } else if (mins >= from) {
    inWindow = dayOk(startDay)
  } else if (mins < to) {
    startDay = (startDay + 6) % 7 // la franja empezó anoche
    inWindow = dayOk(startDay)
  }
  if (!inWindow) return { active: false }
  const minsToEnd = mins < to || !wrap ? to - mins : 24 * 60 - mins + to
  return { active: true, endsAtMs: nowMs + minsToEnd * 60000 }
}

export const STATUS_KINDS = {
  available: { label: 'Disponible', color: '#4CAF50', blurb: 'Recibes avisos y llamadas con normalidad.' },
  focus: { label: 'Concentrado', color: '#7FA8D9', blurb: 'Silencia canales y grupos. Siguen llegando llamadas, menciones y mensajes directos.' },
  dnd: { label: 'No molestar', color: '#EF5350', blurb: 'No suena ni se muestra nada. Quien te llame verá una llamada perdida.' },
  ooo: { label: 'Fuera de oficina', color: '#D4A373', blurb: 'Como No molestar, y tu equipo ve cuándo vuelves.' },
}

export const DURATIONS = {
  focus: [['30 min', 30], ['1 h', 60], ['2 h', 120], ['Hasta mañana', 'tomorrow'], ['Sin límite', 'open']],
  dnd: [['30 min', 30], ['1 h', 60], ['2 h', 120], ['Hasta mañana', 'tomorrow'], ['Sin límite', 'open']],
  ooo: [['Hoy', 'today'], ['Mañana', 'tomorrow'], ['1 semana', 'week'], ['Sin fecha', 'open']],
}

// Convierte la opción elegida en una fecha de fin.
export function untilFor(option, now = new Date()) {
  if (typeof option === 'number') return new Date(now.getTime() + option * 60000)
  const d = new Date(now)
  if (option === 'today') { d.setHours(23, 59, 0, 0); return d }
  if (option === 'tomorrow') { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d }
  if (option === 'week') { d.setDate(d.getDate() + 7); d.setHours(9, 0, 0, 0); return d }
  return new Date(now.getTime() + 365 * 24 * 3600 * 1000)
}

export const DAYS_LABEL = { all: 'Todos los días', weekdays: 'Lunes a viernes', weekends: 'Fines de semana' }
