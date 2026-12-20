import { useEffect, useState } from 'react'
import { subscribeAllTasks, subscribeUsers } from '../lib/firestore'
import { useFinanceData } from './useFinanceData'
import { useObjetivosData } from './useObjetivosData'
import { computeWorkload, isOverdue } from '../lib/workspace'
import { daysSince, contactDate } from '../lib/clientStages'
import { weekRange, buildWeeklyNarrative, weeklyRhythm } from '../lib/weeklySummary'
import { allPayments } from '../lib/clientStages'

// Pulls together the same live data every other module already reads —
// Finanzas' movements, Workspace's tasks/workload, Objetivos' confidence
// state, Clientes' pipeline — into one Monday-Sunday synthesis instead of
// leaving the founders to piece it together by opening four tabs.
export function useWeeklySummary() {
  const [tasks, setTasks] = useState([])
  const [users, setUsers] = useState([])
  const [ready, setReady] = useState({ t: false, u: false })
  const finance = useFinanceData()
  const { objetivos, northStar } = useObjetivosData()

  useEffect(() => subscribeAllTasks((t) => { setTasks(t); setReady((r) => (r.t ? r : { ...r, t: true })) }), [])
  useEffect(() => subscribeUsers((u) => { setUsers(u); setReady((r) => (r.u ? r : { ...r, u: true })) }), [])

  const range = weekRange()
  const toDateStr = (d) => d.toISOString().slice(0, 10)
  const startStr = toDateStr(range.start)
  const endStr = toDateStr(range.end)
  const prevStartStr = toDateStr(range.prevStart)
  const prevEndStr = toDateStr(range.prevEnd)

  const incomeThisWeek = finance.movements
    .filter((m) => m.type === 'ingreso' && m.date >= startStr && m.date <= endStr)
    .reduce((sum, m) => sum + m.amount, 0)
  const incomeLastWeek = finance.movements
    .filter((m) => m.type === 'ingreso' && m.date >= prevStartStr && m.date <= prevEndStr)
    .reduce((sum, m) => sum + m.amount, 0)
  const expensesThisWeek = finance.movements
    .filter((m) => m.type === 'gasto' && m.date >= startStr && m.date <= endStr)
    .reduce((sum, m) => sum + m.amount, 0)

  const paymentsReceivedThisWeek = []
  const pendingPaymentsThisWeek = []
  const newClients = []
  const staleClients = []
  for (const client of finance.clients) {
    for (const { payment } of allPayments(client)) {
      if (!payment?.date) continue
      if (payment.status === 'Recibido' && payment.date >= startStr && payment.date <= endStr) {
        paymentsReceivedThisWeek.push({ clientName: client.name, amount: payment.amount })
      }
      if (payment.status === 'Pendiente' && payment.date >= startStr && payment.date <= endStr) {
        pendingPaymentsThisWeek.push({ clientName: client.name, amount: payment.amount })
      }
    }
    const createdAt = client.createdAt?.toDate?.()
    if (createdAt && createdAt >= range.start && createdAt <= range.end) newClients.push(client)
    if (client.stage !== 'intervencion_activa' && !client.lost) {
      const days = daysSince(contactDate(client))
      if (days !== null && days >= 7) staleClients.push(client)
    }
  }

  const tasksCompletedThisWeek = tasks.filter((t) => {
    const completedAt = t.completedAt?.toDate?.()
    return completedAt && completedAt >= range.start && completedAt <= range.end
  }).length
  const tasksOverdue = tasks.filter(isOverdue)
  const completedPrev = tasks.filter((t) => {
    const c = t.completedAt?.toDate?.()
    return c && c >= range.prevStart && c <= range.prevEnd
  }).length
  // Tareas cerradas por día de esta semana (lunes a domingo) para el mini gráfico.
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0)
  const daily = Array.from({ length: 7 }, (_, i) => {
    const d0 = new Date(range.start); d0.setDate(range.start.getDate() + i)
    const d1 = new Date(d0); d1.setHours(23, 59, 59, 999)
    return {
      label: d0.toLocaleDateString('es', { weekday: 'narrow' }).toUpperCase(),
      count: tasks.filter((t) => { const c = t.completedAt?.toDate?.(); return c && c >= d0 && c <= d1 }).length,
      isToday: d0.getTime() === todayStart.getTime(),
      future: d0.getTime() > todayStart.getTime(),
    }
  })
  const workload = computeWorkload(tasks, users)

  const birthdaysThisWeek = users.filter((u) => {
    if (!u.birthday) return false
    const [, month, day] = u.birthday.split('-').map(Number)
    const now = new Date()
    // Check each day of the current week for a month/day match.
    for (let i = 0; i < 7; i++) {
      const d = new Date(range.start)
      d.setDate(range.start.getDate() + i)
      if (d.getMonth() + 1 === month && d.getDate() === day) return true
    }
    return false
  })

  const narrative = buildWeeklyNarrative({
    incomeThisWeek,
    incomeLastWeek,
    expensesThisWeek,
    tasksCompletedThisWeek,
    tasksOverdue,
    workload,
    objetivos,
    northStar,
    newClients,
    staleClients,
    paymentsReceivedThisWeek,
    pendingPaymentsThisWeek,
    birthdaysThisWeek,
  })

  const tasksDueThisWeek = tasks.filter((t) => {
    const due = t.dueDate?.toDate?.()
    return due && t.status !== 'completado' && due >= range.start && due <= range.end
  }).length
  const rhythm = weeklyRhythm(new Date(), {
    tasksDueThisWeek,
    pendingAmount: pendingPaymentsThisWeek.reduce((sum, p) => sum + (p.amount || 0), 0),
    tasksOverdueCount: tasksOverdue.length,
    tasksCompletedThisWeek,
    incomeThisWeek,
  })

  return { ...narrative, loaded: ready.t && ready.u && finance.loaded !== false, range, rhythm, stats: { daily, completedPrev, completed: tasksCompletedThisWeek, overdue: tasksOverdue.length, dueThisWeek: tasksDueThisWeek, income: incomeThisWeek } }
}
