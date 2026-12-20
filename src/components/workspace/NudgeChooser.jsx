import { useMemo, useState } from 'react'
import { nudgeTask } from '../../lib/firestore'
import { activeAssignees } from '../../lib/workspace'

const COOLDOWN = 20 * 3600e3
const firstName = (u) => (u?.displayName || u?.email || 'Alguien').split(' ')[0]

// Recordatorio amable: se elige a quién. Con lógica: solo aparecen las personas
// asignadas (no tú), y quien ya recibió uno hace menos de 20 h sale apagada.
// Por defecto va a quien responde por la tarea; si no hay, a todas.
export function nudgeCandidates(task, me) {
  return activeAssignees(task).filter((u) => u && u !== me)
}

export default function NudgeChooser({ task, me, userById, showToast, onDone, compact = false }) {
  const people = useMemo(() => nudgeCandidates(task, me), [task, me])
  const now = Date.now()
  const rested = (u) => now - (task.nudges?.[`task_${u}`] || 0) < COOLDOWN
  const openSubs = (u) => (task.subtasks || []).filter((s) => s.assignee === u && !s.done).length
  const initial = () => {
    const free = people.filter((u) => !rested(u))
    const owner = task.ownerId
    return owner && free.includes(owner) ? [owner] : free
  }
  const [sel, setSel] = useState(initial)
  const [busy, setBusy] = useState(false)
  const toggle = (u) => setSel((s) => (s.includes(u) ? s.filter((x) => x !== u) : [...s, u]))

  const send = async () => {
    if (!sel.length || busy) return
    setBusy(true)
    try {
      await nudgeTask(task, sel, null, { uid: me })
      showToast(sel.length === 1 ? `Recordatorio enviado a ${firstName(userById[sel[0]])}.` : `Recordatorio enviado a ${sel.length} personas.`)
      onDone?.()
    } catch (e) {
      showToast(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (!people.length) return null
  return (
    <div className={`flex flex-col gap-1 ${compact ? 'p-1' : 'mt-2 rounded-2xl bg-white/[0.05] p-2'}`}>
      <p className="px-1.5 pt-0.5 text-[11.5px] text-[#8A8A8A]">¿A quién le recuerdas? No verá quién lo envió.</p>
      {people.map((u) => {
        const off = rested(u)
        const subs = openSubs(u)
        const on = sel.includes(u) && !off
        return (
          <button key={u} type="button" disabled={off} onClick={() => toggle(u)} className="flex items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition-colors hover:bg-white/[0.06] disabled:opacity-45 disabled:hover:bg-transparent">
            <span className="flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full border" style={{ borderColor: on ? '#F4EEE2' : 'rgba(255,255,255,0.25)', background: on ? '#F4EEE2' : 'transparent' }}>
              {on && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#1C1A16" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] text-[#F5F5F5]">{userById[u]?.displayName || userById[u]?.email || 'Alguien'}{task.ownerId === u && people.length > 1 ? ' · responsable' : ''}</span>
              {(off || subs > 0) && <span className="block text-[11.5px] text-[#8A8A8A]">{off ? 'Ya le llegó hoy' : `${subs} subtarea${subs > 1 ? 's' : ''} pendiente${subs > 1 ? 's' : ''}`}</span>}
            </span>
          </button>
        )
      })}
      <button type="button" onClick={send} disabled={!sel.filter((u) => !rested(u)).length || busy} className="ador-btn-primary mt-1 rounded-full px-4 py-1.5 text-[12.5px] font-semibold disabled:opacity-40">
        {busy ? 'Enviando…' : 'Enviar recordatorio'}
      </button>
    </div>
  )
}
