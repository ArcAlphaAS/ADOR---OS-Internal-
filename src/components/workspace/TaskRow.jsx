import { useFlashOnChange } from '../../hooks/useFlashOnChange'
import { useState } from 'react'
import usePhone from '../../hooks/usePhone'
import PhoneTaskCard from './PhoneTaskCard'
import { motion, AnimatePresence } from 'framer-motion'
import { toggleTaskComplete, applyTaskUpdate } from '../../lib/firestore'
import { PRIORITIES, STATUSES, priorityMeta, statusMeta, isOverdue, isDueToday, TASK_ROW_GRID, withTimeout, isDoneFor } from '../../lib/workspace'
import { useToast } from '../../hooks/useToast'
import { PillCell, DueDateCell, TimelineCell, AssigneeCell } from './TaskCells'
import { TaskTitleCell, SubtasksBlock } from './TaskChrome'
import TaskContextMenu from './TaskContextMenu'
import { CheckCircleIcon } from '../icons'

export default function TaskRow({ task, userById, users, workstreams = [], onOpen, actorUserId, actorName, selectMode = false, selected = false, onSelect }) {
  const flash = useFlashOnChange(`${task.status}|${task.title}|${task.priority}|${task.dueDate?.seconds ?? task.dueDate ?? ''}|${(task.assignedTo || []).join()}|${(task.subtasks || []).filter((x) => x.done).length}`, task.updatedBy)
  const completed = isDoneFor(task, actorUserId)
  const phone = usePhone()
  const showToast = useToast()
  const [expanded, setExpanded] = useState(false)
  const [menu, setMenu] = useState(null) // right-click position
  const [subFocus, setSubFocus] = useState(0)

  // Every inline cell edit routes through here so a failed write (most
  // commonly: Firestore rules don't yet cover this collection for this
  // account, or the signed-in user isn't in allowedEmails) surfaces as a
  // visible toast instead of silently doing nothing — which otherwise looks
  // indistinguishable from the click not having worked at all. applyTaskUpdate
  // also leaves an activity-log entry, so every edit surface writes the same
  // trail (see Historial in the Task Detail Panel).
  const applyUpdate = (data) => {
    withTimeout(applyTaskUpdate(task, data, actorUserId, actorName)).catch((error) => showToast(`No se pudo guardar: ${error.message}`))
  }

  if (phone) return <PhoneTaskCard workstreams={workstreams} actorUserId={actorUserId} task={task} workstream={workstreams.find((w) => w.id === task.workstreamId)} userById={userById} actorName={actorName} onOpen={onOpen} />

  return (
    <div>
    <div
      data-task-row=""
      data-flash={flash ? '' : undefined}
      data-task-id={task.id}
      onClickCapture={(e) => {
        // ⌘/Ctrl+clic selecciona esta fila (entra solo al modo selección); Shift+clic selecciona el rango.
        if (!onSelect || !(e.metaKey || e.ctrlKey || e.shiftKey) || e.target.closest?.('input,textarea')) return
        e.preventDefault()
        e.stopPropagation()
        onSelect(task.id, { enter: true, range: e.shiftKey })
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        setMenu({ x: e.clientX, y: e.clientY })
      }}
      className={`grid items-center gap-3 rounded-xl px-2 py-3 transition-colors duration-150 hover:bg-white/[0.04] ${selected ? 'bg-[#B8860B]/10' : ''}`}
      style={{ gridTemplateColumns: TASK_ROW_GRID }}
    >
      {/* The completion "pop" (spring scale-in on the checkmark, a tactile
          scale-down on tap) is the single most recognizable Reminders/Things 3
          signature — checking something off should feel like a small,
          satisfying physical event, not just a color swap. */}
      {selectMode ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onSelect?.(task.id)
          }}
          className="flex h-[17px] w-[17px] items-center justify-center rounded-[5px] border text-[11px] leading-none"
          style={{ borderColor: selected ? '#E8C15A' : '#666666', background: selected ? '#E8C15A' : 'transparent', color: '#1C1A16' }}
        >
          {selected ? '✓' : ''}
        </button>
      ) : (
      <motion.button
        type="button"
        whileTap={{ scale: 0.82 }}
        onClick={(e) => {
          e.stopPropagation()
          withTimeout(toggleTaskComplete(task, actorName)).catch((error) => showToast(`No se pudo actualizar: ${error.message}`))
        }}
        className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full"
        style={{ color: completed ? '#4CAF50' : '#444444' }}
      >
        <AnimatePresence mode="wait" initial={false}>
          {completed ? (
            <motion.span
              key="done"
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.4, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 500, damping: 22 }}
              className="flex items-center justify-center"
            >
              <CheckCircleIcon size={18} className="ador-check-draw" />
            </motion.span>
          ) : (
            <motion.span
              key="empty"
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.4, opacity: 0 }}
              transition={{ duration: 0.12 }}
              className="h-[15px] w-[15px] rounded-full border"
              style={{ borderColor: '#444444' }}
            />
          )}
        </AnimatePresence>
      </motion.button>
      )}

      <TaskTitleCell task={task} completed={completed} expanded={expanded} onToggleExpand={() => setExpanded((v) => !v)} onOpen={onOpen} />

      <AssigneeCell
        assignedTo={task.assignedTo || []}
        userById={userById}
        users={users}
        pendingIds={task.pendingConfirmations || []}
        onChange={(next) => applyUpdate({ assignedTo: next })}
      />

      <PillCell
        options={PRIORITIES}
        value={task.priority}
        meta={task.priority ? priorityMeta(task.priority) : null}
        emptyLabel="Prioridad"
        onChange={(id) => applyUpdate({ priority: id })}
      />

      <DueDateCell dueDate={task.dueDate?.toDate?.() || null} overdue={isOverdue(task)} dueToday={isDueToday(task)} onChange={(date) => applyUpdate({ dueDate: date })} />

      <TimelineCell
        startDate={task.startDate?.toDate?.() || null}
        endDate={task.endDate?.toDate?.() || (task.startDate ? task.dueDate?.toDate?.() || null : null)}
        onChangeStart={(date) => applyUpdate({ startDate: date })}
        onChangeEnd={(date) => applyUpdate({ endDate: date })}
      />

      <PillCell
        options={STATUSES}
        value={task.status}
        meta={statusMeta(task.status)}
        tint
        onChange={(id) => applyUpdate({ status: id })}
      />
    </div>
    {expanded && <SubtasksBlock task={task} focusKey={subFocus} usersProp={users?.length ? users : null} />}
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
        onAddSubtask={() => {
          setExpanded(true)
          setSubFocus((n) => n + 1)
        }}
      />
    )}
    </div>
  )
}
