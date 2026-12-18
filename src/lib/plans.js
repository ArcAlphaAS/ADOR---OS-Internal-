// Planes: decidir entre varios dónde y cuándo se hace algo (una cena, una salida, un taller) antes de
// que sea un evento. Un plan vive dentro de un mensaje del chat o de una publicación de Comunidad:
//   plan:      { title, note, status: 'votando' | 'confirmado' | 'cancelado', createdBy, createdByUid,
//                questions: [{ id, kind: 'lugar' | 'fecha', label, multi, options: [{ id, label, url?, at?, byUid }] }],
//                chosen: { [questionId]: optionId } }
//   planVotes: { [optionId]: [uids] }
// Aquí solo hay lógica pura; las escrituras están en lib/firestore.js (applyPlanAction).

export const PLAN_KINDS = {
  lugar: { label: 'Lugar', hint: 'Dónde', multi: false },
  fecha: { label: 'Fecha y hora', hint: 'Cuándo', multi: true },
}

let seq = 0
export const newPlanId = (p = 'o') => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`

export function formatPlanDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const day = d.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '')
  const time = d.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '').toLowerCase()
  return `${day} · ${time}`
}

export const optionLabel = (q, o) => (q.kind === 'fecha' && o.at ? formatPlanDate(o.at) : o.label)

// Por pregunta: opciones con votos, la que va ganando y el total de personas que votaron.
export function planResults(plan, votes = {}) {
  return (plan?.questions || []).map((q) => {
    const options = q.options.map((o) => ({ ...o, text: optionLabel(q, o), voters: votes[o.id] || [] }))
    const max = Math.max(0, ...options.map((o) => o.voters.length))
    const voterSet = new Set(options.flatMap((o) => o.voters))
    return { ...q, options, max, leaders: max ? options.filter((o) => o.voters.length === max).map((o) => o.id) : [], voters: voterSet.size }
  })
}

// ¿Está listo para confirmar? Hay una opción elegida por cada pregunta.
export const planReady = (plan, chosen) => (plan?.questions || []).every((q) => chosen?.[q.id])

// Enlace de "Agregar a Google Calendar" para un plan confirmado (solo si la fecha elegida trae hora).
export function planCalendarUrl(plan) {
  const dq = (plan.questions || []).find((q) => q.kind === 'fecha')
  const lq = (plan.questions || []).find((q) => q.kind === 'lugar')
  const opt = dq?.options.find((o) => o.id === plan.chosen?.[dq.id])
  if (!opt?.at) return null
  const start = new Date(opt.at)
  if (Number.isNaN(start.getTime())) return null
  const end = new Date(start.getTime() + 2 * 3600 * 1000)
  const f = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const place = lq?.options.find((o) => o.id === plan.chosen?.[lq.id])
  const p = new URLSearchParams({ action: 'TEMPLATE', text: plan.title, dates: `${f(start)}/${f(end)}`, details: [plan.note, place?.url].filter(Boolean).join('\n'), location: place?.label || '' })
  return `https://calendar.google.com/calendar/render?${p.toString()}`
}

// Un plan nuevo a partir de lo que escribe quien lo propone.
export function buildPlan({ title, note, lugares = [], fechas = [], withLugar = true, withFecha = true }, uid, name) {
  const questions = []
  if (withLugar) questions.push({ id: 'lugar', kind: 'lugar', label: 'Lugar', multi: false, options: lugares.filter((l) => l.label.trim()).map((l) => ({ id: newPlanId(), label: l.label.trim(), url: l.url?.trim() || '', byUid: uid })) })
  if (withFecha) questions.push({ id: 'fecha', kind: 'fecha', label: 'Fecha y hora', multi: true, options: fechas.filter((f) => f.at).map((f) => ({ id: newPlanId(), label: '', at: f.at, byUid: uid })) })
  return { title: title.trim(), note: (note || '').trim(), status: 'votando', createdBy: name, createdByUid: uid, questions, chosen: {} }
}
