import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import usePhone from '../../hooks/usePhone'
import PhoneTaskCard from './PhoneTaskCard'
import { motion } from 'framer-motion'
import { applyTaskUpdate } from '../../lib/firestore'
import { STATUSES, priorityMeta } from '../../lib/workspace'
import AvatarStack from './AvatarStack'
import TaskContextMenu from './TaskContextMenu'

function formatDueDate(task) {
  const due = task.dueDate?.toDate?.()
  if (!due) return null
  return due.toLocaleDateString('es', { day: 'numeric', month: 'short' })
}

function TaskCard({ task, workstream, workstreams = [], userById, onOpen, resolveDropColumn, actorUserId, actorName }) {
  const [menu, setMenu] = useState(null)
  const didDragRef = useRef(false)
  const subs = task.subtasks || []
  const priority = priorityMeta(task.priority)
  const accent = workstream?.kind === 'intervencion' ? '#1E5FAD' : '#B8860B'
  const dueLabel = formatDueDate(task)

  return (
    <>
    <motion.div
      layout
      layoutId={task.id}
      drag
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
        const targetStatus = resolveDropColumn(info.point.x, info.point.y)
        if (targetStatus && targetStatus !== task.status) applyTaskUpdate(task, { status: targetStatus }, actorUserId, actorName)
      }}
      onClick={(e) => { if (didDragRef.current) return; onOpen(task, null, e.currentTarget.getBoundingClientRect()) }}
      onContextMenu={(e) => {
        e.preventDefault()
        setMenu({ x: e.clientX, y: e.clientY })
      }}
      className="relative cursor-pointer rounded-[16px] bg-[#232326] p-4 transition-colors duration-150 hover:bg-[#2A2A2E]"
    >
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
          {dueLabel && <span className="text-[12.5px] text-[#8E8E93]">{dueLabel}</span>}
          {subs.length > 0 && <span className="text-[12.5px] text-[#8E8E93]" title="Subtareas completadas">☑ {subs.filter((s) => s.done).length}/{subs.length}</span>}
          {task.commentCount > 0 && <span className="text-[12.5px] text-[#8E8E93]" title="Actualizaciones">💬 {task.commentCount}</span>}
        </div>
        <AvatarStack userIds={task.assignedTo || []} userById={userById} pendingIds={task.pendingConfirmations || []} size={20} />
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

function KanbanColumn({ status, tasks, workstreamById, userById, registerRef, onOpenTask, resolveDropColumn, actorUserId, actorName, maxHeight }) {
  const ref = useRef(null)
  const [showAll, setShowAll] = useState(false)
  // «Completado» crece sin parar: se muestran las más recientes y el resto queda a un clic.
  const isDone = status.id === 'completado'
  const ordered = isDone
    ? [...tasks].sort((a, b) => (b.completedAt?.toMillis?.() || 0) - (a.completedAt?.toMillis?.() || 0))
    : tasks
  const shown = isDone && !showAll ? ordered.slice(0, DONE_VISIBLE) : ordered
  const hidden = ordered.length - shown.length
  return (
    <div
      ref={(el) => {
        ref.current = el
        registerRef(status.id, el)
      }}
      className="flex w-[300px] flex-shrink-0 flex-col rounded-[22px] bg-white/[0.035] p-3.5"
      style={maxHeight ? { maxHeight } : undefined}
    >
      <div className="mb-3 flex flex-shrink-0 items-center gap-2.5 px-2 pt-1">
        <span className="h-2 w-2 rounded-full" style={{ background: status.color }} />
        <span className="flex-1 text-[14.5px] font-semibold text-[#F5F5F5]">{status.label}</span>
        <span className="text-[13px] tabular-nums text-[#8E8E93]">{tasks.length}</span>
      </div>
      <div className="ador-kcol-scroll -mx-1 min-h-0 flex-1 overflow-y-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div className="ador-kcol-inner flex flex-col gap-2.5">
        {tasks.length === 0 ? (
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
              resolveDropColumn={resolveDropColumn}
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
              <button key={status.id} type="button" onClick={() => setPhoneStatus(status.id)} className="flex flex-shrink-0 items-center gap-2 rounded-full px-4 py-2 text-[13.5px] font-medium" style={{ background: current.status.id === status.id ? '#F5F5F5' : '#1C1C1E', color: current.status.id === status.id ? '#0A0A0A' : '#9A9A9A' }}>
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
          resolveDropColumn={resolveDropColumn}
          actorUserId={actorUserId}
          actorName={actorName}
          maxHeight={maxH}
        />
      ))}
    </div>
  )
}
