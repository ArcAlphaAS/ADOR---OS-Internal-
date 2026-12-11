import { useEffect, useSyncExternalStore } from 'react'
import { subscribeTeamRhythm } from '../lib/firestore'

// Horario núcleo y pausa de almuerzo del equipo (settings/team, lo edita un administrador en
// Administración → Datos). Solo orienta al agendar reuniones: nunca bloquea ni se mide a nadie.
export const DEFAULT_RHYTHM = { enabled: true, coreFrom: '10:00', coreTo: '16:00', lunchFrom: '13:00', lunchTo: '14:00' }
let state = DEFAULT_RHYTHM
const listeners = new Set()
const subscribe = (cb) => { listeners.add(cb); return () => listeners.delete(cb) }

export default function useTeamRhythm() {
  return useSyncExternalStore(subscribe, () => state)
}
export function useTeamRhythmRuntime() {
  useEffect(() => subscribeTeamRhythm((s) => { state = { ...DEFAULT_RHYTHM, ...s }; listeners.forEach((l) => l()) }), [])
}

const toMin = (hhmm) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0) }

// Avisos suaves para una reunión (fecha 'YYYY-MM-DD', horas 'HH:MM'); vacío si todo está bien.
export function meetingNotes(rhythm, date, startTime, endTime) {
  if (!rhythm?.enabled || !date || !startTime) return []
  const notes = []
  const [y, m, d] = date.split('-').map(Number)
  const dow = new Date(y, m - 1, d).getDay()
  if (dow === 0 || dow === 6) notes.push('Es fin de semana: si no es urgente, mejor propónla para el lunes.')
  const s = toMin(startTime), e = toMin(endTime || startTime)
  if (s < toMin(rhythm.coreFrom) || e > toMin(rhythm.coreTo)) notes.push(`Cae fuera del horario núcleo del equipo (${rhythm.coreFrom}–${rhythm.coreTo}), cuando todos coinciden.`)
  if (s < toMin(rhythm.lunchTo) && e > toMin(rhythm.lunchFrom)) notes.push(`Se cruza con la pausa de almuerzo (${rhythm.lunchFrom}–${rhythm.lunchTo}).`)
  return notes
}

const pad2 = (n) => String(n).padStart(2, '0')
// Avisos para un evento ya existente de Google Calendar (agendado desde ADOR OS o desde Google).
export function eventRhythmNotes(rhythm, event) {
  if (!rhythm?.enabled || !event || event.allDay || !event.isMeeting || !event.start) return []
  const s = new Date(event.start), e = new Date(event.end || event.start)
  const sameDay = s.toDateString() === e.toDateString()
  return meetingNotes(rhythm, `${s.getFullYear()}-${pad2(s.getMonth() + 1)}-${pad2(s.getDate())}`, `${pad2(s.getHours())}:${pad2(s.getMinutes())}`, sameDay ? `${pad2(e.getHours())}:${pad2(e.getMinutes())}` : '23:59')
}
