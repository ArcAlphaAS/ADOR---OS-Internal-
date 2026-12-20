import { BranchGroup, BranchRow } from '../common/BranchTree'
import { useEffect, useRef, useState } from 'react'
import { updateTask, notifySubtaskChanges, nudgeTask } from '../../lib/firestore'
import { auth } from '../../firebase'
import { withTimeout, isShared, sharedProgress, activeAssignees, openBlockers } from '../../lib/workspace'
import { useTaskIndex } from './TaskIndexContext'
import { subscribeUsers } from '../../lib/firestore'
import Avatar from '../shell/Avatar'
import ContextMenu from '../common/ContextMenu'
import { useToast } from '../../hooks/useToast'
import { ChevronRightIcon, MessageIcon, CloseIcon, PlusIcon } from '../icons'

// Subtask dates are plain 'YYYY-MM-DD' strings (calendar dates typed by hand,
// same choice as client payment dates) — they live inside the task doc.
const todayKey = () => new Date().toISOString().slice(0, 10)
const shortDate = (key) => new Date(`${key}T00:00:00`).toLocaleDateString('es', { day: 'numeric', month: 'short' })
function dateLabel(s) {
  if (s.startDate && s.dueDate) return `${shortDate(s.startDate)} → ${shortDate(s.dueDate)}`
  if (s.dueDate) return shortDate(s.dueDate)
  if (s.startDate) return `desde ${shortDate(s.startDate)}`
  return null
}

// What Monday/Linear put around a task's name, shared by every task row
// (Grupo/Lista, Hoy, Personal): an arrow on the left that unfolds its
// subtasks, a comment bubble with the count that opens the task's
// Actualizaciones, and an expand icon on the right that opens the full
// panel. The arrows appear on hover so a quiet row stays quiet.
export function TaskTitleCell({ task, completed, expanded, onToggleExpand, onOpen }) {
  const subtasks = task.subtasks || []
  const doneCount = subtasks.filter((s) => s.done).length
  const comments = task.commentCount || 0
  const byId = useTaskIndex()
  const blockers = openBlockers(task, byId)
  const postponed = task.postponeCount || 0

  return (
    <div className="group/title flex min-w-0 items-center gap-1">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onToggleExpand()
        }}
        title={expanded ? 'Ocultar subtareas' : 'Subtareas'}
        className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-[#888888] transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 hover:bg-white/[0.08] hover:text-[#F5F5F5] ${subtasks.length > 0 || expanded ? 'opacity-100' : 'opacity-0 group-hover/title:opacity-100'}`}
      >
        <span className="flex transition-transform duration-150" style={{ transform: expanded ? 'rotate(90deg)' : 'none' }}>
          <ChevronRightIcon size={12} />
        </span>
      </button>

      <span
        onClick={(e) => onOpen(task, null, (e.currentTarget.closest('[data-task-row]') || e.currentTarget).getBoundingClientRect())}
        className="min-w-[9ch] flex-1 cursor-pointer break-words text-[14px] font-medium leading-snug text-[#F5F5F5] hover:underline [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden"
        title={task.title}
        style={{ opacity: completed ? 0.5 : 1, textDecoration: completed ? 'line-through' : 'none' }}
      >
        {task.title}
      </span>
      {blockers.length > 0 && (
        <span title={`Espera a: ${blockers.map((b) => b.title).join(', ')}`} className="ml-0.5 flex flex-shrink-0 items-center gap-1 rounded-full bg-[#E8C15A]/15 px-1.5 py-px text-[10px] font-medium text-[#E8C15A]">
          <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></svg>
          {blockers.length === 1 ? 'Espera' : `Espera ${blockers.length}`}
        </span>
      )}
      {postponed >= 3 && !completed && (
        <span title={`La fecha se corrió ${postponed} veces: ¿dividirla, delegarla o descartarla?`} className="ml-0.5 flex-shrink-0 rounded-full bg-[#EF5350]/15 px-1.5 py-px text-[10px] font-medium text-[#EF8A85]">
          ↻ {postponed}
        </span>
      )}
      {isShared(task) && (() => {
        const { done, total } = sharedProgress(task)
        return (
          <span title={`${done} de ${total} personas terminaron su parte`} className="ml-0.5 flex flex-shrink-0 items-center gap-0.5 rounded-full bg-white/[0.07] px-1.5 py-px text-[10px] font-medium text-[#BDBDBD]">
            <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M17 11a3 3 0 100-6M18.5 14.7c2 .6 3.3 2.3 3.7 5.3" /></svg>
            {done}/{total}
          </span>
        )
      })()}

      {subtasks.length > 0 && (
        <span className="flex-shrink-0 rounded-full bg-white/[0.07] px-1.5 py-0.5 text-[10px] font-medium text-[#999999]" title="Subtareas completadas">
          {doneCount}/{subtasks.length}
        </span>
      )}

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onOpen(task, 'comments')
        }}
        title={comments ? `${comments} actualización${comments === 1 ? '' : 'es'}` : 'Escribir una actualización'}
        className={`relative ml-auto flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 hover:bg-white/[0.08] ${comments ? 'text-[#E8C15A] opacity-100' : 'text-[#888888] opacity-0 group-hover/title:opacity-100'}`}
      >
        <MessageIcon size={14} />
        {comments > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-[13px] min-w-[13px] items-center justify-center rounded-full bg-[#E8C15A] px-[3px] text-[8.5px] font-semibold leading-none text-[#1C1A16]">{comments}</span>
        )}
      </button>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onOpen(task)
        }}
        title="Abrir tarea"
        className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-[#888888] opacity-0 transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 hover:bg-white/[0.08] hover:text-[#F5F5F5] group-hover/title:opacity-100"
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9" />
        </svg>
      </button>
    </div>
  )
}

// The subtasks themselves: title + done, stored as `subtasks: [{id,title,done}]`
// on the task (no separate collection — they never appear in Hoy, the bell
// or the workload; they're a checklist inside one task). Used unfolded under
// a row and inside the task panel.
export function SubtasksBlock({ task, embedded = false, focusKey = 0, usersProp = null }) {
  const inputRef = useRef(null)
  const boxRef = useRef(null)
  // Debajo de una fila de tabla, el responsable de cada subtarea se alinea bajo la columna "Asignado".
  const [ownerLeft, setOwnerLeft] = useState(null)
  useEffect(() => {
    const box = boxRef.current
    const row = box?.previousElementSibling
    const cell = row?.matches?.('[data-task-row]') ? row.querySelector('[data-col="asignado"]') : null
    if (!box || !cell) { setOwnerLeft(null); return undefined }
    const measure = () => setOwnerLeft(Math.round(cell.getBoundingClientRect().left - box.getBoundingClientRect().left))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(row)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    if (focusKey) inputRef.current?.focus()
  }, [focusKey])
  const showToast = useToast()
  const [text, setText] = useState('')
  const [editingDates, setEditingDates] = useState(null) // subtask id
  const [menu, setMenu] = useState(null) // { x, y, sub }
  const subtasks = task.subtasks || []
  const [users, setUsers] = useState(usersProp || [])
  useEffect(() => (usersProp ? undefined : subscribeUsers(setUsers)), [usersProp])
  const people = activeAssignees(task).map((u) => users.find((x) => x.id === u)).filter(Boolean)
  // Cada subtarea puede tener su responsable (entre quienes tienen la tarea). Un clic rota: nadie → uno → otro → nadie.
  const cycleOwner = (s) => {
    const ids = people.map((p) => p.id)
    const i = s.assignee ? ids.indexOf(s.assignee) : -1
    patch(s.id, { assignee: i + 1 < ids.length ? ids[i + 1] : null })
  }
  const patch = (id, data) => save(subtasks.map((x) => (x.id === id ? { ...x, ...data } : x)))

  const save = (next) => {
    // La tarea se completa sola cuando todas sus subtareas están hechas, y se reabre si una deja de estarlo.
    const allDone = next.length > 0 && next.every((x) => x.done)
    const extra = allDone && task.status !== 'completado' ? { status: 'completado', completedAt: new Date() } : !allDone && task.status === 'completado' && next.length ? { status: 'en_progreso', completedAt: null } : {}
    const me = auth?.currentUser
    return withTimeout(updateTask(task.id, { subtasks: next, ...extra })).then(() => notifySubtaskChanges(task, next, me?.uid, me?.displayName || me?.email || 'Alguien')).catch((e) => showToast(`No se pudo guardar la subtarea: ${e.message}`))
  }
  const add = () => {
    const title = text.trim()
    if (!title) return
    setText('')
    save([...subtasks, { id: Math.random().toString(36).slice(2, 10), title, done: false, startDate: null, dueDate: null }])
  }

  // Las subtareas cuelgan de la tarea como ramas. La línea de acento baja hasta la última
  // completada: de un vistazo se ve cuánto avanzó el árbol.
  const lastDone = subtasks.reduce((n, x, i) => (x.done ? i : n), -1)
  return (
    <div ref={boxRef} className={`${embedded ? '' : 'mb-1 ml-7 mr-2 pb-1'} relative`} onClick={(e) => e.stopPropagation()}>
    {menu && (
      <ContextMenu
        x={menu.x}
        y={menu.y}
        title={menu.only ? 'Responsable' : menu.sub.title}
        subtitle={menu.only ? menu.sub.title : 'Subtarea'}
        onClose={() => setMenu(null)}
        items={[
          ...people.map((p) => ({ label: `${menu.sub.assignee === p.id ? '✓ ' : ''}Asignar a ${(p.displayName || p.email || '').split(' ')[0]}`, onClick: () => patch(menu.sub.id, { assignee: menu.sub.assignee === p.id ? null : p.id }) })),
          menu.sub.assignee && { label: 'Quitar responsable', onClick: () => patch(menu.sub.id, { assignee: null }) },
          !menu.only && menu.sub.assignee && menu.sub.assignee !== auth?.currentUser?.uid && !menu.sub.done && { label: '🌿 Enviar recordatorio amable', onClick: () => nudgeTask(task, [menu.sub.assignee], menu.sub, { uid: auth?.currentUser?.uid }).then(() => showToast('Listo: le llegó un recordatorio amable, sin decir quién lo envió.')).catch((e) => showToast(e.message)) },
          ...(menu.only ? [] : [
          people.length > 0 && { divider: true },
          { label: menu.sub.done ? 'Marcar pendiente' : 'Marcar hecha', onClick: () => patch(menu.sub.id, { done: !menu.sub.done }) },
          { label: 'Fecha límite y timeline', onClick: () => setEditingDates(menu.sub.id) },
          { divider: true },
          { label: 'Eliminar subtarea', danger: true, onClick: () => save(subtasks.filter((x) => x.id !== menu.sub.id)) },
          ]),
        ]}
      />
    )}
    <BranchGroup fold={false} indent={22} trunk={8}>
      {subtasks.map((s, i) => (
        <BranchRow key={s.id} mid={14} active={s.done} reached={i <= lastDone}>
        <div onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY, sub: s }) }} className="group/sub flex items-center gap-2 rounded-md px-1 py-1 hover:bg-white/[0.035]">
          <button
            type="button"
            onClick={() => save(subtasks.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)))}
            className="flex h-[15px] w-[15px] flex-shrink-0 items-center justify-center rounded-full border text-[9px] leading-none"
            style={{ borderColor: s.done ? '#4CAF50' : '#555555', background: s.done ? '#4CAF50' : 'transparent', color: '#000000' }}
          >
            {s.done ? '✓' : ''}
          </button>
          <span className="min-w-0 flex-1 truncate text-[13px]" style={{ color: s.done ? '#777777' : '#DDDDDD', textDecoration: s.done ? 'line-through' : 'none', maxWidth: ownerLeft != null ? Math.max(120, ownerLeft - 70) : undefined, flex: ownerLeft != null ? '0 1 auto' : undefined }}>
            {s.title}
          </span>
          {people.length > 0 && (() => {
            const owner = people.find((p) => p.id === s.assignee)
            const aligned = ownerLeft != null
            return (
              <button
                type="button"
                onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 6, sub: s, only: true }) }}
                title={owner ? `Responsable: ${owner.displayName}` : 'Asignar a una persona'}
                className={`flex flex-shrink-0 items-center gap-1.5 rounded-full transition-colors ${aligned ? 'absolute top-1/2 -translate-y-1/2' : ''} ${owner ? 'py-0.5 pl-0.5 pr-2 hover:bg-white/[0.08]' : 'h-[22px] w-[22px] justify-center border border-dashed border-[#777] text-[#8A8A8A] hover:border-[#CFCFCF] hover:text-[#F5F5F5]'}`}
                style={aligned ? { left: ownerLeft } : undefined}
              >
                {owner ? (
                  <>
                    <Avatar photoURL={owner.photoDataUrl || owner.photoURL} displayName={owner.displayName} email={owner.email} size={22} />
                    <span className="max-w-[72px] truncate text-[12px] text-[#D8D8D8]">{(owner.displayName || owner.email || '').split(' ')[0]}</span>
                  </>
                ) : (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="10" cy="8" r="3.6" /><path d="M3 20c.6-3.7 3.3-5.6 7-5.6M18 14v6M15 17h6" /></svg>
                )}
              </button>
            )
          })()}
          {(() => {
            const label = dateLabel(s)
            const late = s.dueDate && !s.done && s.dueDate < todayKey()
            return (
              <button
                type="button"
                onClick={() => setEditingDates((v) => (v === s.id ? null : s.id))}
                title="Fecha límite y timeline"
                className={`ml-auto flex-shrink-0 rounded-full px-2 py-0.5 text-[11px] transition-opacity hover:bg-white/[0.08] ${label ? 'opacity-100' : 'opacity-0 group-hover/sub:opacity-100'}`}
                style={{ color: late ? '#EF5350' : label ? '#BBBBBB' : '#888888' }}
              >
                {label || '+ fecha'}
              </button>
            )
          })()}
          <button
            type="button"
            onClick={() => save(subtasks.filter((x) => x.id !== s.id))}
            title="Quitar subtarea"
            className="flex-shrink-0 text-[#8A8A8A] opacity-0 transition-opacity hover:text-[#EF5350] group-hover/sub:opacity-100"
          >
            <CloseIcon size={11} />
          </button>
        </div>
        {editingDates === s.id && (
          <div className="mb-1 ml-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-white/[0.03] px-2.5 py-2">
            <label className="flex items-center gap-1.5 text-[11px] text-[#888888]">
              Inicio
              <input type="date" value={s.startDate || ''} onChange={(e) => patch(s.id, { startDate: e.target.value || null })} className="rounded-md border border-white/[0.08] bg-[#1A1A1A] px-1.5 py-1 text-[12px] text-[#F5F5F5] outline-none focus:border-white/[0.2]" />
            </label>
            <label className="flex items-center gap-1.5 text-[11px] text-[#888888]">
              Fecha límite
              <input type="date" value={s.dueDate || ''} onChange={(e) => patch(s.id, { dueDate: e.target.value || null })} className="rounded-md border border-white/[0.08] bg-[#1A1A1A] px-1.5 py-1 text-[12px] text-[#F5F5F5] outline-none focus:border-white/[0.2]" />
            </label>
            {(s.startDate || s.dueDate) && (
              <button type="button" onClick={() => patch(s.id, { startDate: null, dueDate: null })} className="text-[11px] text-[#888888] hover:text-[#EF5350]">Quitar fechas</button>
            )}
          </div>
        )}
        </BranchRow>
      ))}
      <BranchRow mid={14}>
      <div className="flex items-center gap-2 px-1 py-1">
        <span className="flex h-[15px] w-[15px] flex-shrink-0 items-center justify-center text-[#8A8A8A]">
          <PlusIcon size={11} />
        </span>
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="Agregar subtarea — Enter"
          className="min-w-0 flex-1 bg-transparent text-[13px] text-[#F5F5F5] outline-none placeholder:text-[#8A8A8A]"
        />
      </div>
      </BranchRow>
    </BranchGroup>
    </div>
  )
}
