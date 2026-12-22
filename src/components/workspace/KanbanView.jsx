import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import usePhone from '../../hooks/usePhone'
import PhoneTaskCard from './PhoneTaskCard'
import { motion } from 'framer-motion'
import { applyTaskUpdate, updateTask, createTask, findOrCreateGeneralProyecto } from '../../lib/firestore'
import { STATUSES, priorityMeta, isOverdue, isDueToday, openBlockers, withTimeout, workstreamId as buildWorkstreamId } from '../../lib/workspace'
import { useTaskIndex } from './TaskIndexContext'
import { useToast } from '../../hooks/useToast'
import AvatarStack from './AvatarStack'
import TaskContextMenu from './TaskContextMenu'

function formatDueDate(task) {
  const due = task.dueDate?.toDate?.()
  if (!due) return null
  return due.toLocaleDateString('es', { day: 'numeric', month: 'short' })
}

// Orden automático dentro de cada columna: vencidas, luego las de hoy, luego por prioridad y fecha límite.
const PRIO_RANK = { alta: 0, media: 1, baja: 2 }
function urgencyRank(t) {
  const overdue = isOverdue(t) && !isDueToday(t)
  const due = t.dueDate?.toDate?.()?.getTime() ?? Infinity
  return [overdue ? 0 : isDueToday(t) ? 1 : 2, PRIO_RANK[t.priority] ?? 1, due]
}
function byUrgency(a, b) {
  const x = urgencyRank(a), y = urgencyRank(b)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

// Orden de una columna: las tareas nuevas (sin lugar manual) arriba por urgencia; debajo, las que ya colocaste a mano.
function sortColumn(list, statusId) {
  if (statusId === 'completado') return [...list].sort((a, b) => (b.completedAt?.toMillis?.() || 0) - (a.completedAt?.toMillis?.() || 0))
  const hasOrder = (t) => typeof t.kanbanOrder === 'number'
  return [...list].sort((a, b) => {
    if (hasOrder(a) && hasOrder(b)) return a.kanbanOrder - b.kanbanOrder
    if (hasOrder(a)) return 1
    if (hasOrder(b)) return -1
    return byUrgency(a, b)
  })
}

function TaskCard({ task, workstream, workstreams = [], userById, onOpen, onDropTask, actorUserId, actorName }) {
  const [menu, setMenu] = useState(null)
  const didDragRef = useRef(false)
  const subs = task.subtasks || []
  const priority = priorityMeta(task.priority)
  const accent = workstream?.kind === 'intervencion' ? '#1E5FAD' : '#B8860B'
  const dueLabel = formatDueDate(task)
  const byId = useTaskIndex()
  const blockers = openBlockers(task, byId)
  const late = isOverdue(task) && !isDueToday(task)
  const today = isDueToday(task) && task.status !== 'completado'
  const names = (task.assignedTo || []).map((u) => userById?.[u]?.displayName).filter(Boolean).join(', ')

  return (
    <>
    <motion.div
      layout
      layoutId={task.id}
      drag
      data-kcard={task.id}
      transition={{ layout: { type: 'spring', stiffness: 420, damping: 36, mass: 0.9 }, scale: { type: 'spring', stiffness: 500, damping: 30 }, rotate: { type: 'spring', stiffness: 400, damping: 22 } }}
      dragSnapToOrigin
      dragMomentum={false}
      whileDrag={{ scale: 1.06, rotate: 2.2, cursor: 'grabbing', boxShadow: '0 32px 60px -14px rgba(0,0,0,0.75), 0 0 0 1px rgba(244,238,226,0.22)', zIndex: 20 }}
      onDragStart={(e) => {
        didDragRef.current = true
        // La columna recorta lo que se sale (scroll propio). Mientras arrastras, se deja ver fuera de ella,
        // conservando la posición del contenido para que nada salte.
        const sc = e.target?.closest?.('.ador-kcol-scroll')
        if (sc) sc.style.setProperty('--st', `${-sc.scrollTop}px`)
        document.documentElement.dataset.kanbanDrag = '1'
      }}
      onDragEnd={(_, info) => {
        setTimeout(() => { didDragRef.current = false }, 0)
        delete document.documentElement.dataset.kanbanDrag
        onDropTask(task, info.point)
      }}
      onClick={(e) => { if (didDragRef.current) return; onOpen(task, null, e.currentTarget.getBoundingClientRect()) }}
      onContextMenu={(e) => {
        e.preventDefault()
        setMenu({ x: e.clientX, y: e.clientY })
      }}
      className="relative cursor-pointer overflow-hidden rounded-[16px] bg-[#232326] p-4 transition-colors duration-150 hover:bg-[#2A2A2E]"
    >
      {task.status !== 'completado' && <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: priority.color, opacity: 0.85 }} />}
      <span className="flex items-center gap-2 text-[12px] text-[#8E8E93]">
        <span className="h-[7px] w-[7px] flex-shrink-0 rounded-full" style={{ background: accent }} />
        <span className="truncate">{workstream?.name || 'Sin grupo'}</span>
      </span>
      <div className="mt-1.5 text-[15px] font-medium leading-snug text-[#F5F5F5]">{task.title}</div>
      <div className="mt-4 flex items-center justify-between">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex items-center gap-1.5 text-[12.5px] text-[#C8C8CD]">
            <span className="h-[7px] w-[7px] rounded-full" style={{ background: priority.color }} />
            {priority.label}
          </span>
          {dueLabel && (
            <span className="text-[12.5px]" style={{ color: late ? '#FF6961' : today ? '#E8C15A' : '#8E8E93', fontWeight: late || today ? 600 : 400 }}>
              {late ? `Vencida · ${dueLabel}` : today ? 'Hoy' : dueLabel}
            </span>
          )}
          {blockers.length > 0 && <span className="text-[12px] text-[#FFB74D]" title={`Espera: ${blockers.map((b) => b.title).join(', ')}`}>🔒 Espera</span>}
          {subs.length > 0 && (
            <span className="flex items-center gap-1.5 text-[12.5px] text-[#8E8E93]" title="Subtareas completadas">
              <span className="h-[3px] w-7 overflow-hidden rounded-full bg-white/[0.12]"><span className="block h-full rounded-full bg-[#F4EEE2]" style={{ width: `${(subs.filter((x) => x.done).length / subs.length) * 100}%` }} /></span>
              {subs.filter((x) => x.done).length}/{subs.length}
            </span>
          )}
          {task.commentCount > 0 && <span className="text-[12.5px] text-[#8E8E93]" title="Actualizaciones">💬 {task.commentCount}</span>}
        </div>
        <span title={names || undefined}><AvatarStack userIds={task.assignedTo || []} userById={userById} pendingIds={task.pendingConfirmations || []} size={20} /></span>
      </div>
    </motion.div>
    {menu && (
      <TaskContextMenu
        task={task}
        x={menu.x}
        y={menu.y}
        workstreams={workstreams}
        actorUserId={actorUserId}
        actorName={actorName}
        onClose={() => setMenu(null)}
        onOpen={onOpen}
        onAddSubtask={() => onOpen(task)}
      />
    )}
    </>
  )
}

const DONE_VISIBLE = 5

function KanbanColumn({ status, tasks, workstreamById, userById, registerRef, onOpenTask, onDropTask, actorUserId, actorName, maxHeight, onCreate, wip, onWip }) {
  const ref = useRef(null)
  const [showAll, setShowAll] = useState(false)
  // «Completado» crece sin parar: se muestran las más recientes y el resto queda a un clic.
  const isDone = status.id === 'completado'
  const ordered = sortColumn(tasks, status.id)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const [editWip, setEditWip] = useState(false)
  const over = status.id === 'en_progreso' && wip > 0 && tasks.length > wip
  const submitNew = async () => {
    const t = draft.trim()
    setDraft('')
    if (!t) return setAdding(false)
    await onCreate(status.id, t)
  }
  const shown = isDone && !showAll ? ordered.slice(0, DONE_VISIBLE) : ordered
  const hidden = ordered.length - shown.length
  return (
    <div
      ref={(el) => {
        ref.current = el
        registerRef(status.id, el)
      }}
      className="flex w-[300px] flex-shrink-0 flex-col rounded-[22px] p-3.5 transition-colors duration-300"
      style={{ ...(maxHeight ? { maxHeight } : null), background: over ? 'rgba(239,83,80,0.07)' : 'rgba(255,255,255,0.035)' }}
    >
      <div className="mb-3 flex flex-shrink-0 items-center gap-2.5 px-2 pt-1">
        <span className="h-2 w-2 rounded-full" style={{ background: status.color }} />
        <span className="flex-1 text-[14.5px] font-semibold text-[#F5F5F5]">{status.label}</span>
        {status.id === 'en_progreso' ? (
          editWip ? (
            <input
              autoFocus
              type="number"
              min="0"
              defaultValue={wip || ''}
              placeholder="límite"
              onBlur={(e) => { onWip(Math.max(0, parseInt(e.target.value, 10) || 0)); setEditWip(false) }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }}
              className="w-16 rounded-md bg-white/[0.08] px-2 py-0.5 text-right text-[13px] text-[#F5F5F5] outline-none"
            />
          ) : (
            <button type="button" onClick={() => setEditWip(true)} title={wip ? `Límite de trabajo en curso: ${wip}. Clic para cambiarlo.` : 'Fija un límite de trabajo en curso'} className="text-[13px] tabular-nums transition-colors hover:text-[#F5F5F5]" style={{ color: over ? '#FF6961' : '#8E8E93', fontWeight: over ? 600 : 400 }}>
              {wip ? `${tasks.length}/${wip}` : tasks.length}
            </button>
          )
        ) : (
          <span className="text-[13px] tabular-nums text-[#8E8E93]">{tasks.length}</span>
        )}
        {status.id !== 'completado' && (
          <button type="button" onClick={() => setAdding(true)} aria-label={`Nueva tarea en ${status.label}`} title="Nueva tarea" className="flex h-6 w-6 items-center justify-center rounded-full text-[16px] leading-none text-[#8E8E93] transition-colors hover:bg-white/[0.08] hover:text-[#F5F5F5]">+</button>
        )}
      </div>
      <div className="ador-kcol-scroll -mx-1 min-h-0 flex-1 overflow-y-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div className="ador-kcol-inner flex flex-col gap-2.5">
        {adding && (
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={submitNew}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(''); setAdding(false) } }}
            placeholder="Título de la tarea · Enter"
            className="w-full rounded-[14px] bg-[#232326] px-4 py-3.5 text-[14.5px] text-[#F5F5F5] outline-none ring-1 ring-white/[0.14] placeholder:text-[#6E6E73]"
          />
        )}
        {tasks.length === 0 && !adding ? (
          <div className="flex items-center justify-center py-10">
            <span className="text-[13px] text-[#6E6E73]">Sin tareas</span>
          </div>
        ) : (
          shown.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              workstream={workstreamById[task.workstreamId]}
              workstreams={Object.values(workstreamById)}
              userById={userById}
              onOpen={onOpenTask}
              onDropTask={onDropTask}
              actorUserId={actorUserId}
              actorName={actorName}
            />
          ))
        )}
        {isDone && ordered.length > DONE_VISIBLE && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className="rounded-[12px] px-3 py-2.5 text-[13px] text-[#8E8E93] transition-colors hover:bg-white/[0.05] hover:text-[#F5F5F5]">
            {showAll ? 'Ver menos' : `Ver ${hidden} más`}
          </button>
        )}
      </div>
      </div>
    </div>
  )
}

export default function KanbanView({ tasks, workstreamById, userById, onOpenTask, actorUserId, actorName }) {
  const phone = usePhone()
  const [phoneStatus, setPhoneStatus] = useState('en_progreso')
  const showToast = useToast()
  const [wip, setWip] = useState(() => parseInt(localStorage.getItem('ador_kanban_wip') || '0', 10) || 0)
  const changeWip = (n) => { setWip(n); try { localStorage.setItem('ador_kanban_wip', String(n)) } catch {} }
  // «+» de una columna: la tarea nace en ese estado, asignada a ti, en el proyecto General.
  const createInColumn = async (statusId, title) => {
    try {
      const wsId = buildWorkstreamId('proyecto', await findOrCreateGeneralProyecto(actorName))
      await withTimeout(createTask({ title, description: '', workstreamId: wsId, priority: 'media', status: statusId, assignedTo: actorUserId ? [actorUserId] : [], startDate: null, endDate: null, dueDate: null }, actorName, actorUserId))
    } catch (e) {
      showToast(`No se pudo crear: ${e.message}`)
    }
  }
  const columnRefs = useRef({})
  const boardRef = useRef(null)
  const [maxH, setMaxH] = useState(null)
  // Cada columna llega hasta el borde de la pantalla y se desplaza por dentro, con su encabezado siempre a la vista.
  useLayoutEffect(() => {
    if (phone) return
    const measure = () => {
      const el = boardRef.current
      const main = el?.closest('main')
      if (!el || !main) return
      const top = el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop
      setMaxH(Math.max(360, main.clientHeight - top - 28))
    }
    measure()
    const t = setTimeout(measure, 350)
    window.addEventListener('resize', measure)
    return () => { clearTimeout(t); window.removeEventListener('resize', measure) }
  }, [phone])

  const registerRef = useCallback((statusId, el) => {
    columnRefs.current[statusId] = el
  }, [])

  const resolveDropColumn = useCallback((x, y) => {
    for (const statusId of Object.keys(columnRefs.current)) {
      const el = columnRefs.current[statusId]
      if (!el) continue
      const rect = el.getBoundingClientRect()
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return statusId
    }
    return null
  }, [])

  // Soltar una tarjeta: cambia de columna si hace falta y se coloca justo donde la soltaste (como Trello).
  const dropTask = useCallback((task, point) => {
    const targetStatus = resolveDropColumn(point.x, point.y)
    if (!targetStatus) return
    const colEl = columnRefs.current[targetStatus]
    const cards = [...(colEl?.querySelectorAll('[data-kcard]') || [])].filter((el) => el.getAttribute('data-kcard') !== task.id)
    let index = 0
    for (const el of cards) {
      const r = el.getBoundingClientRect()
      if (point.y > r.top + r.height / 2) index++
    }
    const inColumn = sortColumn(tasks.filter((t) => t.status === targetStatus && t.id !== task.id), targetStatus)
    if (targetStatus !== 'completado') {
      const list = [...inColumn]
      list.splice(Math.min(index, list.length), 0, task)
      // Si no se movió de lugar ni de columna, no hay nada que escribir.
      if (targetStatus === task.status && list.every((t, i) => t.id === sortColumn(tasks.filter((x) => x.status === targetStatus), targetStatus)[i]?.id)) return
      list.forEach((t, i) => { if (t.kanbanOrder !== (i + 1) * 1000) updateTask(t.id, { kanbanOrder: (i + 1) * 1000 }).catch(() => {}) })
    }
    if (targetStatus !== task.status) applyTaskUpdate(task, { status: targetStatus }, actorUserId, actorName)
  }, [tasks, resolveDropColumn, actorUserId, actorName])

  const byStatus = STATUSES.map((status) => ({
    status,
    items: tasks.filter((t) => t.status === status.id),
  }))

  // Teléfono: un tablero de columnas que se deslizan de lado no es de app. Aquí,
  // un filtro por estado y la lista de tarjetas de esa columna.
  if (phone) {
    const current = byStatus.find((b) => b.status.id === phoneStatus) || byStatus[0]
    return (
      <div className="flex flex-col gap-3">
        <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]">
          <div className="flex gap-2">
            {byStatus.map(({ status, items }) => (
              <button key={status.id} type="button" onClick={() => setPhoneStatus(status.id)} className="flex flex-shrink-0 items-center gap-2 rounded-full px-4 py-2 text-[13.5px] font-medium" style={{ background: current.status.id === status.id ? 'rgba(255,255,255,0.14)' : '#1C1C1E', color: current.status.id === status.id ? '#F5F5F5' : '#9A9A9A' }}>
                <span className="h-2 w-2 rounded-full" style={{ background: status.color }} />
                {status.label} {items.length}
              </button>
            ))}
          </div>
        </div>
        {current.items.length === 0 ? (
          <p className="rounded-[22px] bg-[#1C1C1E] px-5 py-8 text-center text-[14px] text-[#8E8E93]">Nada en «{current.status.label}».</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {current.items.map((t) => (
              <PhoneTaskCard key={t.id} workstreams={Object.values(workstreamById)} actorUserId={actorUserId} task={t} workstream={workstreamById[t.workstreamId]} userById={userById} actorName={actorName} onOpen={onOpenTask} />
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div ref={boardRef} className="flex gap-4 overflow-x-auto pb-4">
      {byStatus.map(({ status, items }) => (
        <KanbanColumn
          key={status.id}
          status={status}
          tasks={items}
          workstreamById={workstreamById}
          userById={userById}
          registerRef={registerRef}
          onOpenTask={onOpenTask}
          onDropTask={dropTask}
          actorUserId={actorUserId}
          actorName={actorName}
          maxHeight={maxH}
          onCreate={createInColumn}
          wip={wip}
          onWip={changeWip}
        />
      ))}
    </div>
  )
}
