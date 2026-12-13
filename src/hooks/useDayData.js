import { useEffect, useState } from 'react'
import { subscribeTasksForUser, subscribeClients, subscribeProyectosInternos } from '../lib/firestore'
import { isOverdue, isDueToday, isCompletedToday, isPendingFor, pickFocusTask, priorityMeta } from '../lib/workspace'

const RANK = { alta: 0, media: 1, baja: 2 }
const byPriority = (a, b) => (RANK[a.priority] ?? 1) - (RANK[b.priority] ?? 1)

// "Tu día" on Inicio: the person's one most important task, the next few
// behind it, and how much of today is already done. Same Vencidas / Para hoy
// split as Workspace → Hoy, so both always agree.
export function useDayData(uid) {
  const [tasks, setTasks] = useState([])
  const [clients, setClients] = useState([])
  const [proyectos, setProyectos] = useState([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => (uid ? subscribeTasksForUser(uid, (t) => { setTasks(t); setLoaded(true) }) : undefined), [uid])
  useEffect(() => subscribeClients(setClients), [])
  useEffect(() => subscribeProyectosInternos(setProyectos), [])

  // En una tarea compartida, al marcar tu parte sigue abierta para los demás pero ya no es tuya por hacer.
  const mine = tasks.filter((t) => t.status !== 'completado' && !t.doneBy?.[uid] && !isPendingFor(t, uid))
  const vencidas = mine.filter(isOverdue)
  const hoy = mine.filter((t) => isDueToday(t) && !isOverdue(t))
  const pendientes = mine.filter((t) => !isOverdue(t) && !isDueToday(t))
  const completedToday = tasks.filter(isCompletedToday).length
  // Tareas abiertas por día de vencimiento (para los puntos de la tira de la semana).
  const dueByDay = {}
  for (const t of mine) {
    const d = t.dueDate?.toDate?.()
    if (!d) continue
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    dueByDay[k] = (dueByDay[k] || 0) + 1
  }
  const focus = pickFocusTask(vencidas, hoy, pendientes)
  const upNext = [...[...vencidas].sort(byPriority), ...[...hoy].sort(byPriority)].filter((t) => t.id !== focus?.id).slice(0, 3)

  const workstreamName = (task) => {
    const id = task.workstreamId || ''
    if (id.startsWith('client:')) return clients.find((c) => c.id === id.slice(7))?.name || null
    if (id.startsWith('proyecto:')) return proyectos.find((p) => p.id === id.slice(9))?.name || null
    return null
  }

  return {
    loaded,
    focus,
    upNext,
    workstreamName,
    priorityMeta,
    dueByDay,
    openToday: [...vencidas, ...hoy],
    nextPending: [...pendientes].sort(byPriority)[0] || null,
    openCount: vencidas.length + hoy.length,
    completedToday,
    totalToday: vencidas.length + hoy.length + completedToday,
  }
}
