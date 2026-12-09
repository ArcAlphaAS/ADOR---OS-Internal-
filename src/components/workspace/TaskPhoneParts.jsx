import { useMemo, useState } from 'react'
import BottomSheet from '../common/BottomSheet'
import Avatar from '../shell/Avatar'
import { haptic } from '../../lib/haptics'
import { STATUSES, PRIORITIES, RECURRENCES, statusMeta, priorityMeta } from '../../lib/workspace'
import { CalendarIcon, FlagIcon, UsersIcon, ClockIcon, BellIcon, TimelineIcon } from '../icons'

// El panel de una tarea en celular, como app y no como formulario: arriba, píldoras con lo que
// la tarea tiene (estado, prioridad, quién, cuándo); cada una abre una hoja desde abajo con sus
// opciones. Lo que está vacío aparece apagado ("+ Fecha"). Solo se usa en teléfono.

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
const sameDay = (a, b) => a && b && startOfDay(a).getTime() === startOfDay(b).getTime()
const shortDate = (d) => {
  if (!d) return ''
  const days = Math.round((startOfDay(d) - startOfDay(new Date())) / 86400000)
  if (days === 0) return 'Hoy'
  if (days === 1) return 'Mañana'
  if (days === -1) return 'Ayer'
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short' }).replace('.', '')
}
const dot = (color, size = 8) => <span className="flex-shrink-0 rounded-full" style={{ width: size, height: size, background: color === '#444444' ? '#8A8A8A' : color }} />

function Chip({ onClick, empty, children, tone }) {
  return (
    <button
      type="button"
      onClick={() => { haptic('tap'); onClick() }}
      className={`flex items-center gap-2 rounded-full px-3.5 py-2 text-[14px] transition-transform active:scale-[0.96] ${empty ? 'border border-dashed border-white/[0.2] text-[#8E8E93]' : 'bg-[#2C2C2E] text-[#F5F5F5]'}`}
      style={tone ? { color: tone } : undefined}
    >
      {children}
    </button>
  )
}

// La fila de píldoras. `open(clave)` abre la hoja correspondiente; `more` despliega "Más detalles".
export function PhoneChips({ task, userById, dueDate, rel, open, more }) {
  const status = statusMeta(task.status)
  const prio = priorityMeta(task.priority)
  const assigned = (task.assignedTo || []).map((id) => userById?.[id]).filter(Boolean)
  const remind = task.remindAt?.toDate?.()
  const rec = RECURRENCES.find((r) => r.id === task.recurrence)
  const start = task.startDate?.toDate?.() || null
  const end = task.endDate?.toDate?.() || (start ? task.dueDate?.toDate?.() : null) || null
  return (
    <div className="flex flex-wrap gap-2 pt-4">
      <Chip onClick={() => open('status')}>{dot(status.color, 9)}{status.label}</Chip>
      <Chip onClick={() => open('priority')}><span style={{ color: prio.color }}><FlagIcon size={14} /></span>{prio.label}</Chip>
      <Chip onClick={() => open('assignee')} empty={assigned.length === 0}>
        {assigned.length === 0 ? (
          <><UsersIcon size={14} />+ Asignar</>
        ) : (
          <>
            <span className="flex -space-x-1.5">
              {assigned.slice(0, 3).map((u) => <span key={u.id} className="rounded-full ring-2 ring-[#2C2C2E]"><Avatar photoURL={u.photoDataUrl} displayName={u.displayName} email={u.email} size={20} /></span>)}
            </span>
            {assigned.length === 1 ? (assigned[0].displayName || assigned[0].email || '').split(' ')[0] : `${assigned.length} personas`}
          </>
        )}
      </Chip>
      <Chip onClick={() => open('due')} empty={!dueDate} tone={rel?.color && rel.color !== '#9A9A9A' ? rel.color : undefined}>
        <CalendarIcon size={14} />
        {dueDate ? (rel?.text ? rel.text.charAt(0).toUpperCase() + rel.text.slice(1) : shortDate(dueDate)) : '+ Fecha'}
      </Chip>
      {remind && <Chip onClick={() => open('remind')}><BellIcon size={14} />{shortDate(remind)}</Chip>}
      {rec && <Chip onClick={more}><ClockIcon size={14} />{rec.label}</Chip>}
      {start && <Chip onClick={more}><TimelineIcon size={14} />{shortDate(start)}{end ? ` → ${shortDate(end)}` : ''}</Chip>}
    </div>
  )
}

// ---- Hojas de opciones ----
function OptionRow({ active, onClick, left, children }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[52px] w-full items-center gap-3.5 border-t border-white/[0.07] px-2 text-left first:border-t-0 active:bg-white/[0.05]">
      {left}
      <span className="flex-1 text-[17px] text-[#F5F5F5]">{children}</span>
      {active && <span className="text-[18px] text-[#F4EEE2]">✓</span>}
    </button>
  )
}

export function OptionSheet({ title, options, value, onPick, onClose, leftOf }) {
  return (
    <BottomSheet title={title} onClose={onClose}>
      <div className="rounded-2xl bg-[#2C2C2E]/60 px-2">
        {options.map((o) => (
          <OptionRow key={o.id} active={value === o.id} left={leftOf?.(o)} onClick={() => { haptic('tap'); onPick(o.id); onClose() }}>{o.label}</OptionRow>
        ))}
      </div>
    </BottomSheet>
  )
}

export const StatusSheet = ({ value, onPick, onClose }) => (
  <OptionSheet title="Estado" options={STATUSES} value={value} onPick={onPick} onClose={onClose} leftOf={(o) => dot(o.color, 12)} />
)
export const PrioritySheet = ({ value, onPick, onClose }) => (
  <OptionSheet title="Prioridad" options={PRIORITIES} value={value} onPick={onPick} onClose={onClose} leftOf={(o) => <span style={{ color: o.color }}><FlagIcon size={17} /></span>} />
)
export const RecurrenceSheet = ({ value, onPick, onClose }) => (
  <OptionSheet title="Repetir" options={[{ id: '', label: 'No se repite' }, ...RECURRENCES]} value={value || ''} onPick={(id) => onPick(id || null)} onClose={onClose} />
)

export function AssigneeSheet({ users, assignedTo, pendingIds = [], onChange, onClose }) {
  const set = new Set(assignedTo)
  return (
    <BottomSheet title="Asignar a" onClose={onClose}>
      <div className="rounded-2xl bg-[#2C2C2E]/60 px-2">
        {users.map((u) => {
          const on = set.has(u.id)
          return (
            <OptionRow
              key={u.id}
              active={on}
              left={<Avatar photoURL={u.photoDataUrl} displayName={u.displayName} email={u.email} size={34} />}
              onClick={() => { haptic('tap'); onChange(on ? assignedTo.filter((x) => x !== u.id) : [...assignedTo, u.id]) }}
            >
              {u.displayName || u.email}
              {pendingIds.includes(u.id) && <span className="ml-2 text-[12px] text-[#E8A25A]">pendiente</span>}
            </OptionRow>
          )
        })}
      </div>
      <button type="button" onClick={onClose} className="mt-4 w-full rounded-2xl bg-[#F4EEE2] py-3.5 text-[16px] font-semibold text-[#0A0A0A] active:opacity-80">Listo</button>
    </BottomSheet>
  )
}

// ---- Calendario ----
function MonthGrid({ value, onPick }) {
  const base = value ? new Date(value) : new Date()
  const [view, setView] = useState(() => new Date(base.getFullYear(), base.getMonth(), 1))
  const cells = useMemo(() => {
    const first = new Date(view.getFullYear(), view.getMonth(), 1)
    const lead = (first.getDay() + 6) % 7 // lunes primero
    const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate()
    return [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => new Date(view.getFullYear(), view.getMonth(), i + 1))]
  }, [view])
  const today = new Date()
  const shift = (n) => setView((v) => new Date(v.getFullYear(), v.getMonth() + n, 1))
  return (
    <div>
      <div className="mb-2 flex items-center justify-between px-1">
        <p className="text-[17px] font-semibold capitalize text-[#F5F5F5]">{MONTHS[view.getMonth()]} <span className="font-normal text-[#8E8E93]">{view.getFullYear()}</span></p>
        <div className="flex gap-1">
          <button type="button" aria-label="Mes anterior" onClick={() => shift(-1)} className="flex h-10 w-10 items-center justify-center rounded-full text-[20px] text-[#F4EEE2] active:bg-white/[0.08]">‹</button>
          <button type="button" aria-label="Mes siguiente" onClick={() => shift(1)} className="flex h-10 w-10 items-center justify-center rounded-full text-[20px] text-[#F4EEE2] active:bg-white/[0.08]">›</button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[12px] text-[#8E8E93]">{['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => <span key={d} className="py-1">{d}</span>)}</div>
      <div className="grid grid-cols-7 gap-y-1">
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />
          const sel = sameDay(d, value)
          const isToday = sameDay(d, today)
          return (
            <button
              key={i}
              type="button"
              onClick={() => { haptic('tap'); onPick(d) }}
              className="mx-auto flex h-11 w-11 items-center justify-center rounded-full text-[17px] active:scale-95"
              style={{ background: sel ? '#F4EEE2' : 'transparent', color: sel ? '#0A0A0A' : '#F5F5F5', boxShadow: isToday && !sel ? 'inset 0 0 0 1.5px rgba(244,238,226,0.5)' : undefined, fontWeight: sel ? 600 : 400 }}
            >
              {d.getDate()}
            </button>
          )
        })}
      </div>
    </div>
  )
}

const plus = (n) => { const d = startOfDay(new Date()); d.setDate(d.getDate() + n); return d }
const nextMon = () => { const d = startOfDay(new Date()); d.setDate(d.getDate() + (((8 - d.getDay()) % 7) || 7)); return d }

export function DateSheet({ title, value, onPick, onClose, quick }) {
  const q = quick || [['Hoy', plus(0)], ['Mañana', plus(1)], ['Próx. lunes', nextMon()], ['En 1 semana', plus(7)]]
  return (
    <BottomSheet title={title} onClose={onClose} initial="large">
      <div className="mb-3 flex gap-2 overflow-x-auto pb-1" data-keep-scroll>
        {q.map(([label, d]) => (
          <button key={label} type="button" onClick={() => { haptic('tap'); onPick(d); onClose() }} className="flex-shrink-0 rounded-full bg-[#2C2C2E] px-4 py-2.5 text-[14px] text-[#F5F5F5] active:scale-[0.96]">{label}</button>
        ))}
      </div>
      <MonthGrid value={value} onPick={(d) => { onPick(d); onClose() }} />
      {value && (
        <button type="button" onClick={() => { onPick(null); onClose() }} className="mt-3 w-full rounded-2xl bg-[#2C2C2E] py-3.5 text-[16px] text-[#EF8A85] active:opacity-80">Quitar fecha</button>
      )}
    </BottomSheet>
  )
}
