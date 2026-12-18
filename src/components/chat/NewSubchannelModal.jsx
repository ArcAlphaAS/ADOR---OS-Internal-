import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import PersonAvatar from './PersonAvatar'
import { userLabel, normalizeChannelName } from '../../lib/chat'
import { subscribeProyectosInternos, subscribeClients } from '../../lib/firestore'
import { workstreamId } from '../../lib/workspace'
import { SPRING } from '../../lib/motion'
import usePhone from '../../hooks/usePhone'

// Subcanal: un espacio dentro de un canal, para un proyecto o iniciativa concreta. Tiene sus
// propios miembros (solo quienes participan) y puede ligarse a un Proyecto Interno o Intervención.
export default function NewSubchannelModal({ parent, users, currentUid, existingNames, onClose, onCreate }) {
  const phone = usePhone()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [members, setMembers] = useState([])
  const [ws, setWs] = useState('')
  const [options, setOptions] = useState([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let proyectos = []
    let clients = []
    const push = () => setOptions([
      ...proyectos.map((p) => ({ id: workstreamId('proyecto', p.id), label: p.name, kind: 'Proyecto interno' })),
      ...clients.filter((c) => c.stage === 'intervencion_activa' && !c.lost && !c.completed).map((c) => ({ id: workstreamId('intervencion', c.id), label: c.name, kind: 'Intervención' })),
    ])
    const a = subscribeProyectosInternos((l) => { proyectos = l; push() })
    const b = subscribeClients((l) => { clients = l; push() })
    return () => { a?.(); b?.() }
  }, [])

  const normalized = normalizeChannelName(name)
  const duplicate = existingNames.includes(normalized)
  const canSave = normalized && !duplicate && !saving
  const toggle = (uid) => setMembers((m) => (m.includes(uid) ? m.filter((x) => x !== uid) : [...m, uid]))
  const save = async () => {
    if (!canSave) return
    setSaving(true)
    try {
      await onCreate({ kind: 'channel', name: normalized, description: description.trim(), visibility: 'private', memberUids: members, parentId: parent.id, workstreamId: ws || null })
    } finally { setSaving(false) }
  }
  const field = 'w-full rounded-xl bg-white/[0.06] px-3.5 py-2.5 text-[16px] text-[#F5F5F5] outline-none placeholder:text-[#6E6E73] md:text-[14px]'
  const people = users.filter((u) => u.id !== currentUid)

  return createPortal(
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className={`fixed inset-0 z-50 flex bg-black/55 backdrop-blur-[6px] ${phone ? 'items-end' : 'items-center justify-center p-6'}`} onClick={onClose}>
      <motion.div initial={phone ? { y: '100%' } : { opacity: 0, scale: 0.96 }} animate={phone ? { y: 0 } : { opacity: 1, scale: 1 }} transition={SPRING} onClick={(e) => e.stopPropagation()} className={`${phone ? 'w-full' : 'w-full max-w-[460px]'}`}>
        <div className={`ador-modal-surface max-h-[88dvh] overflow-y-auto p-5 ${phone ? 'rounded-t-[30px] bg-[#1C1C1E]' : 'rounded-[24px]'}`}>
          <h2 className="text-[20px] font-semibold tracking-[-0.015em] text-[#F5F5F5]">Nuevo subcanal</h2>
          <p className="mt-0.5 text-[13.5px] text-[#8E8E93]">Dentro de #{parent.name}. Privado: solo entran quienes elijas.</p>
          <div className="mt-4 flex flex-col gap-3">
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre (ej. rediseño-propuesta)" className={field} />
            {duplicate && <p className="-mt-1 text-[12.5px] text-[#EF8A85]">Ya existe un canal con ese nombre.</p>}
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="¿Para qué es? (opcional)" maxLength={160} className={field} />
            <label className="flex flex-col gap-1">
              <span className="text-[12px] text-[#8E8E93]">Ligar a un proyecto (opcional)</span>
              <select value={ws} onChange={(e) => setWs(e.target.value)} className={field}>
                <option value="">Ninguno</option>
                {options.map((o) => <option key={o.id} value={o.id}>{o.label} · {o.kind}</option>)}
              </select>
            </label>
            <div>
              <p className="mb-1.5 text-[12px] text-[#8E8E93]">Miembros ({members.length + 1})</p>
              <div className="max-h-[200px] overflow-y-auto rounded-2xl bg-white/[0.04]">
                {people.map((u) => {
                  const on = members.includes(u.id)
                  return (
                    <button key={u.id} type="button" onClick={() => toggle(u.id)} className="flex w-full items-center gap-3 border-t border-white/[0.06] px-3 py-2.5 text-left first:border-t-0 active:bg-white/[0.05]">
                      <PersonAvatar uid={u.id} size={28} />
                      <span className="flex-1 truncate text-[15px] text-[#F5F5F5]">{userLabel(u)}</span>
                      <span className="flex h-5 w-5 items-center justify-center rounded-full border-[1.5px] text-[12px]" style={{ borderColor: on ? '#F4EEE2' : '#5A5A5F', background: on ? '#F4EEE2' : 'transparent', color: '#0A0A0A' }}>{on ? '✓' : ''}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
          <div className="mt-5 flex gap-2">
            <button type="button" onClick={onClose} className="flex-1 rounded-full bg-white/[0.08] py-3 text-[15px] text-[#F5F5F5]">Cancelar</button>
            <button type="button" onClick={save} disabled={!canSave} className="flex-1 rounded-full bg-[#F5F5F5] py-3 text-[15px] font-semibold text-[#0A0A0A] disabled:opacity-40">{saving ? 'Creando…' : 'Crear subcanal'}</button>
          </div>
        </div>
      </motion.div>
    </motion.div>,
    document.body
  )
}
