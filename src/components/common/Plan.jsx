import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import PersonAvatar from '../chat/PersonAvatar'
import { planResults, planReady, planCalendarUrl, buildPlan, newPlanId, optionLabel, PLAN_KINDS } from '../../lib/plans'
import { haptic } from '../../lib/haptics'
import { PlusIcon, CloseIcon } from '../icons'

// Planes: la tarjeta (votar, proponer, confirmar) y el formulario para crear uno. La usan el chat y
// Comunidad; quien la usa solo pasa los datos y qué hacer con cada acción.

const Tag = ({ children, tone = '#9A9AA0' }) => (
  <span className="rounded-full px-2.5 py-[3px] text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ background: 'rgba(255,255,255,0.07)', color: tone }}>{children}</span>
)

function Faces({ uids }) {
  if (!uids.length) return null
  return (
    <span className="flex -space-x-1.5">
      {uids.slice(0, 4).map((u) => <span key={u} className="rounded-full ring-2 ring-[#1C1C1E]"><PersonAvatar uid={u} size={20} /></span>)}
      {uids.length > 4 && <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#3A3A3C] text-[10px] text-[#D1D1D6] ring-2 ring-[#1C1C1E]">+{uids.length - 4}</span>}
    </span>
  )
}

function AddOption({ q, onAdd }) {
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState('')
  const [at, setAt] = useState('')
  const [url, setUrl] = useState('')
  const field = 'min-w-0 flex-1 rounded-xl bg-white/[0.06] px-3 py-2 text-[16px] text-[#F5F5F5] outline-none placeholder:text-[#6E6E73] md:text-[14px]'
  const ok = q.kind === 'fecha' ? Boolean(at) : Boolean(label.trim())
  const submit = () => {
    if (!ok) return
    onAdd(q.kind === 'fecha' ? { id: newPlanId(), label: '', at: new Date(at).toISOString() } : { id: newPlanId(), label: label.trim(), url: url.trim() })
    setLabel(''); setAt(''); setUrl(''); setOpen(false)
  }
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="mt-1 flex items-center gap-1.5 self-start rounded-full px-2.5 py-1.5 text-[13px] text-[#9A9AA0] hover:bg-white/[0.06] hover:text-[#F4EEE2]"><PlusIcon size={11} /> Proponer {q.kind === 'fecha' ? 'otra fecha' : 'otro lugar'}</button>
  }
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 rounded-2xl bg-white/[0.04] p-2">
      {q.kind === 'fecha'
        ? <input autoFocus type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={field} />
        : <>
            <input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} placeholder="Nombre del lugar" className={field} />
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Enlace (opcional)" inputMode="url" className={field} />
          </>}
      <button type="button" onClick={submit} disabled={!ok} className="rounded-full bg-[#F5F5F5] px-3.5 py-2 text-[13px] font-semibold text-[#0A0A0A] disabled:opacity-40">Añadir</button>
      <button type="button" onClick={() => setOpen(false)} className="px-1 text-[13px] text-[#8E8E93]">Cancelar</button>
    </div>
  )
}

export function PlanCard({ plan, votes = {}, currentUid, canManage, onAction }) {
  const results = planResults(plan, votes)
  const [draft, setDraft] = useState({})
  const voting = plan.status === 'votando'
  const confirmed = plan.status === 'confirmado'
  const chosen = voting ? draft : plan.chosen || {}
  const calUrl = confirmed ? planCalendarUrl(plan) : null

  return (
    <div className="w-full min-w-[260px] max-w-[460px] rounded-[24px] bg-[#1C1C1E] p-4 text-left">
      <div className="flex items-center gap-2">
        <Tag tone={confirmed ? '#8FD6A0' : plan.status === 'cancelado' ? '#EF8A85' : '#F4EEE2'}>{confirmed ? 'Plan confirmado' : plan.status === 'cancelado' ? 'Cancelado' : 'Plan · votando'}</Tag>
        <span className="truncate text-[12px] text-[#6E6E73]">de {String(plan.createdBy || '').split(' ')[0]}</span>
      </div>
      <h3 className="mt-2.5 text-[19px] font-semibold leading-tight tracking-[-0.015em] text-[#F5F5F5]">{plan.title}</h3>
      {plan.note && <p className="mt-1 text-[14px] leading-snug text-[#9A9AA0]">{plan.note}</p>}

      {results.map((q) => (
        <div key={q.id} className="mt-4">
          <p className="mb-1.5 flex items-center justify-between text-[12px] font-medium uppercase tracking-[0.06em] text-[#8E8E93]">
            <span>{PLAN_KINDS[q.kind]?.label || q.label}</span>
            {voting && <span className="normal-case tracking-normal text-[#6E6E73]">{q.multi ? 'Puedes elegir varias' : 'Elige una'}</span>}
          </p>
          <div className="flex flex-col gap-1.5">
            {q.options.map((o) => {
              const mine = o.voters.includes(currentUid)
              const win = confirmed && plan.chosen?.[q.id] === o.id
              const picked = voting && draft[q.id] === o.id
              if (confirmed && !win) return null
              const pct = q.voters ? Math.round((o.voters.length / q.voters) * 100) : 0
              return (
                <div key={o.id} className="relative overflow-hidden rounded-[14px] bg-white/[0.05]" style={win || picked ? { boxShadow: 'inset 0 0 0 1.5px #F4EEE2' } : undefined}>
                  {!confirmed && <motion.span aria-hidden="true" className="absolute inset-y-0 left-0 bg-white/[0.07]" initial={false} animate={{ width: `${pct}%` }} transition={{ type: 'spring', stiffness: 320, damping: 36 }} />}
                  <div className="relative flex items-center gap-2.5 px-3 py-2.5">
                    <button type="button" disabled={!voting} onClick={() => { haptic('tap'); onAction({ type: 'vote', qid: q.id, optionId: o.id }) }} className="flex min-w-0 flex-1 items-center gap-2.5 text-left disabled:cursor-default">
                      {voting && <span className="flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full border-[1.5px]" style={{ borderColor: mine ? '#F4EEE2' : '#5A5A5F', background: mine ? '#F4EEE2' : 'transparent' }}>{mine && <span className="h-[7px] w-[7px] rounded-full bg-[#0A0A0A]" />}</span>}
                      <span className="min-w-0">
                        <span className="block truncate text-[15px] text-[#F5F5F5]">{o.text}</span>
                        {o.url && <a href={/^https?:/i.test(o.url) ? o.url : `https://${o.url}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="block truncate text-[12px] text-[#8E8E93] underline decoration-white/20">{o.url.replace(/^https?:\/\/(www\.)?/, '')}</a>}
                      </span>
                    </button>
                    {!confirmed && <Faces uids={o.voters} />}
                    {!confirmed && <span className="w-5 text-right text-[13px] tabular-nums text-[#9A9AA0]">{o.voters.length}</span>}
                    {voting && canManage && (
                      <button type="button" onClick={() => setDraft((d) => ({ ...d, [q.id]: picked ? undefined : o.id }))} className="flex-shrink-0 rounded-full px-2.5 py-1 text-[12px] font-medium" style={{ background: picked ? '#F4EEE2' : 'rgba(255,255,255,0.08)', color: picked ? '#0A0A0A' : '#D1D1D6' }}>{picked ? 'Elegida' : 'Elegir'}</button>
                    )}
                    {!voting && win && <span className="text-[14px] text-[#8FD6A0]">✓</span>}
                  </div>
                </div>
              )
            })}
          </div>
          {voting && <AddOption q={q} onAdd={(option) => onAction({ type: 'add', qid: q.id, option })} />}
          {voting && q.options.length === 0 && <p className="py-1 text-[13px] text-[#6E6E73]">Aún no hay opciones. Propón la primera.</p>}
        </div>
      ))}

      <AnimatePresence initial={false}>
        {(voting && canManage) && (
          <motion.div key="confirm" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <div className="mt-4 flex items-center gap-2">
              <button type="button" disabled={!planReady(plan, draft)} onClick={() => { haptic('success'); onAction({ type: 'confirm', chosen: draft }) }} className="flex-1 rounded-full bg-[#F5F5F5] py-2.5 text-[14px] font-semibold text-[#0A0A0A] disabled:opacity-35">Confirmar plan</button>
              <button type="button" onClick={() => onAction({ type: 'cancel' })} className="rounded-full px-3.5 py-2.5 text-[13px] text-[#EF8A85] hover:bg-white/[0.05]">Cancelar</button>
            </div>
            {!planReady(plan, draft) && <p className="mt-1.5 text-[12px] text-[#6E6E73]">Toca “Elegir” en una opción de cada sección para confirmarlo.</p>}
          </motion.div>
        )}
      </AnimatePresence>

      {confirmed && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {calUrl && <a href={calUrl} target="_blank" rel="noreferrer" className="rounded-full bg-[#F5F5F5] px-4 py-2 text-[13px] font-semibold text-[#0A0A0A]">Agregar a mi calendario</a>}
          {canManage && <button type="button" onClick={() => onAction({ type: 'reopen' })} className="rounded-full px-3.5 py-2 text-[13px] text-[#9A9AA0] hover:bg-white/[0.05]">Volver a votar</button>}
        </div>
      )}
      {plan.status === 'cancelado' && canManage && <button type="button" onClick={() => onAction({ type: 'reopen' })} className="mt-3 rounded-full px-3.5 py-2 text-[13px] text-[#9A9AA0] hover:bg-white/[0.05]">Reabrir</button>}
    </div>
  )
}

// Formulario para proponer un plan: título, nota, y las primeras opciones (todo lo demás lo
// pueden proponer después quienes participan).
export function PlanForm({ onPublish, onCancel, uid, name }) {
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [withLugar, setWithLugar] = useState(true)
  const [withFecha, setWithFecha] = useState(true)
  const [lugares, setLugares] = useState([{ label: '', url: '' }, { label: '', url: '' }])
  const [fechas, setFechas] = useState([{ at: '' }, { at: '' }])
  const field = 'w-full rounded-xl bg-white/[0.06] px-3 py-2 text-[16px] text-[#F5F5F5] outline-none placeholder:text-[#6E6E73] md:text-[14px]'
  const Toggle = ({ on, set, children }) => (
    <button type="button" onClick={() => set(!on)} className="rounded-full px-3.5 py-1.5 text-[13px] font-medium" style={{ background: on ? '#F4EEE2' : 'rgba(255,255,255,0.07)', color: on ? '#0A0A0A' : '#B0B0B5' }}>{children}</button>
  )
  const publish = () => {
    if (!title.trim() || (!withLugar && !withFecha)) return
    onPublish(buildPlan({ title, note, lugares, fechas: fechas.map((f) => ({ at: f.at ? new Date(f.at).toISOString() : '' })), withLugar, withFecha }, uid, name))
  }
  return (
    <div className="flex flex-col gap-3 rounded-[20px] bg-[#1C1C1E] p-4">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-semibold uppercase tracking-[0.06em] text-[#F4EEE2]">Nuevo plan</p>
        <button type="button" onClick={onCancel} aria-label="Cerrar" className="text-[#8E8E93]"><CloseIcon size={14} /></button>
      </div>
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="¿Qué quieren organizar? Ej. Cena de fin de año" maxLength={90} className={field} />
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Una nota para el equipo (opcional)" maxLength={200} className={field} />
      <div className="flex items-center gap-2"><span className="text-[13px] text-[#8E8E93]">Decidir:</span><Toggle on={withLugar} set={setWithLugar}>Lugar</Toggle><Toggle on={withFecha} set={setWithFecha}>Fecha y hora</Toggle></div>
      {withLugar && (
        <div className="flex flex-col gap-1.5">
          <p className="text-[12px] text-[#8E8E93]">Lugares posibles (los demás pueden sumar más)</p>
          {lugares.map((l, i) => (
            <div key={i} className="flex gap-2">
              <input value={l.label} onChange={(e) => setLugares((a) => a.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} placeholder={`Opción ${i + 1}`} className={field} />
              <input value={l.url} onChange={(e) => setLugares((a) => a.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} placeholder="Enlace" inputMode="url" className={`${field} max-md:hidden`} />
            </div>
          ))}
          {lugares.length < 5 && <button type="button" onClick={() => setLugares((a) => [...a, { label: '', url: '' }])} className="self-start text-[13px] text-[#9A9AA0] hover:text-[#F4EEE2]">+ Otra opción</button>}
        </div>
      )}
      {withFecha && (
        <div className="flex flex-col gap-1.5">
          <p className="text-[12px] text-[#8E8E93]">Fechas posibles</p>
          {fechas.map((f, i) => (
            <input key={i} type="datetime-local" value={f.at} onChange={(e) => setFechas((a) => a.map((x, j) => (j === i ? { at: e.target.value } : x)))} className={field} />
          ))}
          {fechas.length < 5 && <button type="button" onClick={() => setFechas((a) => [...a, { at: '' }])} className="self-start text-[13px] text-[#9A9AA0] hover:text-[#F4EEE2]">+ Otra fecha</button>}
        </div>
      )}
      <button type="button" onClick={publish} disabled={!title.trim() || (!withLugar && !withFecha)} className="rounded-full bg-[#F5F5F5] py-2.5 text-[14px] font-semibold text-[#0A0A0A] disabled:opacity-40">Publicar plan</button>
    </div>
  )
}
