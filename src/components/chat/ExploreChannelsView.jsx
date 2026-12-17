import { useState } from 'react'
import { isPrivate, ago } from '../../lib/chat'
import { GlobeIcon, SearchIcon, PlusIcon } from '../icons'
import EmptyState from '../common/EmptyState'

// Explorar canales: todos los canales de la empresa en un solo lugar, con para qué sirve cada uno,
// cuánta actividad tienen y un botón para entrar. Los privados no aparecen: solo se ven por invitación.
export default function ExploreChannelsView({ channels, unreadMap = {}, onOpen, onCreate, canCreate = true }) {
  const [q, setQ] = useState('')
  const list = channels
    .filter((c) => (c.kind || 'channel') === 'channel' && !isPrivate(c))
    .filter((c) => !q.trim() || `${c.name} ${c.description || ''}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (b.lastMessageAt?.toMillis?.() || 0) - (a.lastMessageAt?.toMillis?.() || 0))
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pb-6 pt-2">
      <div className="flex items-end justify-between gap-3 px-2">
        <div>
          <h2 className="text-[24px] font-semibold tracking-[-0.02em] text-[#F5F5F5]">Explorar canales</h2>
          <p className="mt-0.5 text-[13.5px] text-[#8E8E93]">Los espacios abiertos de ADOR. Entra al que te sirva.</p>
        </div>
        {canCreate && (
          <button type="button" onClick={onCreate} className="flex flex-shrink-0 items-center gap-1.5 rounded-full bg-[#F5F5F5] px-3.5 py-2 text-[13px] font-semibold text-[#0A0A0A]"><PlusIcon size={12} /> Nuevo canal</button>
        )}
      </div>
      <label className="mx-2 mt-4 flex items-center gap-2.5 rounded-[14px] bg-white/[0.06] px-3.5 py-2.5">
        <SearchIcon size={14} className="text-[#8E8E93]" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar un canal" aria-label="Buscar un canal" className="min-w-0 flex-1 bg-transparent text-[16px] text-[#F5F5F5] outline-none placeholder:text-[#8E8E93] md:text-[14px]" />
      </label>
      {list.length === 0 ? (
        <EmptyState Icon={GlobeIcon} className="mt-6" title={q ? 'Ningún canal coincide' : 'Aún no hay canales abiertos'} hint={q ? 'Prueba con otra palabra.' : 'Crea el primero: por ejemplo #general o uno por área.'} />
      ) : (
        <div className="mx-2 mt-4 divide-y divide-white/[0.06] overflow-hidden rounded-[20px] bg-white/[0.04]">
          {list.map((c) => {
            const unread = unreadMap[c.id]
            const last = c.lastMessageAt?.toMillis?.()
            return (
              <button key={c.id} type="button" onClick={() => onOpen(c)} className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.04] active:bg-white/[0.07]">
                <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-[13px] bg-[#2C2C2E] text-[20px] text-[#F4EEE2]">#</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[16px] font-medium text-[#F5F5F5]">{c.name}</span>
                    {unread && <span className="h-2 w-2 flex-shrink-0 rounded-full bg-[#F4EEE2]" />}
                  </span>
                  <span className="mt-0.5 block truncate text-[13.5px] text-[#8E8E93]">{c.description || 'Sin descripción todavía'}</span>
                  <span className="mt-0.5 block text-[12px] text-[#6E6E73]">{last ? `Último mensaje ${ago(last)}` : 'Sin mensajes todavía'} · Toda la empresa</span>
                </span>
                <span className="flex-shrink-0 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-[13px] font-medium text-[#F4EEE2]">Abrir</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
