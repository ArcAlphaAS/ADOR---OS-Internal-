import { useState } from 'react'
import { motion } from 'framer-motion'
import { sharedInConversation } from '../../lib/chat'
import { PlanCard, PlanForm } from '../common/Plan'
import PersonAvatar from './PersonAvatar'

// Pestañas de una conversación: Mensajes · Archivos · Fijados. Archivos y Fijados
// salen de lo que ya está cargado y de lo fijado en la conversación; no hay índices nuevos.
export function ConvTabs({ tab, onTab, fileCount, pinCount, planCount }) {
  const items = [
    { id: 'msgs', label: 'Mensajes' },
    { id: 'plans', label: 'Planes', n: planCount },
    { id: 'files', label: 'Archivos', n: fileCount },
    { id: 'pins', label: 'Fijados', n: pinCount },
  ]
  return (
    <div className="mt-2 flex items-center gap-1 max-md:mt-1 max-md:px-1" role="tablist">
      {items.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={tab === t.id}
          onClick={() => onTab(t.id)}
          className={`relative rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors duration-150 max-md:px-4 max-md:py-2 max-md:text-[14px] ${tab === t.id ? 'bg-white/[0.1] text-[#F5F5F5]' : 'text-[#8A8A8A] hover:text-[#F5F5F5]'}`}
        >
          {t.label}
          {t.n > 0 && <span className="ml-1.5 text-[11.5px] tabular-nums text-[#8A8A8A]">{t.n}</span>}
        </button>
      ))}
    </div>
  )
}

const EmptyPane = ({ text }) => (
  <div className="flex flex-1 items-center justify-center px-6 text-center text-[13.5px] text-[#8A8A8A]">{text}</div>
)

export function FilesPane({ messages, onOpenImage }) {
  const { files, links } = sharedInConversation(messages)
  if (!files.length && !links.length) return <EmptyPane text="Aún no se ha compartido nada aquí." />
  return (
    <div className="mt-3 flex-1 overflow-y-auto pb-4">
      {files.length > 0 && (
        <>
          <p className="mb-2 text-[12px] font-medium uppercase tracking-[0.1em] text-[#8A8A8A]">Imágenes</p>
          <div className="grid grid-cols-4 gap-2">
            {files.map((f) => (
              <button key={f.id} type="button" onClick={() => onOpenImage?.(f.attachment)} className="aspect-square overflow-hidden rounded-2xl bg-white/[0.05]">
                <img decoding="async" src={f.src} alt={f.name || ''} className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        </>
      )}
      {links.length > 0 && (
        <>
          <p className="mb-2 mt-5 text-[12px] font-medium uppercase tracking-[0.1em] text-[#8A8A8A]">Enlaces y documentos</p>
          <ul className="flex flex-col gap-1.5">
            {links.map((l) => (
              <li key={l.id}>
                <a href={l.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-2xl bg-white/[0.04] px-4 py-3 hover:bg-white/[0.07]">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] text-[#F0F0F0]">{l.label}</span>
                    <span className="block truncate text-[12px] text-[#8A8A8A]">{l.drive ? 'Documento oficial · Drive' : l.host}</span>
                  </span>
                  <span className="text-[#8A8A8A]">↗</span>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

export function PinsPane({ pins, onJump, onUnpin }) {
  if (!pins.length) return <EmptyPane text="Nada fijado. En un mensaje, ⋯ → Fijar." />
  return (
    <ul className="mt-3 flex flex-1 flex-col gap-2 overflow-y-auto pb-4">
      {pins.map((p) => (
        <li key={p.id} className="flex items-start gap-3 rounded-2xl bg-white/[0.04] px-4 py-3">
          <PersonAvatar uid={p.authorUid} name={p.authorName} size={28} />
          <button type="button" onClick={() => onJump(p.id)} className="min-w-0 flex-1 text-left">
            <span className="block text-[12px] text-[#8A8A8A]">{p.authorName}</span>
            <span className="mt-0.5 line-clamp-3 block text-[14px] leading-snug text-[#F0F0F0]">{p.text || 'Mensaje'}</span>
          </button>
          <button type="button" onClick={() => onUnpin(p.id)} className="text-[12px] text-[#8A8A8A] hover:text-[#F5F5F5]">Quitar</button>
        </li>
      ))}
    </ul>
  )
}

// Planes del canal o grupo: lo que sigue votándose arriba, lo confirmado por orden de fecha y lo
// pasado plegado. Sale de los mensajes cargados; la tarjeta es la misma del chat.
const planWhen = (m) => {
  const q = (m.plan.questions || []).find((x) => x.kind === 'fecha')
  const opt = q?.options.find((o) => o.id === m.plan.chosen?.[q.id])
  return opt?.at ? new Date(opt.at).getTime() : null
}

export function PlansPane({ messages, currentUid, onPlan, onCreate, canCreate = true }) {
  const [creating, setCreating] = useState(false)
  const [showPast, setShowPast] = useState(false)
  const plans = messages.filter((m) => m.plan)
  const now = Date.now()
  const voting = plans.filter((m) => m.plan.status === 'votando').sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
  const confirmed = plans.filter((m) => m.plan.status === 'confirmado' && (planWhen(m) ?? now) >= now - 3 * 3600e3).sort((a, b) => (planWhen(a) ?? Infinity) - (planWhen(b) ?? Infinity))
  const past = plans.filter((m) => !voting.includes(m) && !confirmed.includes(m))
  const Head = ({ children, n }) => <p className="mb-2 mt-5 flex items-center gap-2 text-[12px] font-medium uppercase tracking-[0.1em] text-[#8A8A8A] first:mt-0">{children}{n > 0 && <span className="rounded-full bg-white/[0.08] px-1.5 text-[11px] normal-case tracking-normal text-[#B0B0B5]">{n}</span>}</p>
  const card = (m) => (
    <motion.div key={m.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 34 }}>
      <PlanCard plan={m.plan} votes={m.planVotes} currentUid={currentUid} canManage={m.plan.createdByUid === currentUid} onAction={(a) => onPlan(m, a)} />
    </motion.div>
  )
  return (
    <div className="mt-3 flex min-h-0 flex-1 flex-col overflow-y-auto pb-6" data-keep-scroll>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[13.5px] text-[#8E8E93]">Decidan juntos dónde y cuándo.</p>
        {canCreate && !creating && <button type="button" onClick={() => setCreating(true)} className="rounded-full bg-[#F5F5F5] px-3.5 py-1.5 text-[13px] font-semibold text-[#0A0A0A]">+ Nuevo plan</button>}
      </div>
      {creating && <div className="mb-4 max-w-[460px]"><PlanForm uid={currentUid} name={onCreate?.name} onCancel={() => setCreating(false)} onPublish={(plan) => { onCreate.send(plan); setCreating(false) }} /></div>}
      {plans.length === 0 && !creating && (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <span className="text-[34px]">🗓️</span>
          <p className="mt-2 text-[16px] font-medium text-[#F5F5F5]">Aún no hay planes</p>
          <p className="mt-1 max-w-[280px] text-[13.5px] text-[#8E8E93]">Propón una cena, una salida o una reunión, y voten dónde y cuándo.</p>
        </div>
      )}
      {voting.length > 0 && <><Head n={voting.length}>Votando</Head><div className="flex flex-col gap-3">{voting.map(card)}</div></>}
      {confirmed.length > 0 && <><Head n={confirmed.length}>Confirmados</Head><div className="flex flex-col gap-3">{confirmed.map(card)}</div></>}
      {past.length > 0 && (
        <>
          <button type="button" onClick={() => setShowPast((v) => !v)} className="mt-5 flex items-center gap-2 self-start text-[12px] font-medium uppercase tracking-[0.1em] text-[#8A8A8A]">Pasados y cancelados <span className="rounded-full bg-white/[0.08] px-1.5 text-[11px] normal-case tracking-normal">{past.length}</span><span>{showPast ? '⌃' : '⌄'}</span></button>
          {showPast && <div className="mt-2 flex flex-col gap-3">{past.map(card)}</div>}
        </>
      )}
    </div>
  )
}
