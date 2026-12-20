import { useEffect, useMemo, useState } from 'react'
import { subscribeTaskAlerts, markTaskAlertRead } from '../lib/firestore'

// Bell items for @mentions and comments on tasks you're on (`taskAlerts`,
// written by addTaskComment). Clicking one opens the task and marks it read;
// opening the task any other way clears them too (TaskComments).
export function useTaskAlerts(uid, onNavigate) {
  const [alerts, setAlerts] = useState([])
  useEffect(() => {
    if (!uid || uid === 'preview') return
    return subscribeTaskAlerts(uid, setAlerts)
  }, [uid])
  return useMemo(
    () =>
      alerts
        .map((a) => ({
          key: `taskalert:${a.id}`,
          at: a.createdAt?.toMillis?.() || 0,
          text: a.kind === 'nudge' ? a.text : a.kind === 'mention' ? `@ ${a.fromName} te mencionó en “${a.taskTitle}”` : a.kind === 'unblocked' ? `🔓 ${a.fromName} ${a.text} — ya puedes seguir con “${a.taskTitle}”` : a.kind === 'part' ? `⏳ ${a.fromName} ya marcó su parte de “${a.taskTitle}” — faltas tú` : a.kind === 'subtask' ? `✅ ${a.fromName} ${a.text} en “${a.taskTitle}”` : a.kind === 'date' ? `📅 ${a.fromName} movió fechas de “${a.taskTitle}” — ${a.text}` : `💬 ${a.fromName} comentó en “${a.taskTitle}”`,
          time: '',
          icon: a.kind === 'nudge' ? 'nudge' : undefined,
          onClick: () => {
            markTaskAlertRead(a.id).catch(() => {})
            onNavigate?.('workspace', { type: 'task', id: a.taskId })
          },
        }))
        .sort((x, y) => y.at - x.at),
    [alerts, onNavigate]
  )
}
