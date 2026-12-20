import { notifyFail } from '../../lib/notifyFail'
import { pasteLinkOverSelection } from '../../lib/pasteHelpers'
import { LinkCardsOf } from '../common/LinkCards'
import BellToggle from '../common/BellToggle'
import { setTaskFollowing } from '../../lib/firestore'
import { registerUndo } from '../../lib/undo'
import { restoreTask } from '../../lib/firestore'
import { shareLink } from '../../lib/share'
import { useEffect, useId, useRef, useState } from 'react'
import usePhone from '../../hooks/usePhone'
import { useSheetDrag } from '../../hooks/useSheetDrag'
import { PhoneChips, StatusSheet, PrioritySheet, AssigneeSheet, DateSheet, RecurrenceSheet, MoreRows, TimelineSheet, EstimateSheet, BlockersSheet, OptionSheet, summaryOf } from './TaskPhoneParts'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import NudgeChooser, { nudgeCandidates } from './NudgeChooser'
import { applyTaskUpdate, nudgeTask, deleteTask, subscribeTaskHistory, subscribeObjetivos, subscribeTaskViewers, pingTaskViewing, clearTaskViewing } from '../../lib/firestore'
import { STATUSES, PRIORITIES, RECURRENCES, statusMeta, REMIND_OPTIONS, remindDate, remindLabel, activeAssignees, ownerOf } from '../../lib/workspace'
import TaskComments from './TaskComments'
import { SubtasksBlock } from './TaskChrome'
import { AssigneeCell } from './TaskCells'
import Avatar from '../shell/Avatar'
import { quarterKey } from '../../lib/finance'
import { CloseIcon, CheckCircleIcon, FlagIcon, UsersIcon, CalendarIcon, TimelineIcon, TargetIcon, ClockIcon, ContactsIcon, ForwardIcon, LockIcon, MoreIcon, ChevronDownIcon, BellIcon } from '../icons'
import { SHEET, swipeToClose } from '../../lib/motion'
import { useToast } from '../../hooks/useToast'
import { haptic } from '../../lib/haptics'
import Select from '../common/Select'

function formatHistoryDate(value) {
  const date = value?.toDate?.()
  if (!date) return ''
  return date.toLocaleDateString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

const startOfToday = () => {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}
const atMidnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const plusDays = (n) => {
  const d = startOfToday()
  d.setDate(d.getDate() + n)
  return d
}
const nextMonday = () => {
  const d = plusDays(1)
  while (d.getDay() !== 1) d.setDate(d.getDate() + 1)
  return d
}

// "mañana", "vencida hace 2 días"… next to the raw date, so it reads at a glance.
function relativeDue(due, completed) {
  if (!due) return null
  const days = Math.round((atMidnight(due) - startOfToday()) / 86400000)
  if (days === 0) return { text: 'hoy', color: completed ? '#777777' : '#FFC107' }
  if (days === 1) return { text: 'mañana', color: '#9A9A9A' }
  if (days === -1) return { text: completed ? 'ayer' : 'venció ayer', color: completed ? '#777777' : '#EF5350' }
  if (days > 1) return { text: `en ${days} días`, color: '#9A9A9A' }
  return { text: completed ? `hace ${-days} días` : `vencida hace ${-days} días`, color: completed ? '#777777' : '#EF5350' }
}

// Estado / Prioridad as one segmented control: every option visible, the active one raised on a pill that slides to it (a spring, as in
// iOS) and marked by its colour as a dot — colour is a signal, not a fill.
function Chips({ options, value, onChange, label }) {
  const id = useId()
  return (
    <div role="radiogroup" aria-label={label} className={`relative w-full min-w-0 overflow-hidden rounded-[12px] bg-white/[0.06] p-[3px] ${options.length > 3 ? 'grid grid-cols-2 gap-[2px]' : 'flex'}`}>
      {options.map((opt) => {
        const active = value === opt.id
        const color = opt.color === '#444444' ? '#9A9A9A' : opt.color
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.id)}
            className="relative flex min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[9px] px-2 py-[7px] text-[12px] max-md:text-[11.5px] font-medium transition-colors duration-150 hover:text-[#F5F5F5]"
            style={{ color: active ? '#F5F5F5' : '#8A8A8A' }}
          >
            {active && <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-[9px] bg-white/[0.13] shadow-[0_1px_2px_rgba(0,0,0,0.45)]" transition={{ type: 'spring', stiffness: 500, damping: 34 }} />}
            {active && <span className="relative h-1.5 w-1.5 flex-shrink-0 rounded-full" style={{ background: color }} />}
            <span className="relative truncate">{opt.label}</span>
          </button>
        )
      })}
    </div>
  )
}

// One property row, Linear/Notion style: icon + label on the left, the
// control on the right. Hints live in the tooltip instead of long captions.
function Prop({ icon: Icon, label, hint, children, full = false }) {
  return (
    <div className={`${full ? 'is-full ' : ''}ador-prop grid grid-cols-[104px_1fr] items-start gap-3 border-t border-white/[0.06] px-4 py-2.5 first:border-t-0`} title={hint}>
      <span className="flex items-center gap-2.5 pt-1.5 text-[12.5px] text-[#9A9A9A]">
        <Icon size={14} />
        {label}
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

const fieldClass = 'rounded-lg border border-transparent bg-transparent px-2.5 py-1.5 text-[13px] text-[#F5F5F5] outline-none transition-colors hover:bg-white/[0.05] focus:border-white/[0.18] focus:bg-white/[0.05]'
const dateClass = `w-[142px] max-md:w-auto max-md:min-w-0 max-md:flex-1 tabular-nums ${fieldClass}`

const TABS = [
  { id: 'details', label: 'Detalles' },
  { id: 'updates', label: 'Actualizaciones' },
  { id: 'activity', label: 'Actividad' },
]

export default function TaskDetailPanel({ task, workstream, users, userById, actorUserId, actorName, onClose: onCloseRaw, originRect, initialSection, allTasks = [], siblings = [], onSwitch, onNavigate }) {
  const showToast = useToast()
  const descRef = useRef(null)
  const titleRef = useRef(null)
  const lastTitle = useRef(null)
  const lastDesc = useRef(null)
  const keyRef = useRef({})
  const [title, setTitle] = useState(task?.title || '')
  const [tab, setTab] = useState(initialSection === 'comments' ? 'updates' : 'details')
  // Escritorio: las actualizaciones están en la misma hoja; si se abre desde la burbuja de comentarios, se baja hasta ellas.
  useEffect(() => {
    if (initialSection === 'comments') setTimeout(() => document.getElementById('task-updates')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 350)
  }, [task?.id, initialSection])
  const [menuOpen, setMenuOpen] = useState(false)
  const [nudgeOpen, setNudgeOpen] = useState(false)
  // Una sola persona: se envía directo. Varias: se abre la lista para elegir a quién.
  const sendNudge = (fromMenu) => {
    if (fromMenu) setMenuOpen(false)
    const people = nudgeCandidates(task, actorUserId)
    if (people.length > 1) return setNudgeOpen((v) => !v || fromMenu)
    nudgeTask(task, people, null, { uid: actorUserId })
      .then(() => showToast(`Recordatorio enviado a ${(userById[people[0]]?.displayName || 'esa persona').split(' ')[0]}.`))
      .catch((e) => showToast(e.message))
  }
  const [statusOpen, setStatusOpen] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [history, setHistory] = useState([])
  const [objetivos, setObjetivos] = useState([])
  const [viewers, setViewers] = useState({})
  // Teléfono: el panel es una hoja que sube desde abajo (se arrastra hacia abajo para cerrar), con
  // píldoras arriba, hojas de opciones, "Más detalles" plegado y una barra de acción abajo.
  const phone = usePhone()
  const closeRef = useRef(null)
  const sheet = useSheetDrag(() => closeRef.current?.(), phone)
  const [picker, setPicker] = useState(null)
  const [moreOpen, setMoreOpen] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (!task?.id) return
    return subscribeTaskHistory(task.id, setHistory)
  }, [task?.id])

  useEffect(() => subscribeObjetivos(setObjetivos), [])
  const currentQuarterObjetivos = objetivos.filter((o) => o.quarter === quarterKey())

  // Switching to another task (← → or the arrows) reuses this panel: reset
  // what's local to one task.
  useEffect(() => {
    setTitle(task?.title || '')
    lastTitle.current = null
    lastDesc.current = null
    setTab(initialSection === 'comments' ? 'updates' : 'details')
    setMenuOpen(false)
    setStatusOpen(false)
    setConfirmingDelete(false)
    setPicker(null)
    setMoreOpen(false)
    setDone(false)
  }, [task?.id, initialSection])

  // Auto-grow title and description.
  useEffect(() => {
    for (const el of [titleRef.current, descRef.current]) {
      if (el) {
        el.style.height = 'auto'
        el.style.height = `${el.scrollHeight}px`
      }
    }
  }, [title, task?.id, tab])

  // Sin «X está viendo esta tarea»: ADOR OS no publica quién abrió qué.
  const real = actorUserId && actorUserId !== 'preview'
  const othersViewing = []

  // Tareas previas (dependencias). Un ciclo (A espera a B y B a A) no se permite:
  // se ofrecen solo las que no dependen, ni siquiera de lejos, de esta.
  const byId = Object.fromEntries(allTasks.map((t) => [t.id, t]))
  const dependsOn = (fromId, targetId, seen = new Set()) => {
    if (seen.has(fromId)) return false
    seen.add(fromId)
    return (byId[fromId]?.blockedBy || []).some((id) => id === targetId || dependsOn(id, targetId, seen))
  }
  const blockers = (task?.blockedBy || []).map((id) => byId[id]).filter(Boolean)
  const blockerOptions = task
    ? allTasks.filter((t) => t.id !== task.id && t.workstreamId === task.workstreamId && !(task.blockedBy || []).includes(t.id) && !dependsOn(t.id, task.id))
    : []

  // Keyboard: Esc (first leaves the field you're typing in, then closes),
  // ⌘/Ctrl+Enter saves and closes, ← → (or k j) move through the list.
  useEffect(() => {
    const onKey = (e) => {
      const k = keyRef.current
      const tag = e.target?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable
      if (e.key === 'Escape') {
        if (typing) e.target.blur()
        else k.close?.()
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault()
        k.close?.()
      } else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === 'ArrowRight' || e.key === 'j') k.go?.(1)
        else if (e.key === 'ArrowLeft' || e.key === 'k') k.go?.(-1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!task) return null

  const dueDate = task.dueDate?.toDate?.() || null
  const dueValue = dueDate ? dueDate.toISOString().slice(0, 10) : ''
  const startValue = task.startDate?.toDate?.() ? task.startDate.toDate().toISOString().slice(0, 10) : ''
  const endValue = (task.endDate?.toDate?.() || (task.startDate ? task.dueDate?.toDate?.() : null))?.toISOString?.().slice(0, 10) || ''
  const assignedTo = task.assignedTo || []
  const completed = task.status === 'completado'
  const status = statusMeta(task.status)
  const statusColor = status.color === '#444444' ? '#7A7A7A' : status.color
  const rel = relativeDue(dueDate, completed)
  const subs = task.subtasks || []
  const subsDone = subs.filter((x) => x.done).length
  const accent = workstream?.kind === 'intervencion' ? '#1E5FAD' : '#B8860B'
  const index = siblings.findIndex((t) => t.id === task.id)

  const applyUpdate = (data) => applyTaskUpdate(task, data, actorUserId, actorName)

  // Refs remember what was just written: the blur and the close both call
  // these, and `task` only catches up a moment later — without them a title
  // typed then closed would be saved (and logged) twice.
  const saveTitle = () => {
    const t = title.trim()
    if (t && t !== task.title && t !== lastTitle.current) {
      lastTitle.current = t
      applyUpdate({ title: t })
    }
  }
  const saveDescription = (value) => {
    const v = value.trim()
    if (v !== (task.description || '') && v !== lastDesc.current) {
      lastDesc.current = v
      applyUpdate({ description: v })
    }
  }
  const flush = () => {
    saveTitle()
    if (descRef.current) saveDescription(descRef.current.value)
  }

  // Cerrar (X, fuera del panel, deslizar, Esc) guarda antes lo que se estaba
  // escribiendo: el blur del campo no siempre alcanza a correr antes de que el
  // panel se desmonte.
  const onClose = () => {
    flush()
    onCloseRaw()
  }
  closeRef.current = onClose
  const go = (delta) => {
    if (!onSwitch || index === -1) return
    const target = siblings[index + delta]
    if (!target) return
    flush()
    onSwitch(target.id)
  }
  keyRef.current = { close: onClose, go }

  const handleDelete = () => {
    if (!confirmingDelete) {
      setConfirmingDelete(true)
      return
    }
    const snapshot = task
    deleteTask(task.id).then(() => registerUndo('Tarea eliminada', () => restoreTask(snapshot)))
    onCloseRaw()
  }
  const copyLink = () => {
    setMenuOpen(false)
    navigator.clipboard.writeText(`${window.location.origin}/?open=workspace&task=${task.id}`).then(() => showToast('Enlace copiado.')).catch(notifyFail)
  }
  const setDue = (date) => applyUpdate({ dueDate: date })

  // Teléfono: el panel crece desde la tarjeta que tocaste hasta llenar la pantalla (y se
  // encoge de vuelta al cerrar). Sin tarjeta de origen, entra desde el lado como siempre.
  const finalW = Math.min(540, typeof window !== 'undefined' ? window.innerWidth : 540)
  const origin = originRect && typeof window !== 'undefined'
    ? { x: originRect.left - (window.innerWidth - finalW), y: originRect.top, scaleX: Math.max(0.2, originRect.width / finalW), scaleY: Math.max(0.05, originRect.height / window.innerHeight) }
    : null

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="task-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50"
        onClick={onClose}
      >
        {/* Al arrastrar la hoja hacia abajo, el fondo se aclara (solo en teléfono). */}
        <motion.div className="absolute inset-0 bg-black/40 backdrop-blur-[6px]" style={phone ? { opacity: sheet.backdrop } : undefined} />
      </motion.div>
      <motion.div
        key="task-panel"
        initial={phone ? { y: '100%' } : { opacity: 0, scale: 0.965, y: 14 }}
        animate={phone ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
        exit={phone ? { y: '100%' } : { opacity: 0, scale: 0.975, y: 8 }}
        transition={SHEET}
        className="fixed z-50 max-md:inset-x-0 max-md:bottom-0 max-md:top-[calc(env(safe-area-inset-top)+10px)] max-md:h-auto max-md:w-full md:inset-0 md:m-auto md:h-[min(88vh,860px)] md:w-[min(1180px,94vw)] md:rounded-[28px]"
        style={{ boxShadow: '0 40px 120px -20px rgba(0,0,0,0.85), 0 0 0 1px rgba(244,238,226,0.06)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <motion.div ref={sheet.sheetRef} data-sheet-managed style={{ y: sheet.y }} className="h-full">
        <div ref={sheet.scrollRef} className="ador-modal-surface ador-grain flex h-full flex-col overflow-y-auto border-l border-white/[0.06] max-md:rounded-t-[28px] max-md:border-l-0 max-md:border-t max-md:border-white/[0.08] md:rounded-[26px] md:border md:border-white/[0.09]">
          {/* Sticky header: where this task lives, who else is looking, ‹ ›
              through the list, the ⋯ menu and close. */}
          <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-[#0C0C0C]/90 px-6 py-3 backdrop-blur-md max-md:px-2 max-md:pb-1 max-md:pt-[18px]">
            <span className="pointer-events-none absolute left-1/2 top-2 h-[5px] w-10 -translate-x-1/2 rounded-full bg-white/[0.22] md:hidden" aria-hidden />
            <button type="button" onClick={onClose} aria-label="Cerrar" className="flex min-h-[44px] items-center rounded-full px-3 text-[17px] text-[#F4EEE2] active:opacity-60 md:hidden">
              Cerrar
            </button>
            <span className="flex min-w-0 items-center gap-2 text-[12px] text-[#9A9A9A] max-md:hidden">
              <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ background: accent }} />
              <span className="truncate">{workstream?.name || 'Sin proyecto'}</span>
              <span className="hidden flex-shrink-0 text-[#8A8A8A] sm:inline">· {workstream?.kind === 'intervencion' ? 'Intervención' : 'Proyecto'}</span>
            </span>
            <div className="relative flex flex-shrink-0 items-center gap-1">
              {real && (
                <button
                  type="button"
                  aria-pressed={(task.followers || []).includes(actorUserId)}
                  aria-label="Seguir esta tarea"
                  onClick={() => setTaskFollowing(task.id, actorUserId, !(task.followers || []).includes(actorUserId)).catch(notifyFail)}
                  className="flex h-11 w-11 items-center justify-center rounded-full active:opacity-60 md:hidden"
                  style={{ color: (task.followers || []).includes(actorUserId) ? '#F4EEE2' : '#9A9A9A', background: (task.followers || []).includes(actorUserId) ? 'rgba(244,238,226,0.14)' : 'transparent' }}
                >
                  <BellIcon size={20} />
                </button>
              )}
              {real && (
                <span className="mr-1 max-md:hidden">
                  <BellToggle size="sm" radius={18} waves badge={false} pressed={(task.followers || []).includes(actorUserId)} offLabel="Seguir" onLabel="Siguiendo" label="Seguir esta tarea" onChange={(v) => setTaskFollowing(task.id, actorUserId, v).catch(notifyFail)} />
                </span>
              )}
              {othersViewing.length > 0 && (
                <span className="mr-1 flex items-center gap-1.5 rounded-full bg-white/[0.06] py-0.5 pl-0.5 pr-2.5 text-[11px] text-[#BBBBBB]" title={`${othersViewing.map((v) => v.name).join(', ')} ${othersViewing.length > 1 ? 'están viendo' : 'está viendo'} esta tarea`}>
                  <span className="flex -space-x-1.5">
                    {othersViewing.slice(0, 3).map((v) => (
                      <Avatar key={v.uid} photoURL={userById[v.uid]?.photoDataUrl} displayName={v.name} size={20} />
                    ))}
                  </span>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#4CAF50]" style={{ animation: 'ador-pulse 2s ease-in-out infinite' }} />
                  viendo
                </span>
              )}
              {siblings.length > 1 && index !== -1 && (
                <span className="mr-1 flex items-center gap-0.5 text-[11px] text-[#8A8A8A]">
                  <button type="button" onClick={() => go(-1)} disabled={index === 0} title="Tarea anterior (←)" className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/[0.08] hover:text-[#F5F5F5] disabled:opacity-30">
                    <span className="rotate-90"><ChevronDownIcon size={13} /></span>
                  </button>
                  <span className="tabular-nums">{index + 1}/{siblings.length}</span>
                  <button type="button" onClick={() => go(1)} disabled={index === siblings.length - 1} title="Tarea siguiente (→)" className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/[0.08] hover:text-[#F5F5F5] disabled:opacity-30">
                    <span className="-rotate-90"><ChevronDownIcon size={13} /></span>
                  </button>
                </span>
              )}
              <button type="button" onClick={() => setMenuOpen((v) => !v)} className="flex h-8 w-8 items-center justify-center rounded-full text-[#888888] transition-colors hover:bg-white/[0.08] hover:text-[#F5F5F5] max-md:h-11 max-md:w-11 max-md:text-[#CFCFCF]" title="Más opciones">
                <MoreIcon size={16} />
              </button>
              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                  <div className="ador-glass absolute right-0 top-full z-20 mt-1 w-[200px] rounded-xl p-1.5">
                    <button type="button" onClick={copyLink} className="w-full rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#E8E8E8] hover:bg-white/[0.07]">
                      Copiar enlace
                    </button>
                    {task.status !== 'completado' && nudgeCandidates(task, actorUserId).length > 0 && (
                      <button type="button" onClick={() => sendNudge(true)} className="w-full rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#E8E8E8] hover:bg-white/[0.07]">
                        Enviar recordatorio
                      </button>
                    )}
                    {typeof navigator !== 'undefined' && navigator.share && (
                      <button type="button" onClick={() => { setMenuOpen(false); shareLink({ title: task.title, text: 'Tarea en ADOR OS', path: `/?open=workspace&task=${task.id}` }, showToast) }} className="w-full rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#E8E8E8] hover:bg-white/[0.07]">
                        Compartir…
                      </button>
                    )}
                    <button type="button" onClick={handleDelete} className="w-full rounded-lg px-2.5 py-1.5 text-left text-[12.5px] hover:bg-white/[0.07]" style={{ color: '#EF5350' }}>
                      {confirmingDelete ? 'Pulsa otra vez para confirmar' : 'Eliminar tarea'}
                    </button>
                    <p className="px-2.5 pb-1 pt-2 text-[10.5px] leading-snug text-[#8A8A8A]">Atajos: Esc cierra · ⌘↵ guarda y cierra · ← → cambian de tarea</p>
                  </div>
                </>
              )}
              <button type="button" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full text-[#888888] transition-colors hover:bg-white/[0.08] hover:text-[#F5F5F5] max-md:hidden" title="Cerrar (Esc)">
                <CloseIcon size={14} />
              </button>
            </div>
          </div>

          <div className="flex flex-col px-6 pb-10 max-md:px-4 max-md:pb-[calc(40px+var(--sab))] md:grid md:grid-cols-[minmax(0,1fr)_420px] md:content-start md:gap-x-9 md:px-9">
            {/* Teléfono: dónde vive la tarea (en escritorio va en la barra de arriba). */}
            <p className="mb-1 flex items-center gap-2 text-[13px] text-[#9A9A9A] md:hidden">
              <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ background: accent }} />
              <span className="truncate">{workstream?.name || 'Sin proyecto'}</span>
              <span className="flex-shrink-0 text-[#8A8A8A]">· {workstream?.kind === 'intervencion' ? 'Intervención' : 'Proyecto'}</span>
            </p>
            {/* Title. The circle completes/reopens (its ring takes the
                status colour); the chevron opens the full status menu. */}
            <div className="relative flex items-start gap-1 pt-2 md:col-span-2">
              <button
                type="button"
                onClick={() => { if (!completed) haptic('success'); applyUpdate({ status: completed ? 'por_hacer' : 'completado' }) }}
                title={completed ? 'Reabrir' : 'Marcar como completada'}
                className="mt-[7px] flex-shrink-0 transition-transform active:scale-90"
                style={{ color: statusColor }}
              >
                <motion.span key={completed ? 'done' : 'open'} initial={{ scale: completed ? 0.6 : 1 }} animate={{ scale: completed ? [0.6, 1.3, 0.94, 1] : 1 }} transition={{ duration: 0.42, ease: 'easeOut' }} className="relative flex">{completed && <motion.span aria-hidden="true" initial={{ scale: 0.8, opacity: 0.55 }} animate={{ scale: 2.1, opacity: 0 }} transition={{ duration: 0.55, ease: 'easeOut' }} className="pointer-events-none absolute inset-0 rounded-full border-2 border-current" />}{completed ? <CheckCircleIcon size={22} /> : <span className="block h-[19px] w-[19px] rounded-full border-2 border-current" style={task.status === 'en_progreso' ? { background: `${statusColor}55` } : undefined} />}</motion.span>
              </button>
              <button type="button" onClick={() => setStatusOpen((v) => !v)} title={`Estado: ${status.label}`} className="mt-[9px] flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-[#8A8A8A] transition-colors hover:bg-white/[0.08] hover:text-[#F5F5F5]">
                <ChevronDownIcon size={12} />
              </button>
              {statusOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setStatusOpen(false)} />
                  <div className="ador-glass absolute left-0 top-full z-20 mt-1 w-[190px] rounded-xl p-1.5">
                    {STATUSES.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setStatusOpen(false)
                          applyUpdate({ status: s.id })
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#E8E8E8] hover:bg-white/[0.07]"
                      >
                        <span className="h-2 w-2 rounded-full" style={{ background: s.color === '#444444' ? '#7A7A7A' : s.color }} />
                        {s.label}
                        {task.status === s.id && <span className="ml-auto text-[#E8C15A]">✓</span>}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <textarea
                ref={titleRef}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={saveTitle}
                rows={1}
                className="ml-1 min-w-0 flex-1 resize-none overflow-hidden bg-transparent text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] outline-none"
                style={{ color: completed ? '#777777' : '#F5F5F5', textDecoration: completed ? 'line-through' : 'none', transition: 'color 300ms ease' }}
              />
            </div>

            {/* Tabs */}
            <div className="mt-4 flex gap-5 border-b border-white/[0.07] md:hidden">
              {TABS.map((t) => {
                const count = t.id === 'updates' ? task.commentCount || 0 : t.id === 'activity' ? history.length : 0
                const active = tab === t.id
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className="relative -mb-px flex items-center gap-1.5 pb-2.5 text-[13px] font-medium transition-colors"
                    style={{ color: active ? '#F5F5F5' : '#777777' }}
                  >
                    {t.label}
                    {count > 0 && <span className="rounded-full bg-white/[0.08] px-1.5 text-[10.5px] leading-[16px] text-[#BBBBBB]">{count}</span>}
                    {active && <motion.span layoutId="task-tab" className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[#E8C15A]" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                  </button>
                )
              })}
            </div>

            {/* Detalles. En teléfono: píldoras → subtareas → descripción → "Más detalles" (las propiedades que se
                usan poco, plegadas). En escritorio el orden de siempre. */}
            <div className={`${tab === 'details' ? 'block max-md:flex max-md:flex-col' : 'hidden'} md:contents`}>
              {phone && nudgeOpen && <div className="order-[0] mb-2"><NudgeChooser task={task} me={actorUserId} userById={userById} showToast={showToast} onDone={() => setNudgeOpen(false)} /></div>}
              {phone && <div className="order-[0]"><PhoneChips task={task} userById={userById} dueDate={dueDate} rel={rel} open={setPicker} more={() => setMoreOpen(true)} /></div>}
              <div className="max-md:contents md:sticky md:top-2 md:col-start-2 md:row-start-2 md:row-span-6 md:self-start">
              <div className={`ador-props mt-3 rounded-[18px] bg-white/[0.035] max-md:!mx-0 max-md:order-[4] max-md:hidden`}>
                <Prop icon={CheckCircleIcon} label="Estado" full>
                  <Chips label="Estado" options={STATUSES} value={task.status} onChange={(id) => applyUpdate({ status: id })} />
                </Prop>
                <Prop icon={FlagIcon} label="Prioridad">
                  <Chips label="Prioridad" options={PRIORITIES} value={task.priority} onChange={(id) => applyUpdate({ priority: id })} />
                </Prop>
                <Prop icon={UsersIcon} label="Asignado a">
                  <div className="px-1.5 pt-0.5">
                    <AssigneeCell assignedTo={assignedTo} userById={userById} users={users} pendingIds={task.pendingConfirmations || []} onChange={(next) => applyUpdate({ assignedTo: next })} />
                    {task.status !== 'completado' && nudgeCandidates(task, actorUserId).length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => sendNudge(false)}
                          className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-white/[0.07] px-3 py-1 text-[12px] font-medium text-[#C9C9C9] transition-colors hover:bg-white/[0.12] hover:text-[#F5F5F5]"
                          title="Le llega un aviso amable, sin tu nombre. Se puede enviar una vez al día por persona."
                        >
                          Enviar recordatorio
                        </button>
                        {nudgeOpen && !phone && <NudgeChooser task={task} me={actorUserId} userById={userById} showToast={showToast} onDone={() => setNudgeOpen(false)} />}
                      </>
                    )}
                  </div>
                </Prop>
              </div>
              <div className={`ador-props mt-3 rounded-[18px] bg-white/[0.035] max-md:!mx-0 max-md:order-[4] max-md:hidden`}>
                <Prop icon={CalendarIcon} label="Fecha límite" full hint="Es el plazo: decide cuándo aparece en Hoy y cuándo se marca atrasada.">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <input type="date" value={dueValue} onChange={(e) => setDue(e.target.value ? new Date(`${e.target.value}T00:00:00`) : null)} className={dateClass} />
                      {rel && (
                        <span className="whitespace-nowrap text-[12px] font-medium" style={{ color: rel.color }}>
                          {rel.text}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1 px-1 max-md:gap-1.5 max-md:px-0">
                      {[
                        ['Hoy', () => plusDays(0)],
                        ['Mañana', () => plusDays(1)],
                        ['Próx. lunes', nextMonday],
                      ].map(([label, make]) => (
                        <button key={label} type="button" onClick={() => setDue(make())} className="rounded-md bg-white/[0.06] px-2 py-[3px] text-[11.5px] text-[#B0B0B0] transition-colors hover:bg-white/[0.12] hover:text-[#F5F5F5]">
                          {label}
                        </button>
                      ))}
                      {dueDate && (
                        <button type="button" onClick={() => setDue(null)} className="px-1.5 text-[11px] text-[#8A8A8A] hover:text-[#EF5350]">
                          Quitar
                        </button>
                      )}
                    </div>
                  </div>
                </Prop>
              </div>
              {!phone && (
                <>
                  <button
                    type="button"
                    onClick={() => setMoreOpen((v) => !v)}
                    aria-expanded={moreOpen}
                    className="mt-3 flex w-full items-center justify-between rounded-[18px] bg-white/[0.035] px-4 py-3 text-left transition-colors hover:bg-white/[0.06]"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="text-[13px] font-medium text-[#F5F5F5]">Más detalles</span>
                      {!moreOpen && (
                        <span className="mt-0.5 truncate text-[12px] text-[#8E8E93]">
                          {summaryOf({ task, objetivoTitle: currentQuarterObjetivos.find((o) => o.id === task.objetivoId)?.title, blockersCount: blockers.length }) || 'Recordatorio, timeline, objetivo, estimación…'}
                        </span>
                      )}
                    </span>
                    <span className="flex-shrink-0 text-[#8E8E93]" style={{ transform: moreOpen ? 'rotate(180deg)' : 'none', transition: 'transform 300ms cubic-bezier(0.32,0.72,0,1)' }}>⌄</span>
                  </button>
                  <AnimatePresence initial={false}>
                    {moreOpen && (
                      <motion.div key="more-desktop" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 40 }} style={{ overflow: 'hidden' }}>
              <div className={`ador-props mt-3 rounded-[18px] bg-white/[0.035]`}>
                <Prop icon={BellIcon} label="Recordarme" full hint="No cambia cuándo vence: solo cuándo vuelve a salir en «Para retomar» de Mis tareas y en la campana.">
                  <div className="flex flex-wrap items-center gap-1 px-1 max-md:gap-1.5 max-md:px-0">
                    {task.remindAt && <span className="mr-1 text-[12px] font-medium text-[#E8C15A]">{remindLabel(task)}</span>}
                    {REMIND_OPTIONS.map((o) => (
                      <button key={o.days} type="button" onClick={() => applyUpdate({ remindAt: remindDate(o.days) })} className="rounded-md bg-white/[0.06] px-2 py-[3px] text-[11.5px] text-[#B0B0B0] transition-colors hover:bg-white/[0.12] hover:text-[#F5F5F5]">
                        {o.label}
                      </button>
                    ))}
                    <input type="date" value={task.remindAt?.toDate ? task.remindAt.toDate().toISOString().slice(0, 10) : ''} onChange={(e) => applyUpdate({ remindAt: e.target.value ? new Date(`${e.target.value}T00:00:00`) : null })} className={dateClass} aria-label="Fecha del recordatorio" />
                    {task.remindAt && (
                      <button type="button" onClick={() => applyUpdate({ remindAt: null })} className="px-1.5 text-[11px] text-[#8A8A8A] hover:text-[#EF5350]">Quitar</button>
                    )}
                  </div>
                </Prop>
                <Prop icon={TimelineIcon} label="Timeline" full hint="Es el tramo de trabajo: se dibuja como barra en la vista Timeline.">
                  <div className="flex items-center gap-1">
                    <input type="date" value={startValue} onChange={(e) => applyUpdate({ startDate: e.target.value ? new Date(`${e.target.value}T00:00:00`) : null })} className={dateClass} />
                    <span className="text-[#8A8A8A]">→</span>
                    <input type="date" value={endValue} onChange={(e) => applyUpdate({ endDate: e.target.value ? new Date(`${e.target.value}T00:00:00`) : null })} className={dateClass} />
                  </div>
                </Prop>
              </div>
              <div className={`ador-props mt-3 rounded-[18px] bg-white/[0.035] max-md:!mx-0 max-md:order-[4] max-md:hidden`}>
                <Prop icon={TargetIcon} label="Objetivo" hint="Conecta esta tarea al Objetivo del trimestre que está empujando.">
                  <Select value={task.objetivoId || ''} onChange={(e) => applyUpdate({ objetivoId: e.target.value || null })} className={`${fieldClass} max-w-full`} style={task.objetivoId ? undefined : { color: '#8A8A8A' }}>
                    <option value="">Ninguno</option>
                    {currentQuarterObjetivos.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.title}
                      </option>
                    ))}
                  </Select>
                </Prop>
                <Prop icon={ClockIcon} label="Estimación" hint="Horas que tomará. Con esto la carga del equipo se calcula en horas, no solo en número de tareas.">
                  <div className="flex items-center gap-2">
                    <input type="number" min="0" step="0.5" defaultValue={task.estimateHours ?? ''} key={`est-${task.id}`} onBlur={(e) => { const v = e.target.value === '' ? null : Math.max(0, Number(e.target.value)); if (v !== (task.estimateHours ?? null)) applyUpdate({ estimateHours: v }) }} placeholder="—" className={`${fieldClass} w-20`} />
                    <span className="text-[12px] text-[#8A8A8A]">horas</span>
                  </div>
                </Prop>
                {activeAssignees(task).length >= 2 && (
                  <Prop icon={ContactsIcon} label="Responsable" hint="Quien responde por la tarea cuando la trabajan varias personas. Las demás colaboran.">
                    <Select value={ownerOf(task) || ''} onChange={(e) => applyUpdate({ ownerId: e.target.value || null })} className={fieldClass}>
                      {activeAssignees(task).map((u) => (
                        <option key={u} value={u}>{userById[u]?.displayName || userById[u]?.email || u}</option>
                      ))}
                    </Select>
                  </Prop>
                )}
                <Prop icon={ForwardIcon} label="Repetir" hint="Al completarla, se crea sola la siguiente con la fecha límite corrida.">
                  <Select value={task.recurrence || ''} onChange={(e) => applyUpdate({ recurrence: e.target.value || null })} className={fieldClass} style={task.recurrence ? undefined : { color: '#8A8A8A' }}>
                    <option value="">No se repite</option>
                    {RECURRENCES.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </Select>
                </Prop>
                <Prop icon={LockIcon} label="Depende de" full hint="Esta tarea espera a las de aquí. En Timeline se dibuja una flecha, en rojo si empieza antes de que termine la previa.">
                  <div className="flex flex-col gap-1.5">
                    {blockers.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 px-1">
                        {blockers.map((b) => (
                          <span key={b.id} className="flex max-w-full items-center gap-1.5 rounded-full bg-white/[0.07] py-1 pl-2.5 pr-1.5 text-[11.5px]" style={{ color: b.status === 'completado' ? '#4CAF50' : '#DDDDDD' }}>
                            <span className="truncate">{b.title}</span>
                            <button type="button" onClick={() => applyUpdate({ blockedBy: (task.blockedBy || []).filter((x) => x !== b.id) })} className="text-[#888888] hover:text-[#F5F5F5]">
                              <CloseIcon size={10} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <Select value="" onChange={(e) => e.target.value && applyUpdate({ blockedBy: [...(task.blockedBy || []), e.target.value] })} className={`${fieldClass} max-w-full`} style={{ color: '#8A8A8A' }}>
                      <option value="">{blockerOptions.length ? '+ Agregar tarea previa' : 'No hay otras tareas en el proyecto'}</option>
                      {blockerOptions.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.title}
                        </option>
                      ))}
                    </Select>
                  </div>
                </Prop>
              </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </>
              )}

              </div>

              <div className="mt-3 max-md:order-[2] md:col-start-1 md:row-start-2">
                <textarea
                  key={task.id}
                  ref={descRef}
                  defaultValue={task.description || ''}
                  onBlur={(e) => saveDescription(e.target.value)}
                  onPaste={pasteLinkOverSelection}
                  onInput={(e) => {
                    e.target.style.height = 'auto'
                    e.target.style.height = `${e.target.scrollHeight}px`
                  }}
                  rows={3}
                  placeholder="Añade una descripción…"
                  className="w-full resize-none rounded-2xl border border-transparent bg-white/[0.035] px-4 py-3.5 text-[14px] leading-relaxed text-[#E5E5E5] outline-none transition-colors placeholder:text-[#8A8A8A] hover:bg-white/[0.03] focus:border-white/[0.14] focus:bg-white/[0.03]"
                />
                <LinkCardsOf text={task.description} />
              </div>

              <button type="button" onClick={() => setMoreOpen((v) => !v)} aria-expanded={moreOpen} className="order-[3] mt-4 flex items-center justify-between rounded-2xl bg-[#1C1C1E] px-4 py-3.5 text-left text-[16px] text-[#F5F5F5] active:opacity-70 md:hidden">
                <span className="flex min-w-0 flex-col">
                  Más detalles
                  {!moreOpen && summaryOf({ task, objetivoTitle: currentQuarterObjetivos.find((o) => o.id === task.objetivoId)?.title, blockersCount: blockers.length }) && (
                    <span className="mt-0.5 truncate text-[13px] text-[#8E8E93]">{summaryOf({ task, objetivoTitle: currentQuarterObjetivos.find((o) => o.id === task.objetivoId)?.title, blockersCount: blockers.length })}</span>
                  )}
                </span>
                <span className="flex-shrink-0 text-[#8E8E93]" style={{ transform: moreOpen ? 'rotate(180deg)' : 'none', transition: 'transform 300ms cubic-bezier(0.32,0.72,0,1)' }}>⌄</span>
              </button>
              {phone && (
                <AnimatePresence initial={false}>
                  {moreOpen && (
                    <motion.div key="more-rows" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 40 }} className="order-[4] overflow-hidden">
                      <div className="pt-3">
                        <MoreRows task={task} users={users} userById={userById} objetivos={currentQuarterObjetivos} blockerOptions={blockerOptions} blockers={blockers} ownerId={ownerOf(task)} assignees={activeAssignees(task)} applyUpdate={applyUpdate} open={setPicker} />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              )}

              <div className="pt-5 max-md:order-[1] md:col-start-1 md:row-start-3">
                <div className="mb-2 flex items-center gap-3">
                  <span className="text-[13px] font-semibold text-[#F5F5F5]">Subtareas</span>
                  {subs.length > 0 && (
                    <>
                      <span className="text-[12px] text-[#888888]">
                        {subsDone}/{subs.length}
                      </span>
                      <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                        <span className="block h-full rounded-full bg-[#4CAF50] transition-all duration-300" style={{ width: `${(subsDone / subs.length) * 100}%` }} />
                      </span>
                    </>
                  )}
                </div>
                <SubtasksBlock task={task} embedded />
              </div>
            </div>

            {/* Actualizaciones — always mounted (hidden when another tab is
                open) so a half-written update survives switching tabs and
                opening the task keeps clearing its bell alerts. */}
            <div id="task-updates" className={`pt-5 ${tab === 'updates' ? 'block' : 'hidden'} md:col-start-1 md:row-start-4 md:block`}>
              <TaskComments task={task} users={users} userById={userById} actorUserId={actorUserId} actorName={actorName} onNavigate={onNavigate} />
            </div>

            {/* Actividad */}
            <div className={`pt-4 ${tab === 'activity' ? 'block' : 'hidden'} md:col-start-1 md:row-start-5 md:block md:pt-6`}>
              <h3 className="mb-2 text-[13px] font-semibold text-[#F5F5F5] max-md:hidden">Actividad</h3>
              {history.length === 0 ? (
                <p className="text-[13px] font-light text-[#8A8A8A]">Sin actividad registrada</p>
              ) : (
                <div className="flex flex-col divide-y divide-white/[0.05]">
                  {history.map((event) => (
                    <div key={event.id} className="flex flex-col gap-0.5 py-2.5 first:pt-0">
                      <span className="text-[13px] text-[#E5E5E5]">{event.description}</span>
                      <span className="text-[11px] text-[#8A8A8A]">{formatHistoryDate(event.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          {/* Barra de acción (teléfono): lo principal al alcance del pulgar. */}
          {phone && tab === 'details' && (
            <div className="sticky bottom-0 z-20 mt-auto flex items-center gap-2.5 px-4 pt-6 pb-[calc(10px+var(--sab))]" style={{ background: 'linear-gradient(to top, #0C0C0C 62%, rgba(12,12,12,0))' }}>
              <button
                type="button"
                onClick={() => setTab('updates')}
                className="flex h-[52px] flex-shrink-0 items-center gap-2 rounded-full bg-[#2C2C2E] px-5 text-[15px] text-[#F5F5F5] active:scale-[0.97]"
              >
                <span aria-hidden>💬</span>
                {(task.commentCount || 0) > 0 ? task.commentCount : 'Comentar'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (completed) return applyUpdate({ status: 'por_hacer' })
                  applyUpdate({ status: 'completado' })
                  setDone(true)
                  setTimeout(onClose, 750) // se ve un instante la confirmación y la hoja se cierra sola
                }}
                className="flex h-[52px] flex-1 items-center justify-center gap-2 rounded-full text-[16px] font-semibold transition-colors active:scale-[0.98]"
                style={completed || done ? { background: '#2C2C2E', color: '#F4EEE2' } : { background: '#F4EEE2', color: '#0A0A0A' }}
              >
                {completed || done ? (done ? '✓ Completada' : 'Reabrir') : 'Completar'}
              </button>
            </div>
          )}
        </div>
        </motion.div>
      </motion.div>

      {/* Hojas de opciones (teléfono). */}
      {phone && picker === 'status' && <StatusSheet value={task.status} onPick={(id) => applyUpdate({ status: id })} onClose={() => setPicker(null)} />}
      {phone && picker === 'priority' && <PrioritySheet value={task.priority} onPick={(id) => applyUpdate({ priority: id })} onClose={() => setPicker(null)} />}
      {phone && picker === 'assignee' && <AssigneeSheet users={users} assignedTo={assignedTo} pendingIds={task.pendingConfirmations || []} onChange={(next) => applyUpdate({ assignedTo: next })} onClose={() => setPicker(null)} />}
      {phone && picker === 'due' && <DateSheet title="Fecha límite" value={dueDate} onPick={(d) => setDue(d)} onClose={() => setPicker(null)} />}
      {phone && picker === 'remind' && (
        <DateSheet
          title="Recordarme"
          value={task.remindAt?.toDate?.() || null}
          quick={REMIND_OPTIONS.map((o) => [o.label, remindDate(o.days)])}
          onPick={(d) => applyUpdate({ remindAt: d ? new Date(new Date(d).setHours(9, 0, 0, 0)) : null })}
          onClose={() => setPicker(null)}
        />
      )}
      {phone && picker === 'timeline' && <TimelineSheet task={task} applyUpdate={applyUpdate} onClose={() => setPicker(null)} open={setPicker} />}
      {phone && picker === 'start' && <DateSheet title="Inicio" value={task.startDate?.toDate?.() || null} onPick={(d) => applyUpdate({ startDate: d ? new Date(new Date(d).setHours(0, 0, 0, 0)) : null })} onClose={() => setPicker('timeline')} />}
      {phone && picker === 'end' && <DateSheet title="Fin" value={task.endDate?.toDate?.() || null} onPick={(d) => applyUpdate({ endDate: d ? new Date(new Date(d).setHours(0, 0, 0, 0)) : null })} onClose={() => setPicker('timeline')} />}
      {phone && picker === 'estimate' && <EstimateSheet value={task.estimateHours} onPick={(v) => applyUpdate({ estimateHours: v })} onClose={() => setPicker(null)} />}
      {phone && picker === 'blockers' && <BlockersSheet options={blockerOptions} blockers={blockers} onChange={(ids) => applyUpdate({ blockedBy: ids })} onClose={() => setPicker(null)} />}
      {phone && picker === 'objetivo' && <OptionSheet title="Objetivo" options={[{ id: '', label: 'Ninguno' }, ...currentQuarterObjetivos.map((o) => ({ id: o.id, label: o.title }))]} value={task.objetivoId || ''} onPick={(id) => applyUpdate({ objetivoId: id || null })} onClose={() => setPicker(null)} />}
      {phone && picker === 'owner' && <OptionSheet title="Responsable" options={activeAssignees(task).map((u) => ({ id: u, label: userById[u]?.displayName || userById[u]?.email || u }))} value={ownerOf(task)} onPick={(id) => applyUpdate({ ownerId: id })} onClose={() => setPicker(null)} />}
      {phone && picker === 'recurrence' && <RecurrenceSheet value={task.recurrence} onPick={(id) => applyUpdate({ recurrence: id })} onClose={() => setPicker(null)} />}
    </AnimatePresence>,
    document.body
  )
}
