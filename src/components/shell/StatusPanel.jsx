import { useState } from 'react'
import { setStatusMode, setDndSchedule } from '../../lib/firestore'
import { presenceOf } from '../../lib/chat'
import { STATUS_KINDS, DURATIONS, DAYS_LABEL, untilFor } from '../../lib/statusCore'
import { notifyFail } from '../../lib/notifyFail'
import { useToast } from '../../hooks/useToast'

// Selector de estado, el mismo en la barra de perfil, en Comunicación y en el teléfono.
// Cuatro estados (sin emojis, con iconos de línea), duración en fichas bajo el estado elegido,
// una línea que explica qué cambia, y un horario opcional de No molestar.
const ICONS = {
  available: <path d="M8.5 12.5l2.4 2.4 4.6-5.4M12 21a9 9 0 100-18 9 9 0 000 18z" />,
  focus: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="0.8" fill="currentColor" /></>,
  dnd: <path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z" />,
  ooo: <><rect x="4" y="8" width="16" height="11" rx="2.5" /><path d="M9 8V6.5A1.5 1.5 0 0110.5 5h3A1.5 1.5 0 0115 6.5V8M4 13h16" /></>,
}
const Icon = ({ kind, color }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{ICONS[kind]}</svg>
)

function currentKind(p) {
  if (p.status === 'focus') return 'focus'
  if (p.status === 'dnd') return p.kind === 'ooo' ? 'ooo' : 'dnd'
  return 'available'
}

const GROUPS = [
  { title: 'Disponibilidad', kinds: ['available'] },
  { title: 'Concentración', kinds: ['focus', 'dnd'] },
  { title: 'Ausencia', kinds: ['ooo'] },
]

export default function StatusPanel({ uid, presence, onDone, big = false }) {
  const showToast = useToast()
  const p = presenceOf(presence)
  const active = currentKind(p)
  const [open, setOpen] = useState(null) // estado cuyas duraciones se muestran
  const [schedOpen, setSchedOpen] = useState(false)
  const sched = presence?.schedule || { on: false, from: '20:00', to: '08:00', days: 'all' }
  const row = big ? 'min-h-[52px] px-3 text-[16px]' : 'min-h-[44px] px-2.5 text-[13px]'

  const apply = (kind, until) => {
    setStatusMode(uid, kind, until).catch(notifyFail)
    const meta = STATUS_KINDS[kind]
    showToast(kind === 'available' ? 'Estás disponible.' : `${meta.label}${until ? ` activado` : ''}.`)
    onDone?.()
  }
  const saveSched = (patch) => setDndSchedule(uid, { ...sched, ...patch }).catch(notifyFail)

  return (
    <div className="flex flex-col gap-3">
      {p.status === 'meeting' && (
        <p className="rounded-xl bg-[#A78BDA]/10 px-3 py-2 text-[12px] leading-snug text-[#C9B6EC]">{p.label}. Se pone solo mientras tengas un evento en tu Google Calendar.</p>
      )}
      {GROUPS.map((g) => (
        <div key={g.title}>
          <p className={`px-2 pb-1 text-[11px] font-medium uppercase tracking-[0.06em] text-[#8A8A8A] ${big ? 'text-[12px]' : ''}`}>{g.title}</p>
          <div className="flex flex-col">
            {g.kinds.map((k) => {
              const meta = STATUS_KINDS[k]
              const isActive = active === k
              const expanded = open === k
              return (
                <div key={k}>
                  <button
                    type="button"
                    onClick={() => (k === 'available' ? apply('available', null) : setOpen(expanded ? null : k))}
                    className={`flex w-full items-center gap-3 rounded-xl text-left text-[#EDEDED] transition-colors duration-150 hover:bg-white/[0.06] ${row}`}
                  >
                    <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full" style={{ background: `${meta.color}1F` }}>
                      <Icon kind={k} color={meta.color} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block">{meta.label}</span>
                      {(isActive || expanded) && <span className="block text-[11.5px] leading-snug text-[#8E8E93]">{isActive && k !== 'available' ? p.label : meta.blurb}</span>}
                    </span>
                    {isActive && <span className="text-[14px] text-[#F4EEE2]">✓</span>}
                  </button>
                  {expanded && (
                    <div className="ml-10 mr-1 mt-1 mb-2 flex flex-wrap gap-1.5">
                      <p className="mb-0.5 w-full text-[11.5px] leading-snug text-[#8E8E93]">{meta.blurb}</p>
                      {DURATIONS[k].map(([label, opt]) => (
                        <button key={label} type="button" onClick={() => apply(k, untilFor(opt))} className="rounded-full bg-white/[0.08] px-3 py-1.5 text-[12px] font-medium text-[#E8E8E8] transition-colors hover:bg-white/[0.16]">{label}</button>
                      ))}
                      {k === 'ooo' && (
                        <label className="flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3 py-1 text-[12px] text-[#E8E8E8]">
                          Vuelvo el
                          <input type="date" min={new Date().toISOString().slice(0, 10)} onChange={(e) => e.target.value && apply('ooo', new Date(`${e.target.value}T09:00:00`))} className="bg-transparent text-[12px] outline-none [color-scheme:dark]" />
                        </label>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ))}

      <div className="border-t border-white/[0.07] pt-2">
        <button type="button" onClick={() => setSchedOpen((v) => !v)} className={`flex w-full items-center gap-3 rounded-xl text-left text-[#EDEDED] hover:bg-white/[0.06] ${row}`}>
          <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[13px] text-[#C9C9C9]">◷</span>
          <span className="min-w-0 flex-1">
            <span className="block">Horario de No molestar</span>
            <span className="block text-[11.5px] text-[#8E8E93]">{sched.on ? `${sched.from} – ${sched.to} · ${DAYS_LABEL[sched.days] || DAYS_LABEL.all}` : 'Desactivado'}</span>
          </span>
          <span className="text-[11px] text-[#8E8E93]">{schedOpen ? '▴' : '▾'}</span>
        </button>
        {schedOpen && (
          <div className="ml-10 mr-1 mt-1 flex flex-col gap-2.5 pb-1">
            <p className="text-[11.5px] leading-snug text-[#8E8E93]">Cada día, en ese horario, ADOR OS te pone en No molestar solo. Funciona aunque no tengas la app abierta.</p>
            <label className="flex items-center gap-2.5 text-[12.5px] text-[#E4E4E4]">
              <input type="checkbox" checked={!!sched.on} onChange={(e) => saveSched({ on: e.target.checked })} className="h-4 w-4 accent-[#F4EEE2]" />
              Activar horario
            </label>
            <div className="flex items-center gap-2 text-[12.5px] text-[#C9C9C9]">
              De
              <input type="time" value={sched.from} onChange={(e) => saveSched({ from: e.target.value })} className="rounded-lg bg-white/[0.08] px-2 py-1 text-[#F5F5F5] outline-none [color-scheme:dark]" />
              a
              <input type="time" value={sched.to} onChange={(e) => saveSched({ to: e.target.value })} className="rounded-lg bg-white/[0.08] px-2 py-1 text-[#F5F5F5] outline-none [color-scheme:dark]" />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(DAYS_LABEL).map(([id, label]) => (
                <button key={id} type="button" onClick={() => saveSched({ days: id })} className="rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors" style={{ background: (sched.days || 'all') === id ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.06)', color: (sched.days || 'all') === id ? '#F5F5F5' : '#A8A8AD' }}>{label}</button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
