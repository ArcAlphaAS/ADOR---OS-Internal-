import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import SmoothHeight from '../common/SmoothHeight'
import {
  isOverdue,
  isDueToday,
  isReminderDue,
  dueBucket,
  isCompletedToday,
  isPendingFor,
  withTimeout,
  PRIORITIES,
  priorityMeta,
  STATUSES,
  statusMeta,
  pickFocusTask,
  dailyQuote,
  PROJECT_TASK_ROW_GRID,
  workstreamId as buildWorkstreamId, isDoneFor, focusReason, waitingOnMe } from '../../lib/workspace'
import { parseAction } from '../../lib/adorIAActions'
import { useTaskIndex } from './TaskIndexContext'
import { CATEGORIES, suggestCategory } from '../../lib/notes'
import { registerUndo } from '../../lib/undo'
import { restoreDocById, createNote, updateNote, deleteNote, createTask, applyTaskUpdate, toggleTaskComplete, findOrCreateGeneralProyecto, subscribeObjetivos } from '../../lib/firestore'
import AvatarStack from './AvatarStack'
import { CloseIcon, CheckCircleIcon, CalendarIcon, ListViewIcon, ChevronDownIcon, FlagIcon, PlayIcon, BellIcon } from '../icons'
import { useToast } from '../../hooks/useToast'
import { PillCell, DueDateCell, TimelineCell, AssigneeCell, WorkstreamCell } from './TaskCells'
import { MiniCalendar, ProgressDonut, ObjetivoSemanaCard, QuickActionsCard } from './HoyRightRail'
import ProjectTaskRow from './ProjectTaskRow'
import PhoneTaskCard from './PhoneTaskCard'
import { SPRING } from '../../lib/motion'
import usePhone from '../../hooks/usePhone'

// The landing screen for Workspace — added 2026-09-16 after direct feedback
// that opening on "Todo" (every Intervención/Proyecto) made the module read
// as a team database, not somewhere you'd actually start your day. Modeled
// on Sunsama/Akiflow's "today first" philosophy rather than Linear's
// backlog-triage model: at 3 founders, the daily question isn't "what's in
// the queue" but "what's mine, and what's late."
//
// Folded Notas into this view the same day, right after — direct feedback
// that a separate "Notas" tab felt redundant with "Hoy": both were already
// "your personal daily space," just split across two clicks. Capturing and
// triaging now happen on the same screen. Reviewed/archived notes are
// intentionally not shown here — they're done, and Hoy is about what still
// needs you.
//
// Gained a real "Mis Pendientes" section + inline add the same week, after
// the user asked for a place to see "lo que tengo pendiente" and add to it
// himself, separate from Vencidas/Para hoy (which are strictly date-driven).
// A task assigned to someone *other* than yourself here goes through
// AssignmentConfirmGate.jsx's blocking accept/reject popup before it counts
// as theirs — see lib/firestore.js's createTask/applyTaskUpdate and CLAUDE.md
// §20 for the full mechanism.
//
// Redesigned 2026-09-17 from a reference image the user shared — a header
// with a rotating daily quote + live stats, a highlighted "Enfoque actual"
// card, a new "Completado hoy" section, and a right rail (mini calendar,
// day-progress donut, the North Star objetivo reframed as "Objetivo de la
// semana", and a small functional Quick Actions list). Three things from
// the reference were explicitly scoped out after discussion: no focus-
// timer/pomodoro logic behind "Iniciar enfoque" (just opens the highlighted
// task), no per-task duration-in-minutes field (nothing to derive it from
// yet), and no keyboard shortcuts on Quick Actions. The existing Vencidas/
// Para hoy/Mis Pendientes split (a deliberate, previously-debated
// information architecture — see §19-21) was kept, since each bucket
// answers a genuinely different question.
//
// Rows switched from compact checklist-style (a lighter alternative to
// Lista's full grid) to the same full-column ProjectTaskRow that Personal
// and Grupo use — per direct request that all three read as the same kind
// of table, reversing the earlier "Hoy is lighter than Lista" simplification
// from the first pass. ProjectTaskRow.jsx is shared with PersonalOverview.jsx
// (both need a Proyecto column, since neither is grouped by workstream the
// way Grupo/Lista is).

function NoteCard({ note, actorName, onArchive, onDelete }) {
  const [converting, setConverting] = useState(false)
  const showToast = useToast()
  const meta = CATEGORIES[note.category] || CATEGORIES.nota

  const convertToTask = async () => {
    setConverting(true)
    try {
      const proyectoId = await findOrCreateGeneralProyecto(actorName)
      await createTask(
        { title: note.text, workstreamId: buildWorkstreamId('proyecto', proyectoId), status: 'por_hacer', priority: 'media', assignedTo: [] },
        actorName
      )
      await updateNote(note.id, { status: 'archivada', category: 'tarea' })
      showToast('Tarea creada en General')
    } catch (error) {
      showToast(`No se pudo crear la tarea: ${error.message}`)
    } finally {
      setConverting(false)
    }
  }

  return (
    <div className="ador-glass ador-grain flex items-start justify-between gap-3 rounded-xl px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-[13px] leading-relaxed text-[#F5F5F5]">{note.text}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <span className="inline-block rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ background: `${meta.color}1F`, color: meta.color }}>
            {meta.label}
            {meta.module ? ` → ${meta.module}` : ''}
          </span>
          {note.category === 'tarea' && (
            <button
              type="button"
              onClick={convertToTask}
              disabled={converting}
              className="whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10px] font-medium transition-colors duration-150 hover:bg-white/10 disabled:opacity-50"
              style={{ borderColor: 'rgba(244,238,226,0.45)', color: '#F4EEE2' }}
            >
              {converting ? 'Creando…' : '+ Crear tarea'}
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => onArchive(note.id)}
          title="Revisada"
          className="flex h-7 w-7 items-center justify-center rounded-full text-[#8A8A8A] transition-colors duration-150 hover:bg-white/[0.08] hover:text-[#4CAF50]"
        >
          <CheckCircleIcon size={15} />
        </button>
        <button
          type="button"
          onClick={() => onDelete(note.id)}
          title="Eliminar"
          className="flex h-7 w-7 items-center justify-center rounded-full text-[#8A8A8A] transition-colors duration-150 hover:bg-white/[0.08] hover:text-[#E05252]"
        >
          <CloseIcon size={12} />
        </button>
      </div>
    </div>
  )
}

// Single-line capture, always visible at the top of Hoy — the in-place
// twin of GlobalCapture.jsx's floating "+" modal (same createNote() call,
// same keyword categorizer), so jotting something down doesn't require
// leaving the screen you're already looking at. `inputRef` lets the Quick
// Actions rail focus this from anywhere on the page.
function QuickCapture({ user, actorName, inputRef, users = [], workstreams = [] }) {
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const showToast = useToast()

  // Si lo escrito trae fecha, prioridad, persona o proyecto se entiende como una tarea ("Enviar propuesta a QANLLA
  // mañana, alta, para Leo"); si no, se guarda como nota. Alt+Enter fuerza la nota. Lo detectado se ve antes de guardar.
  const parsed = (() => {
    const t = text.trim()
    if (t.length < 3) return null
    const a = parseAction(`crea una tarea ${t}`, { users, workstreams, tasks: [], actor: users.find((u) => u.id === user?.uid) || null })
    if (!a || a.type !== 'createTask') return null
    const detected = Boolean(a.dueDate || a.assigneeGiven || a.workstream) || /\b(alta|baja|urgente)\b/i.test(t)
    return detected ? a : null
  })()

  const submit = async (forceNote) => {
    const trimmed = text.trim()
    if (!trimmed || saving) return
    setSaving(true)
    try {
      if (parsed && !forceNote) {
        const wsId = parsed.workstream?.id || (await findOrCreateGeneralProyecto(actorName).then((pid) => `proyecto:${pid}`))
        await createTask(
          { title: parsed.title, description: '', workstreamId: wsId, priority: parsed.priority, assignedTo: [parsed.assignee?.id || user.uid], startDate: null, endDate: null, dueDate: parsed.dueDate || null },
          actorName,
          user.uid
        )
        showToast('Tarea creada')
      } else {
        await createNote({ text: trimmed, category: suggestCategory(trimmed), authorId: user?.uid || null }, actorName)
      }
      setText('')
    } catch (error) {
      showToast(`No se pudo guardar: ${error.message}`)
    } finally {
      setSaving(false)
    }
  }

  const chip = parsed && [
    parsed.dueDate && parsed.dueDate.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' }),
    parsed.priority && `prioridad ${parsed.priority}`,
    parsed.assignee && `para ${(parsed.assignee.displayName || parsed.assignee.email || '').split(' ')[0]}`,
    parsed.workstream && parsed.workstream.name,
  ].filter(Boolean)

  return (
    <div className="ador-glass ador-grain rounded-xl px-4 py-1">
      <input
        ref={inputRef}
        type="text"
        value={text}
        disabled={saving}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && submit(e.altKey)}
        placeholder="¿Qué necesitas hacer? — “Enviar propuesta mañana, alta, para Leo”"
        className="w-full min-w-0 bg-transparent py-3 text-[13px] text-[#F5F5F5] placeholder:text-[#8A8A8A] outline-none disabled:opacity-50"
      />
      {parsed && (
        <div className="flex flex-wrap items-center gap-1.5 pb-2.5 text-[11.5px]">
          <span className="rounded-full bg-[#4CAF50]/15 px-2 py-0.5 font-medium text-[#8FD19A]">Tarea: {parsed.title}</span>
          {chip.map((c) => <span key={c} className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[#CFCFCF]">{c}</span>)}
          <span className="text-[#8A8A8A]">Enter la crea · Alt+Enter la guarda como nota</span>
        </div>
      )}
    </div>
  )
}

// The header block — title, full date, a daily rotating quote (same
// stable-per-day seed pattern as Home's GreetingBlock), and a live stats
// line summarizing the whole day (open + completed, with a color-coded
// status word instead of a bare count).
function HoyHeader({ total, completedCount, overdueCount }) {
  const rawDate = new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })
  const dateLabel = rawDate.charAt(0).toUpperCase() + rawDate.slice(1) // solo la primera letra, no "12 De Noviembre"
  const statusLabel = overdueCount > 0 ? `${overdueCount} atrasada${overdueCount === 1 ? '' : 's'}` : 'Todo al día'
  const statusColor = overdueCount > 0 ? '#EF5350' : '#4CAF50'

  return (
    <div className="flex items-start justify-between gap-6">
      <div>
        <h2 className="ador-subtitle">Mis tareas</h2>
        <p className="mt-0.5 text-[14px] text-[#8E8E93]">{dateLabel}</p>
        <p className="mt-2 text-[13px] text-[#8E8E93]">
          {Math.max(0, total - completedCount)} abierta{total - completedCount === 1 ? '' : 's'} · {completedCount} completada{completedCount === 1 ? '' : 's'} ·{' '}
          <span style={{ color: statusColor }}>{statusLabel}.</span>
        </p>
      </div>
      <p className="hidden max-w-[220px] text-right text-[13px] italic leading-relaxed text-[#8A8A8A] md:block">
        "{dailyQuote()}"
        <span className="mt-1 block text-[11px] not-italic text-[#8A8A8A]">— ADOR OS</span>
      </p>
    </div>
  )
}

// "Enfoque actual" — a highlighted card for the single most urgent open
// task (see pickFocusTask in lib/workspace.js), not a timer/pomodoro
// feature (deliberately scoped out, see file header). "Iniciar enfoque"
// just opens that task's detail panel — the point is reducing "what should
// I look at first" to zero clicks, not tracking time spent. Always renders,
// even with nothing urgent — same "a landing screen should never just
// disappear" rule NorthStarHero.jsx already established (CLAUDE.md §14):
// a calm positive state here beats the card silently vanishing.
function FocusCard({ task, workstream, onStartFocus, reason }) {
  if (!task) {
    return (
      <div className="ador-glass ador-grain flex items-center gap-3 rounded-2xl px-5 py-4">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#4CAF50]/15 text-[#4CAF50]">
          <CheckCircleIcon size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-[12.5px] text-[#8E8E93]">Enfoque actual</p>
          <p className="text-[13px] text-[#F5F5F5]">Nada urgente en este momento — buen momento para avanzar algo de Mis Pendientes.</p>
        </div>
      </div>
    )
  }
  const meta = task.priority ? priorityMeta(task.priority) : null

  return (
    <div className="ador-glass ador-grain flex flex-col gap-3.5 rounded-[22px] px-5 py-4 md:flex-row md:items-center md:justify-between md:gap-4 md:rounded-2xl">
      <div className="flex min-w-0 items-start gap-3 md:items-center">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-white/10 text-[#F4EEE2]">
          <ListViewIcon size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-[12.5px] text-[#8E8E93]">Enfoque actual</p>
          <p className="line-clamp-2 text-[17px] font-semibold leading-snug text-[#F5F5F5] md:truncate md:text-[15px]">{task.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-[#8A8A8A] md:mt-0.5 md:text-[11px]">
            {workstream && <span>{workstream.name}</span>}
            {reason && <span className="text-[#BDBDBD]">· {reason}</span>}
            {meta && (
              <span className="flex items-center gap-1" style={{ color: meta.color }}>
                <FlagIcon size={10} /> {meta.label}
              </span>
            )}
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={() => onStartFocus(task)}
        className="flex h-11 w-full flex-shrink-0 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-semibold text-[#0A0A0A] transition-opacity duration-150 hover:opacity-90 md:h-auto md:w-auto md:py-2 md:text-[13px] md:font-medium"
        style={{ background: '#F5F5F5' }}
      >
        <PlayIcon size={12} /> Iniciar enfoque
      </button>
    </div>
  )
}

// "Modo enfoque" — a full-screen takeover for the single task "Iniciar
// enfoque" surfaces, so the click actually changes what's on screen instead
// of just opening the same detail panel a title-click already reaches.
// Deliberately not a timer/pomodoro (see FocusCard's comment above and
// CLAUDE.md §26 — that was scoped out on purpose): this just removes every
// other distraction from view and gives one clear next action. Follows the
// same portal + split transform/surface pattern as every other modal in the
// app (CLAUDE.md §11) — the backdrop owns the transform, the inner div owns
// .ador-modal-surface's backdrop-filter.
function FocusModeOverlay({ task, workstream, actorName, onClose, onOpenDetail }) {
  const [completing, setCompleting] = useState(false)
  const showToast = useToast()
  if (!task) return null
  const meta = task.priority ? priorityMeta(task.priority) : null

  const complete = async () => {
    setCompleting(true)
    try {
      await withTimeout(toggleTaskComplete(task, actorName))
      onClose()
    } catch (error) {
      showToast(`No se pudo completar: ${error.message}`)
    } finally {
      setCompleting(false)
    }
  }

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[16px]"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 16, scale: 0.97 }}
        transition={SPRING}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[520px] px-6"
      >
        <div className="ador-modal-surface ador-grain rounded-[28px] px-8 py-10 text-center">
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#8A8A8A]">Modo enfoque</p>

          <div className="mt-6 flex flex-col items-center gap-3">
            {meta && (
              <span className="flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium" style={{ background: `${meta.color}22`, color: meta.color }}>
                <FlagIcon size={11} /> {meta.label}
              </span>
            )}
            <h2 className="text-[24px] font-semibold leading-tight text-[#F5F5F5]">{task.title}</h2>
            {workstream && <p className="text-[13px] text-[#888888]">{workstream.name}</p>}
            {task.description && <p className="mt-2 max-w-[380px] text-[13px] leading-relaxed text-[#888888]">{task.description}</p>}
          </div>

          <div className="mt-8 flex flex-col items-center gap-3">
            <motion.button
              type="button"
              disabled={completing}
              onClick={complete}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl px-6 py-3 text-[14px] font-semibold text-[#0A0A0A] transition-opacity duration-150 hover:opacity-90 disabled:opacity-60"
              style={{ background: '#F5F5F5' }}
            >
              <CheckCircleIcon size={16} /> {completing ? 'Completando...' : 'Marcar como completada'}
            </motion.button>
            <div className="flex items-center gap-4 text-[13px]">
              <button type="button" onClick={() => onOpenDetail(task)} className="text-[#888888] transition-colors hover:text-[#F5F5F5]">
                Ver detalles
              </button>
              <span className="text-[#333333]">·</span>
              <button type="button" onClick={onClose} className="text-[#888888] transition-colors hover:text-[#F5F5F5]">
                Salir del enfoque
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    </motion.div>,
    document.body
  )
}

const COLUMN_HEADERS = ['', 'Tarea', 'Proyecto', 'Asignado', 'Prioridad', 'Vencimiento', 'Timeline', 'Estado']

function SectionIcon({ color }) {
  return <span className="h-[9px] w-[9px] flex-shrink-0 rounded-full" style={{ background: color }} />
}


// "Hecho": a light track record of what you finished — today, the last 7 days
// or the last 30, grouped by day. Each row shows where it belongs (project),
// which objetivo it moved, and who else worked on it, so finished work stays
// connected to the rest of the system instead of just disappearing.
const HECHO_RANGES = [
  { id: 'hoy', label: 'Hoy', days: 0 },
  { id: '7', label: '7 días', days: 7 },
  { id: '30', label: '30 días', days: 30 },
]

function dayLabel(d) {
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((start(new Date()) - start(d)) / 86400000)
  if (diff === 0) return 'Hoy'
  if (diff === 1) return 'Ayer'
  return d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'short' })
}

function HechoCard({ tasks, userId, userById, workstreamById, onOpenTask }) {
  const [range, setRange] = useState('hoy')
  const [open, setOpen] = useState(true)
  const [objetivos, setObjetivos] = useState([])
  useEffect(() => subscribeObjetivos(setObjetivos), [])
  const objetivoById = Object.fromEntries(objetivos.map((o) => [o.id, o]))

  const days = HECHO_RANGES.find((r) => r.id === range).days
  const since = new Date()
  since.setHours(0, 0, 0, 0)
  since.setDate(since.getDate() - days)
  const done = tasks
    .filter((t) => (t.assignedTo || []).includes(userId) && t.status === 'completado' && t.completedAt?.toDate?.() >= since)
    .sort((a, b) => b.completedAt.toDate() - a.completedAt.toDate())

  const groups = []
  for (const t of done) {
    const label = dayLabel(t.completedAt.toDate())
    const last = groups[groups.length - 1]
    if (last && last.label === label) last.items.push(t)
    else groups.push({ label, items: [t] })
  }

  return (
    <div className="ador-glass ador-grain overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between gap-2 px-5 py-3.5">
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex items-center gap-2.5 text-left">
          <ChevronDownIcon size={13} className="text-[#8A8A8A] transition-transform duration-150" style={{ transform: open ? 'rotate(0deg)' : 'rotate(-90deg)' }} />
          <SectionIcon color="#4CAF50" />
          <span className="text-[15px] font-semibold text-[#F5F5F5]">Hecho</span>
          <span className="text-[13px] tabular-nums text-[#8E8E93]">{done.length}</span>
        </button>
        <div className="flex items-center gap-0.5 rounded-full bg-white/[0.05] p-0.5">
          {HECHO_RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRange(r.id)}
              className="rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors"
              style={{ background: range === r.id ? '#F5F5F5' : 'transparent', color: range === r.id ? '#0A0A0A' : '#8A8A8A' }}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>
      {open && (
        <SmoothHeight swapKey={range}>
        <div className="px-5 pb-4">
          {done.length === 0 ? (
            <p className="py-2 text-[13px] text-[#8A8A8A]">{range === 'hoy' ? 'Todavía no completaste nada hoy.' : 'Nada completado en este periodo.'}</p>
          ) : (
            groups.map((g) => (
              <div key={g.label} className="mt-1">
                <p className="pb-1 pt-2 text-[11px] font-medium capitalize tracking-wide text-[#8A8A8A]">{g.label}</p>
                {/* Línea de tiempo: hora a la izquierda, punto con check unido por un conector punteado, título tachado. */}
                <ul>
                  {g.items.map((t, i) => {
                    const ws = workstreamById[t.workstreamId]
                    const obj = t.objetivoId ? objetivoById[t.objetivoId] : null
                    const others = (t.assignedTo || []).filter((u) => u !== userId)
                    const last = i === g.items.length - 1
                    return (
                      <li key={t.id} className="relative">
                        {!last && <span aria-hidden className="absolute bottom-[-4px] left-[62px] top-[30px] w-px border-l border-dashed border-white/[0.16]" />}
                        <button type="button" onClick={() => onOpenTask?.(t)} className="flex w-full items-start gap-3 py-2 text-left">
                          <span className="w-[42px] flex-shrink-0 pt-[1px] text-[12px] tabular-nums text-[#8A8A8A]">{t.completedAt.toDate().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
                          <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-[#F4EEE2] text-[11px] font-bold leading-none text-[#0A0A0A]">✓</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13.5px] text-[#8A8A8A] line-through decoration-white/[0.25]">{t.title}</span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[#8A8A8A]">
                              {ws && <span>{ws.name}</span>}
                              {obj && <span className="text-[#F4EEE2]">↗ {obj.title}</span>}
                            </span>
                          </span>
                          {others.length > 0 && <AvatarStack userIds={others} userById={userById} size={20} />}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))
          )}
        </div>
        </SmoothHeight>
      )}
    </div>
  )
}

// Collapsible — a small chevron next to the count, matching the reference's
// "click the header to fold a group" behavior. Defaults open; state is
// local and doesn't persist, same as Lista's/Kanban's own transient UI state.
function Section({ title, color, Icon, tasks, onOpenTask, actorName, actorUserId, userById, users, workstreamById, workstreams, onReschedule, onFocus, chip, headerAction, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen)
  const phone = usePhone()
  if (tasks.length === 0 && !children) return null
  // Teléfono: encabezado de sección + tarjetas (las mismas de Lista y Agenda), sin tabla.
  if (phone) {
    return (
      <section className="flex flex-col gap-2.5">
        <div className="flex min-h-[44px] items-center justify-between gap-2">
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-[44px] items-center gap-2.5 px-1 text-left">
            <span className="text-[17px] font-semibold" style={{ color }}>{title}</span>
            {tasks.length > 0 && <span className="text-[14px] text-[#8E8E93]">{tasks.length}</span>}
            <ChevronDownIcon size={13} className="text-[#8E8E93]" style={{ transform: open ? 'rotate(0deg)' : 'rotate(-90deg)', transition: 'transform 0.15s' }} />
          </button>
          {headerAction}
        </div>
        {open && (
          <>
            {tasks.map((task) => (
              <PhoneTaskCard key={task.id} task={task} workstream={workstreamById[task.workstreamId]} workstreams={workstreams} userById={userById} actorUserId={actorUserId} actorName={actorName} onOpen={onOpenTask} onReschedule={onReschedule} chip={chip} />
            ))}
            {children}
          </>
        )}
      </section>
    )
  }
  return (
    <div className="ador-glass ador-grain overflow-hidden rounded-2xl">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-2 px-5 py-3.5 text-left">
        <div className="flex items-center gap-2.5">
          <ChevronDownIcon size={13} className="text-[#8A8A8A] transition-transform duration-150" style={{ transform: open ? 'rotate(0deg)' : 'rotate(-90deg)' }} />
          <SectionIcon color={color} />
          <span className="text-[15px] font-semibold text-[#F5F5F5]">
            {title}
          </span>
          {tasks.length > 0 && <span className="text-[13px] tabular-nums text-[#8E8E93]">{tasks.length}</span>}
        </div>
        {headerAction && <div onClick={(e) => e.stopPropagation()}>{headerAction}</div>}
      </button>
      {open && (
        <div className="overflow-x-auto px-3 pb-3">
          <div className="md:min-w-[1000px]">
            {tasks.length > 0 && (
              <div className="hidden gap-3 border-b border-white/[0.06] px-2 pb-1.5 pt-1 md:grid" style={{ gridTemplateColumns: PROJECT_TASK_ROW_GRID }}>
                {COLUMN_HEADERS.map((h, i) => (
                  <span key={h || i} className="font-medium text-[#6E6E73]" style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                    {h}
                  </span>
                ))}
              </div>
            )}
            <div className="flex flex-col divide-y divide-white/[0.05]">
              {tasks.map((task) => (
                <ProjectTaskRow
                  key={task.id}
                  task={task}
                  workstream={workstreamById[task.workstreamId]}
                  workstreams={workstreams}
                  userById={userById}
                  users={users}
                  onOpen={onOpenTask}
                  actorUserId={actorUserId}
                  actorName={actorName}
                  onReschedule={onReschedule}
                  onFocus={onFocus}
                  chip={chip}
                />
              ))}
            </div>
            {children}
          </div>
        </div>
      )}
    </div>
  )
}

// Personal quick-add for "Mis Pendientes" — deliberately trimmed down from
// Lista's InlineAddTask (no descripción/estado toggle): title, an optional
// due date, and who's on it. Controlled from the parent (`adding`/
// `onOpenChange`) so the right rail's "Nueva tarea" Quick Action can open it
// from anywhere on the page, not just its own "+" button.
function AddPendiente({ actorUserId, actorName, userById, users, workstreams = [], adding, onOpenChange }) {
  const phone = usePhone()
  const [saving, setSaving] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [workstreamId, setWorkstreamId] = useState('')
  const [assignedTo, setAssignedTo] = useState(actorUserId ? [actorUserId] : [])
  const [priority, setPriority] = useState('media')
  const [status, setStatus] = useState('por_hacer')
  const [startDate, setStartDate] = useState(null)
  const [endDate, setEndDate] = useState(null)
  const [dueDate, setDueDate] = useState(null)
  const showToast = useToast()

  const reset = () => {
    setTitle('')
    setDescription('')
    setWorkstreamId('')
    setAssignedTo(actorUserId ? [actorUserId] : [])
    setPriority('media')
    setStatus('por_hacer')
    setStartDate(null)
    setEndDate(null)
    setDueDate(null)
    onOpenChange(false)
  }

  const submit = async () => {
    if (!title.trim() || saving) return
    setSaving(true)
    try {
      const targetId = workstreamId || (await findOrCreateGeneralProyecto(actorName).then((id) => buildWorkstreamId('proyecto', id)))
      await createTask(
        {
          title: title.trim(),
          description: description.trim(),
          workstreamId: targetId,
          assignedTo,
          priority,
          status,
          startDate,
          endDate,
          dueDate,
        },
        actorName,
        actorUserId
      )
      reset()
    } catch (error) {
      showToast(`No se pudo crear el pendiente: ${error.message}`)
    } finally {
      setSaving(false)
    }
  }

  if (!adding) {
    return (
      <button
        type="button"
        onClick={() => onOpenChange(true)}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-2.5 text-left text-[13px] text-[#8A8A8A] transition-colors duration-150 hover:bg-white/[0.03] hover:text-[#888888]"
      >
        <span className="text-[15px] leading-none">+</span> Agregar pendiente
      </button>
    )
  }

  return (
    <div className={phone ? 'flex flex-wrap items-center gap-2 rounded-[22px] bg-[#1C1C1E] p-3' : 'grid items-center gap-3 rounded-lg px-2 py-2'} style={phone ? undefined : { gridTemplateColumns: PROJECT_TASK_ROW_GRID }} onKeyDown={(e) => e.key === 'Escape' && reset()}>
      {!phone && <span />}
      <input
        autoFocus
        type="text"
        disabled={saving}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && submit()}
        placeholder={saving ? 'Guardando...' : 'Qué tienes pendiente — Enter para guardar'}
        className="min-w-0 rounded-lg border border-white/[0.14] bg-[#141414] px-2.5 py-1.5 text-[13px] text-[#F5F5F5] max-md:w-full max-md:text-[16px] placeholder:text-[#8A8A8A] outline-none focus:border-white/30 disabled:opacity-50"
      />
      <WorkstreamCell workstreams={workstreams} value={workstreamId} onChange={setWorkstreamId} />
      <AssigneeCell assignedTo={assignedTo} userById={userById} users={users} onChange={setAssignedTo} />
      <PillCell options={PRIORITIES} value={priority} meta={priorityMeta(priority)} onChange={setPriority} />
      <DueDateCell dueDate={dueDate} overdue={false} dueToday={false} onChange={setDueDate} />
      <TimelineCell startDate={startDate} endDate={endDate} onChangeStart={setStartDate} onChangeEnd={setEndDate} />
      <PillCell options={STATUSES} value={status} meta={statusMeta(status)} onChange={setStatus} />
    </div>
  )
}

// A small reassurance line, not a full-page empty state — "Mis Pendientes"
// below always has something actionable (at minimum, its own "+ Agregar
// pendiente" row), so the page is never fully dead the way the old
// Vencidas/Para-hoy-only version could be.
function NadaUrgente({ upcoming = 0, onSeeUpcoming }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-xl px-1 py-1">
      <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-[#4CAF50]" style={{ animation: 'ador-pulse 2.5s ease-in-out infinite' }} />
      <p className="text-[13px] text-[#8A8A8A]">Nada vencido, nada para hoy.</p>
      {upcoming > 0 && onSeeUpcoming && (
        <button type="button" onClick={onSeeUpcoming} className="text-[13px] font-medium text-[#F4EEE2] hover:underline">
          Tienes {upcoming} próxima{upcoming === 1 ? '' : 's'} →
        </button>
      )}
    </div>
  )
}

// Filtros de Mis tareas con su cuenta: así se sabe, de un vistazo, cuánto hay en cada tiempo
// aunque no sea para hoy. Un indicador que se desliza, como el resto de selectores de la app.
function TimeFilter({ value, onChange, counts }) {
  const items = [
    ['todo', 'Todo'],
    ['hoy', 'Hoy'],
    ['proximas', 'Próximas'],
    ['sin', 'Sin fecha'],
  ]
  return (
    <div className="ador-glass flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {items.map(([id, label]) => (
        <button key={id} type="button" onClick={() => onChange(id)} className="relative flex-shrink-0 rounded-full px-4 py-1.5 text-[12.5px] font-medium transition-colors duration-150" style={{ color: value === id ? '#0A0A0A' : '#888888' }}>
          {value === id && <motion.div layoutId="hoy-time-filter" className="absolute inset-0 rounded-full" style={{ background: '#F5F5F5' }} transition={{ type: 'spring', stiffness: 500, damping: 34 }} />}
          <span className="relative flex items-center gap-1.5">
            {label}
            {counts[id] > 0 && <span className="text-[11px] opacity-60">{counts[id]}</span>}
          </span>
        </button>
      ))}
    </div>
  )
}

export default function HoyView({ user, tasks, userId, userById, users, workstreams = [], workstreamById, onOpenTask, actorUserId, actorName, notes = [], onNavigate }) {
  const showToast = useToast()
  const [addingPendiente, setAddingPendiente] = useState(false)
  const [focusModeTask, setFocusModeTask] = useState(null)
  const [manualFocusId, setManualFocusId] = useState(null)
  const noteInputRef = useRef(null)
  const pendientesRef = useRef(null)

  // Excludes anything still pending your own confirmation — see
  // lib/workspace.js's isPendingFor. It doesn't count as yours yet.
  const mine = tasks.filter((t) => (t.assignedTo || []).includes(userId) && !isPendingFor(t, userId) && !isDoneFor(t, userId))
  const [filter, setFilter] = useState('todo')
  const vencidas = mine.filter(isOverdue)
  const hoy = mine.filter((t) => isDueToday(t) && !isOverdue(t))
  // "Para retomar": las que pediste que te recordaran y ya les toca (no repite las vencidas ni las de hoy).
  const retomar = mine.filter((t) => isReminderDue(t) && !isOverdue(t) && !isDueToday(t))
  const restantes = mine.filter((t) => !isOverdue(t) && !isDueToday(t) && !isReminderDue(t))
  const manana = restantes.filter((t) => dueBucket(t) === 'manana')
  const proximos = restantes.filter((t) => dueBucket(t) === 'proximos')
  const despues = restantes.filter((t) => dueBucket(t) === 'despues')
  const sinFecha = restantes.filter((t) => dueBucket(t) === 'sin')
  const pendientes = restantes
  const counts = {
    todo: mine.length,
    hoy: vencidas.length + retomar.length + hoy.length,
    proximas: manana.length + proximos.length + despues.length,
    sin: sinFecha.length,
  }
  const show = (group) => filter === 'todo' || filter === group
  const completedToday = tasks.filter((t) => (t.assignedTo || []).includes(userId) && isCompletedToday(t))
  const pendingNotes = notes.filter((n) => n.status !== 'archivada')

  // A manually-picked task (via each row's "Enfocar" button) takes over
  // Enfoque Actual until it's completed/reassigned away — at which point it
  // naturally drops out of `mine` and this falls back to the automatic pick,
  // no explicit "clear" step needed.
  const manualFocusTask = manualFocusId ? mine.find((t) => t.id === manualFocusId) : null
  const byId = useTaskIndex()
  const focusTask = manualFocusTask || pickFocusTask(vencidas, [...hoy, ...retomar], pendientes, byId)
  const waiting = waitingOnMe(tasks, userId, byId)
  // Subtareas con tu nombre cuyas tareas madre no son tuyas (si lo son, ya salen en su fila).
  const mineSubs = tasks.flatMap((t) => {
    if ((t.assignedTo || []).includes(userId) || t.status === 'completado') return []
    return (t.subtasks || []).filter((st) => st.assignee === userId && !st.done).map((st) => ({ task: t, sub: st }))
  })
  const completeSub = (t, st) => {
    const next = (t.subtasks || []).map((x) => (x.id === st.id ? { ...x, done: true } : x))
    applyTaskUpdate(t, { subtasks: next }, actorUserId, actorName).catch((e) => showToast(`No se pudo completar: ${e.message}`))
  }

  const archiveNote = (id) => updateNote(id, { status: 'archivada' }).catch((error) => showToast(`No se pudo actualizar: ${error.message}`))
  const deleteNoteById = (id) => { const snap = notes.find((n) => n.id === id); return deleteNote(id).then(() => snap && registerUndo('Nota eliminada', () => restoreDocById('notes', snap))).catch((error) => showToast(`No se pudo eliminar: ${error.message}`)) }

  const today = () => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d
  }
  const rescheduleToday = (task) =>
    withTimeout(applyTaskUpdate(task, { dueDate: today() }, actorUserId, actorName)).catch((error) =>
      showToast(`No se pudo reprogramar: ${error.message}`)
    )
  const rescheduleAllVencidas = () => {
    vencidas.forEach((task) => rescheduleToday(task))
  }

  const clearReminder = (task) =>
    withTimeout(applyTaskUpdate(task, { remindAt: null }, actorUserId, actorName)).catch((error) => showToast(`No se pudo actualizar: ${error.message}`))

  const focusNewTask = () => {
    setFilter((f) => (f === 'proximas' || f === 'hoy' ? 'todo' : f))
    setAddingPendiente(true)
    pendientesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  // N: ir directo a "¿Qué necesitas hacer?" (como las apps nativas de tareas).
  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== 'n') return
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable) return
      if (document.querySelector('.ador-modal-surface')) return
      e.preventDefault()
      noteInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      noteInputRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const focusNewNote = () => {
    noteInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    noteInputRef.current?.focus()
  }

  return (
    <div className="grid grid-cols-1 gap-6 2xl:grid-cols-[1fr_300px]">
      <div className="flex min-w-0 flex-col gap-5">
        <HoyHeader total={mine.length + completedToday.length} completedCount={completedToday.length} overdueCount={vencidas.length} />

        <QuickCapture user={user} actorName={actorName} inputRef={noteInputRef} users={users} workstreams={workstreams} />

        {pendingNotes.length > 0 && (
          <div className="flex flex-col gap-2">
            {pendingNotes.map((note) => (
              <NoteCard key={note.id} note={note} actorName={actorName} onArchive={archiveNote} onDelete={deleteNoteById} />
            ))}
          </div>
        )}

        <FocusCard task={focusTask} workstream={focusTask && workstreamById[focusTask.workstreamId]} onStartFocus={setFocusModeTask} reason={manualFocusTask ? 'Elegida por ti' : focusReason(focusTask, tasks, byId)} />

        {mineSubs.length > 0 && (
          <div className="ador-glass ador-grain rounded-2xl px-5 py-4">
            <p className="text-[12.5px] font-medium text-[#F4EEE2]">Subtareas tuyas · {mineSubs.length}</p>
            <ul className="mt-2 flex flex-col gap-1">
              {mineSubs.slice(0, 8).map(({ task: t, sub }) => (
                <li key={`${t.id}-${sub.id}`} className="flex items-center gap-3 text-[13px]">
                  <button type="button" aria-label="Completar subtarea" onClick={() => completeSub(t, sub)} className="h-[18px] w-[18px] flex-shrink-0 rounded-full border border-[#6E6E73] transition-colors hover:border-[#F4EEE2] hover:bg-white/10" />
                  <button type="button" onClick={() => onOpenTask(t)} className="min-w-0 flex-1 truncate text-left text-[#E4E4E4] hover:text-white">
                    {sub.title}
                    <span className="text-[#8A8A8A]"> · en {t.title}</span>
                  </button>
                  {sub.dueDate && <span className="flex-shrink-0 text-[11.5px] text-[#8A8A8A]">{sub.dueDate.slice(5).split('-').reverse().join('/')}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {waiting.length > 0 && (
          <div className="ador-glass ador-grain rounded-2xl px-5 py-4">
            <p className="text-[12.5px] font-medium text-[#E8C15A]">Esperan por ti · {waiting.length}</p>
            <ul className="mt-2 flex flex-col gap-1.5">
              {waiting.slice(0, 5).map(({ task: t, blockedBy }) => (
                <li key={t.id} className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="min-w-0 truncate text-[#E4E4E4]">
                    <span className="text-[#8A8A8A]">{(t.assignedTo || []).map((u) => (userById[u]?.displayName || '').split(' ')[0]).filter(Boolean).join(', ') || 'Alguien'} espera: </span>
                    {t.title}
                  </span>
                  <button type="button" onClick={() => onOpenTask(blockedBy)} className="flex-shrink-0 rounded-full bg-white/[0.08] px-2.5 py-1 text-[11.5px] text-[#F5F5F5] hover:bg-white/[0.14]">Ver lo mío: {blockedBy.title.length > 24 ? `${blockedBy.title.slice(0, 24)}…` : blockedBy.title}</button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <AnimatePresence>
          {focusModeTask && (
            <FocusModeOverlay
              task={focusModeTask}
              workstream={workstreamById[focusModeTask.workstreamId]}
              actorName={actorName}
              onClose={() => setFocusModeTask(null)}
              onOpenDetail={(task) => {
                setFocusModeTask(null)
                onOpenTask(task)
              }}
            />
          )}
        </AnimatePresence>

        <TimeFilter value={filter} onChange={setFilter} counts={counts} />

        <SmoothHeight swapKey={filter}>
          <div className="flex flex-col gap-5">
        {(filter === 'todo' || filter === 'hoy') && vencidas.length === 0 && hoy.length === 0 && retomar.length === 0 && (
          <NadaUrgente upcoming={counts.proximas} onSeeUpcoming={() => setFilter('proximas')} />
        )}

        {show('hoy') && (
          <Section
            title="Vencidas"
            color="#EF5350"
            Icon={CalendarIcon}
            tasks={vencidas}
          onOpenTask={onOpenTask}
          actorName={actorName}
          actorUserId={actorUserId}
          userById={userById}
          users={users}
          workstreamById={workstreamById}
          workstreams={workstreams}
          onFocus={(task) => setManualFocusId(task.id)}
            onReschedule={rescheduleToday}
            headerAction={
              vencidas.length > 1 && (
                <button
                  type="button"
                  onClick={rescheduleAllVencidas}
                  className="whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors duration-150 hover:bg-[#EF5350]/10"
                  style={{ borderColor: '#EF5350', color: '#EF5350' }}
                >
                  Mover todas a hoy
                </button>
              )
            }
          />
        )}
        {show('hoy') && (
          <Section
            title="Para retomar"
            color="#E8C15A"
            Icon={BellIcon}
            tasks={retomar}
          onOpenTask={onOpenTask}
          actorName={actorName}
          actorUserId={actorUserId}
          userById={userById}
          users={users}
          workstreamById={workstreamById}
          workstreams={workstreams}
          onFocus={(task) => setManualFocusId(task.id)}
            chip={{ label: '✓ Visto', title: 'Quitar el recordatorio (sigue en tu lista)', onClick: clearReminder }}
          />
        )}
        {show('hoy') && (
          <Section
            title="Para hoy"
            color="#F4EEE2"
            Icon={CalendarIcon}
            tasks={hoy}
          onOpenTask={onOpenTask}
          actorName={actorName}
          actorUserId={actorUserId}
          userById={userById}
          users={users}
          workstreamById={workstreamById}
          workstreams={workstreams}
          onFocus={(task) => setManualFocusId(task.id)}
          />
        )}
        {show('proximas') && <Section title="Mañana" color="#F4EEE2" Icon={CalendarIcon} tasks={manana}
          onOpenTask={onOpenTask}
          actorName={actorName}
          actorUserId={actorUserId}
          userById={userById}
          users={users}
          workstreamById={workstreamById}
          workstreams={workstreams}
          onFocus={(task) => setManualFocusId(task.id)}
        />}
        {show('proximas') && <Section title="Próximos días" color="#B5B5B5" Icon={CalendarIcon} tasks={proximos}
          onOpenTask={onOpenTask}
          actorName={actorName}
          actorUserId={actorUserId}
          userById={userById}
          users={users}
          workstreamById={workstreamById}
          workstreams={workstreams}
          onFocus={(task) => setManualFocusId(task.id)}
        />}
        {show('proximas') && <Section title="Más adelante" color="#888888" Icon={CalendarIcon} tasks={despues} defaultOpen={filter === 'proximas'}
          onOpenTask={onOpenTask}
          actorName={actorName}
          actorUserId={actorUserId}
          userById={userById}
          users={users}
          workstreamById={workstreamById}
          workstreams={workstreams}
          onFocus={(task) => setManualFocusId(task.id)}
        />}
        {(show('sin') || filter === 'todo') && (
          <div ref={pendientesRef}>
            <Section
              title="Sin fecha"
              color="#888888"
              Icon={ListViewIcon}
              tasks={sinFecha}
          onOpenTask={onOpenTask}
          actorName={actorName}
          actorUserId={actorUserId}
          userById={userById}
          users={users}
          workstreamById={workstreamById}
          workstreams={workstreams}
          onFocus={(task) => setManualFocusId(task.id)}
            >
              <div className="pt-1">
                <AddPendiente actorUserId={actorUserId} actorName={actorName} userById={userById} users={users} workstreams={workstreams} adding={addingPendiente} onOpenChange={setAddingPendiente} />
              </div>
            </Section>
          </div>
        )}
          </div>
        </SmoothHeight>

        <HechoCard tasks={tasks} userId={userId} userById={userById} workstreamById={workstreamById} onOpenTask={onOpenTask} />
      </div>

      <div className="hidden gap-4 md:grid md:grid-cols-2 2xl:flex 2xl:flex-col">
        <MiniCalendar />
        <ProgressDonut completed={completedToday.length} total={mine.length + completedToday.length} />
        <ObjetivoSemanaCard userId={userId} tasks={tasks} />
        <QuickActionsCard onNewTask={focusNewTask} onNewNote={focusNewNote} onNavigate={onNavigate} />
      </div>
    </div>
  )
}
