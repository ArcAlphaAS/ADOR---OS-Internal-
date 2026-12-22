import { motion } from 'framer-motion'
import { CalendarIcon, BookIcon, MessageIcon, GlobeIcon, ContactsIcon, SparkleIcon } from '../icons'

// Comunidad no longer has its own nav slot — merged into News as a second
// tab (Anuncios/Comunidad), direct user request: the only real difference
// between the two was tone (formal vs. informal), not audience, so two
// separate entries was more navigation than the distinction was worth at
// 3-founder scale. See NewsModule.jsx.
const NAV_ITEMS = [
  { id: 'calendario', label: 'Calendario', Icon: CalendarIcon },
  { id: 'conocimiento', label: 'Conocimiento', short: 'Wiki', Icon: BookIcon },
  { id: 'chat', label: 'Comunicación', short: 'Chat', Icon: MessageIcon },
  { id: 'news', label: 'News', Icon: GlobeIcon },
  { id: 'directorio', label: 'Directorio', short: 'Personas', Icon: ContactsIcon },
]

// Icon plus a short label, so nothing has to be discovered by hovering. The
// full module name stays available as the native title.
function NavButton({ label, short, Icon, active, accent, onClick, badge }) {
  const color = active ? '#F5F5F5' : accent ? '#F4EEE2' : '#9A9A9E'
  return (
    <button
      type="button"
      onClick={onClick}
      title={badge > 0 ? `${label} · ${badge} sin leer` : label}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      className="relative flex h-[52px] w-[72px] flex-col items-center justify-center gap-1 rounded-2xl transition-colors duration-150 hover:bg-white/[0.06]"
      style={{ color }}
    >
      {active && <motion.span layoutId="sidebar-active-pill" className="absolute inset-0 rounded-2xl bg-white/[0.12]" transition={{ duration: 0.2 }} />}
      <Icon size={19} className="relative" />
      <span className="relative text-[11px] leading-none">{short || label}</span>
      {badge > 0 && (
        <span className="absolute right-3 top-0.5 flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[#F4EEE2] px-1 text-[9.5px] font-semibold text-[#1C1A16]">
          {badge > 9 ? '9+' : badge}
        </span>
      )}
    </button>
  )
}

export default function Sidebar({ activeModule, onNavigate, badges = {}, canSee = () => true }) {
  return (
    // Hidden below 1024px — phones and iPad portrait use BottomNav instead.
    <div className="hidden h-full w-[100px] flex-shrink-0 items-center justify-center lg:flex">
      <nav
        className="ador-glass ador-grain flex flex-col items-center gap-1 rounded-[30px] px-1.5 py-4"
        style={{ boxShadow: '0 20px 40px -16px rgba(0,0,0,0.5)' }}
      >
        <img decoding="async" src="/logo.svg" alt="ADOR" style={{ height: 28 }} className="mb-1" />

        {NAV_ITEMS.filter((item) => canSee(item.id)).map((item) => (
          <NavButton
            key={item.id}
            {...item}
            active={activeModule === item.id}
            badge={badges[item.id]}
            onClick={() => onNavigate(item.id)}
          />
        ))}

        {canSee('ador-ia') && <div className="my-1 h-px w-6 bg-white/[0.08]" />}

        {canSee('ador-ia') && <NavButton
          id="ador-ia"
          label="ADOR IA"
          Icon={SparkleIcon}
          accent
          active={activeModule === 'ador-ia'}
          onClick={() => onNavigate('ador-ia')}
        />}
      </nav>
    </div>
  )
}
