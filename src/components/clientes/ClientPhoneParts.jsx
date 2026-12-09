import BottomSheet from '../common/BottomSheet'
import Avatar from '../shell/Avatar'
import { haptic } from '../../lib/haptics'
import { OptionSheet } from '../workspace/TaskPhoneParts'
import { STAGES, stageColor, stageLabel, daysSince, contactDate, collectionProgress, currencyPEN as pen } from '../../lib/clientStages'
import { UsersIcon, CalendarIcon, FileIcon } from '../icons'

// La ficha de un cliente en celular, con el mismo lenguaje que la de una tarea: píldoras con lo
// esencial (etapa, quién lo lleva, último contacto, cobro) que abren hojas desde abajo.

function Chip({ onClick, empty, tone, children }) {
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

export function ClientChips({ client, owner, open, goTab }) {
  const days = daysSince(contactDate(client))
  const money = collectionProgress(client)
  const pct = money.total > 0 ? Math.min(100, Math.round((money.received / money.total) * 100)) : 0
  const stale = days !== null && days >= 14
  return (
    <div className="flex flex-wrap gap-2 pt-4">
      <Chip onClick={() => open('stage')}>
        <span className="h-[9px] w-[9px] flex-shrink-0 rounded-full" style={{ background: stageColor(client.stage) }} />
        {stageLabel(client.stage)}
      </Chip>
      <Chip onClick={() => open('owner')} empty={!owner}>
        {owner ? (
          <>
            <Avatar photoURL={owner.photoDataUrl} displayName={owner.displayName} email={owner.email} size={20} />
            {(owner.displayName || owner.email || '').split(' ')[0]}
          </>
        ) : (
          <><UsersIcon size={14} />+ Responsable</>
        )}
      </Chip>
      <Chip onClick={() => goTab('historial')} tone={stale ? '#E05252' : undefined}>
        <CalendarIcon size={14} />
        {days === null ? 'Sin contacto' : days === 0 ? 'Contactado hoy' : `Hace ${days} ${days === 1 ? 'día' : 'días'}`}
      </Chip>
      {money.total > 0 && (
        <Chip onClick={() => goTab('pagos')} tone={money.overdue ? '#E05252' : undefined}>
          <FileIcon size={14} />
          {money.overdue ? 'Pago atrasado' : `${pen.format(money.received)} · ${pct}%`}
        </Chip>
      )}
    </div>
  )
}

export const StageSheet = ({ value, onPick, onClose }) => (
  <OptionSheet
    title="Etapa"
    options={STAGES.map((s) => ({ id: s.id, label: s.label }))}
    value={value}
    onPick={onPick}
    onClose={onClose}
    leftOf={(o) => <span className="h-3 w-3 flex-shrink-0 rounded-full" style={{ background: stageColor(o.id) }} />}
  />
)

export function OwnerSheet({ users, value, onPick, onClose }) {
  return (
    <BottomSheet title="¿Quién lo lleva?" onClose={onClose}>
      <div className="rounded-2xl bg-[#2C2C2E]/60 px-2">
        {users.map((u) => (
          <button
            key={u.id}
            type="button"
            onClick={() => { haptic('tap'); onPick(u.id); onClose() }}
            className="flex min-h-[52px] w-full items-center gap-3.5 border-t border-white/[0.07] px-2 text-left first:border-t-0 active:bg-white/[0.05]"
          >
            <Avatar photoURL={u.photoDataUrl} displayName={u.displayName} email={u.email} size={34} />
            <span className="flex-1 text-[17px] text-[#F5F5F5]">{u.displayName || u.email}</span>
            {value === u.id && <span className="text-[18px] text-[#F4EEE2]">✓</span>}
          </button>
        ))}
      </div>
    </BottomSheet>
  )
}
