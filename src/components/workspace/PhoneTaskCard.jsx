import { useFlashOnChange } from '../../hooks/useFlashOnChange'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FlagIcon } from '../icons'
import TaskContextMenu from './TaskContextMenu'
import { motion, useAnimationControls } from 'framer-motion'
import { isTouchLayout } from '../../lib/motion'
import { toggleTaskComplete, applyTaskUpdate, deleteTask, restoreTask } from '../../lib/firestore'
import { registerUndo } from '../../lib/undo'
import { priorityMeta, isOverdue, isDueToday, withTimeout } from '../../lib/workspace'
import { useToast } from '../../hooks/useToast'
import AvatarStack from './AvatarStack'
import QuickTaskSheet from './QuickTaskSheet'
import { haptic } from '../../lib/haptics'

// Una tarea en el teléfono: una tarjeta, no una fila de tabla. Círculo para
// completar, el título grande, debajo el proyecto y cuándo vence (en rojo si ya
// pasó), el avance de las subtareas, y a la derecha la prioridad y los
// asignados. Tocar la tarjeta abre el panel con todo lo editable; las
// columnas de la tabla (estado, fechas, descripción) viven ahí.
const fmt = (d) => d.toLocaleDateString('es', { day: 'numeric', month: 'short' })

export default function PhoneTaskCard({ task, workstream, workstreams = [], userById, actorUserId, actorName, onOpen, onReschedule, chip }) {
  const flash = useFlashOnChange(`${task.status}|${task.title}|${task.priority}|${task.dueDate?.seconds ?? task.dueDate ?? ''}|${(task.assignedTo || []).join()}|${(task.subtasks || []).filter((x) => x.done).length}`, task.updatedBy)
  const [menu, setMenu] = useState(null) // mantener pulsado → menú de la tarea (el "clic derecho" del teléfono)
  const press = useRef(null)
  const startPt = useRef(null)
  const showToast = useToast()
  const dragged = useRef(false)
  const controls = useAnimationControls()
  const [open, setOpen] = useState(false) // acciones de la izquierda a la vista
  const [confirming, setConfirming] = useState(false)
  const [quick, setQuick] = useState(false)
  const [assign, setAssign] = useState(false)
  const [checked, setChecked] = useState(false) // se rellena al instante, antes de que la fila se retire
  const [leaving, setLeaving] = useState(false)
  const done = task.status === 'completado'
  const due = task.dueDate?.toDate?.() || null
  const overdue = isOverdue(task)
  const subs = task.subtasks || []
  const subsDone = subs.filter((s) => s.done).length
  const pm = task.priority ? priorityMeta(task.priority) : null
  const dueText = due ? (isDueToday(task) ? 'Hoy' : overdue ? `Venció ${fmt(due)}` : fmt(due)) : null

  const write = () => {
    const wasDone = done
    return withTimeout(toggleTaskComplete(task, actorName))
      .then(() => registerUndo(wasDone ? 'Tarea reabierta' : 'Tarea completada', () => toggleTaskComplete({ ...task, status: wasDone ? 'por_hacer' : 'completado' }, actorName)))
      .catch((error) => { setChecked(false); setLeaving(false); showToast(`No se pudo actualizar: ${error.message}`) })
  }
  // Completar: el círculo se rellena con rebote y vibra al instante; un momento después la fila se contrae
  // suavemente y solo entonces se guarda (si no, la lista la quitaba de golpe antes de poder verlo).
  const complete = () => {
    haptic(done ? 'tap' : 'success') // en el mismo gesto del dedo (iOS lo exige)
    if (done) return write()
    if (checked) return undefined
    setChecked(true)
    setTimeout(() => setLeaving(true), 380)
    return new Promise((resolve) => setTimeout(() => resolve(write()), 380 + 300))
  }
  const touch = isTouchLayout()
  const closeActions = () => {
    setOpen(false)
    setConfirming(false)
    controls.start({ x: 0, transition: { type: 'spring', stiffness: 520, damping: 42 } })
  }

  return (
    <motion.div data-flash={flash ? '' : undefined} className="ador-card-in relative overflow-hidden rounded-[22px]" initial={false} animate={leaving ? { height: 0, opacity: 0 } : { height: 'auto', opacity: 1 }} transition={{ duration: 0.3, ease: [0.4, 0, 0.2, 1] }}>
      {touch && (
        <div className="absolute inset-0 flex items-center gap-2 bg-[#4CAF50] px-5 text-[15px] font-semibold text-white">
          ✓ {done ? 'Reabrir' : 'Completar'}
        </div>
      )}
      {touch && (
        <div className="absolute inset-y-0 right-0 flex w-[252px]">
          <button type="button" onClick={() => { haptic(); closeActions(); setQuick(true) }} className="flex flex-1 flex-col items-center justify-center gap-1 bg-[#F59E0B] text-[13px] font-semibold text-white active:brightness-90">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M8 3v4M16 3v4M3.5 10h17" /></svg>
            Fecha
          </button>
          <button type="button" onClick={() => { haptic(); closeActions(); setAssign(true) }} className="flex flex-1 flex-col items-center justify-center gap-1 bg-[#3B82F6] text-[13px] font-semibold text-white active:brightness-90">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M17 8h5M19.5 5.5v5" /></svg>
            Asignar
          </button>
          <button type="button" onClick={() => { if (!confirming) { haptic('heavy'); setConfirming(true); return } haptic('heavy'); deleteTask(task.id).then(() => registerUndo('Tarea eliminada', () => restoreTask(task))).catch((error) => showToast(`No se pudo eliminar: ${error.message}`)) }} className="flex flex-1 flex-col items-center justify-center gap-1 bg-[#EF5350] text-[13px] font-semibold text-white active:brightness-90">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
            {confirming ? '¿Seguro?' : 'Eliminar'}
          </button>
        </div>
      )}
    <motion.div
      {...(touch ? {
        drag: 'x',
        animate: controls,
        dragConstraints: { left: -252, right: 0 },
        dragElastic: { left: 0.06, right: 0.7 },
        dragMomentum: false,
        onDragStart: () => { dragged.current = true },
        onDragEnd: (_e, info) => {
          setTimeout(() => { dragged.current = false }, 80)
          if (info.offset.x > 110 || info.velocity.x > 700) {
            closeActions()
            complete()
          } else if (info.offset.x < -64 || info.velocity.x < -500) {
            haptic()
            setOpen(true)
            controls.start({ x: -252, transition: { type: 'spring', stiffness: 520, damping: 42 } })
          } else {
            closeActions()
          }
        },
      } : {})}
      className="relative flex items-center gap-3.5 bg-[#1C1C1E] px-4 py-3.5"
      onClick={(e) => { if (dragged.current) return; if (open) return closeActions(); onOpen(task, null, e.currentTarget.getBoundingClientRect()) }}
      onTouchStart={(e) => {
        const t = e.touches?.[0]
        if (!t) return
        clearTimeout(press.current)
        startPt.current = { x: t.clientX, y: t.clientY }
        press.current = setTimeout(() => {
          dragged.current = true
          haptic('heavy')
          setMenu({ x: t.clientX, y: t.clientY })
          setTimeout(() => { dragged.current = false }, 400)
        }, 480)
      }}
      onTouchMove={(e) => {
        const t = e.touches?.[0]
        if (t && startPt.current && Math.hypot(t.clientX - startPt.current.x, t.clientY - startPt.current.y) < 8) return
        clearTimeout(press.current)
      }}
      onTouchEnd={() => clearTimeout(press.current)}
      onTouchCancel={() => clearTimeout(press.current)}
    >
      <motion.button
        type="button"
        whileTap={{ scale: 0.8 }}
        animate={{ scale: checked ? [1, 1.3, 0.94, 1] : 1 }}
        transition={checked ? { duration: 0.42, ease: 'easeOut' } : { type: 'spring', stiffness: 600, damping: 22 }}
        aria-label={done ? 'Reabrir tarea' : 'Completar tarea'}
        onClick={(e) => {
          e.stopPropagation()
          complete()
        }}
        className="flex h-[26px] w-[26px] flex-shrink-0 items-center justify-center rounded-full border-[1.5px] text-[13px] font-bold text-[#0A0A0A]"
        style={{ borderColor: done || checked ? '#F4EEE2' : overdue ? '#D98A86' : 'rgba(255,255,255,0.32)', background: done || checked ? '#F4EEE2' : 'transparent', transition: 'background-color 160ms ease-out, border-color 160ms ease-out' }}
      >
        {done || checked ? <svg className="ador-check-draw" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0A0A0A" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg> : ''}
      </motion.button>

      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] font-medium" style={{ color: done || checked ? '#767676' : '#F5F5F5', textDecoration: done || checked ? 'line-through' : 'none' }}>{task.title}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-[#8E8E93]">
          {workstream?.name && <span className="truncate">{workstream.name}</span>}
          {dueText && <span className="flex-shrink-0" style={{ color: overdue ? '#D98A86' : isDueToday(task) ? '#F4EEE2' : '#8E8E93' }}>{workstream?.name ? '· ' : ''}{dueText}</span>}
          {subs.length > 0 && <span className="flex-shrink-0">· ☑ {subsDone}/{subs.length}</span>}
        </span>
        {chip && (
          <button type="button" onClick={(e) => { e.stopPropagation(); chip.onClick(task) }} className="mt-2 rounded-full bg-[#E8C15A]/15 px-3 py-1 text-[12.5px] font-medium text-[#E8C15A]">{chip.label}</button>
        )}
        {onReschedule && overdue && (
          <button type="button" onClick={(e) => { e.stopPropagation(); onReschedule(task) }} className="mt-2 rounded-full bg-white/[0.08] px-3 py-1 text-[12.5px] font-medium text-[#F4EEE2]">Mover a hoy</button>
        )}
      </span>

      <span className="flex flex-shrink-0 items-center gap-2.5">
        {pm && (
          <button type="button" onClick={(e) => { e.stopPropagation(); haptic(); setQuick(true) }} aria-label={`Prioridad ${pm.label}. Cambiar estado, prioridad o fecha`} className="flex h-8 w-6 items-center justify-center" style={{ color: pm.color }}>
            <FlagIcon size={15} />
          </button>
        )}
        {(task.assignedTo || []).length > 0 && <AvatarStack userIds={task.assignedTo} userById={userById} pendingIds={task.pendingConfirmations || []} size={24} />}
      </span>
    </motion.div>
      {assign && <AssignSheet task={task} userById={userById} actorUserId={actorUserId} actorName={actorName} onClose={() => setAssign(false)} />}
      {quick && <QuickTaskSheet task={task} actorUserId={actorUserId} actorName={actorName} onClose={() => setQuick(false)} onOpenFull={() => onOpen(task)} />}
      {menu && <TaskContextMenu task={task} x={menu.x} y={menu.y} workstreams={workstreams} actorUserId={actorUserId} actorName={actorName} onClose={() => setMenu(null)} onOpen={onOpen} onAddSubtask={() => onOpen(task)} />}
    </motion.div>
  )
}

// Asignar desde el deslizar: una hoja con las personas del equipo (marca o quita). Los cambios se
// guardan al tocar; asignar a otra persona le pide confirmación, como en todo Workspace.
function AssignSheet({ task, userById, actorUserId, actorName, onClose }) {
  const showToast = useToast()
  const [sel, setSel] = useState(task.assignedTo || [])
  const people = Object.entries(userById || {}).map(([id, u]) => ({ id, name: u.displayName || u.email || 'Sin nombre', photo: u.photoDataUrl }))
  const toggle = (id) => {
    haptic()
    const next = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]
    setSel(next)
    withTimeout(applyTaskUpdate(task, { assignedTo: next }, actorUserId, actorName)).catch((e) => showToast(`No se pudo asignar: ${e.message}`))
  }
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/45" onClick={onClose}>
      <div className="ador-modal-surface w-full max-w-[520px] rounded-t-[28px] px-4 pb-[calc(var(--sab,0px)+16px)] pt-3" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
        <p className="px-1 pb-2 text-[15px] font-semibold text-[#F5F5F5]">Asignar a</p>
        <div className="max-h-[50vh] overflow-y-auto rounded-[16px] bg-white/[0.05]">
          {people.map((p, i) => (
            <button key={p.id} type="button" onClick={() => toggle(p.id)} className={`flex w-full items-center gap-3 px-3.5 py-3 text-left ${i ? 'border-t border-white/[0.06]' : ''}`}>
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#2C2C2E] text-[12px] font-semibold text-[#F4EEE2]">
                {p.photo ? <img src={p.photo} alt="" decoding="async" className="h-full w-full object-cover" /> : p.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="flex-1 text-[15px] text-[#F5F5F5]">{p.name}</span>
              {sel.includes(p.id) && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#F4EEE2" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} className="mt-3 w-full rounded-full bg-[#F5F5F5] py-3 text-[15px] font-semibold text-[#0A0A0A]">Listo</button>
      </div>
    </div>,
    document.body
  )
}
