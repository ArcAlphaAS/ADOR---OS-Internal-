import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { SHEET } from '../../lib/motion'
import { haptic } from '../../lib/haptics'
import { moduleColor } from '../../lib/moduleColors'
import SmoothHeight from '../common/SmoothHeight'
import { useSheetDrag } from '../../hooks/useSheetDrag'
import { useSheetScale } from '../../hooks/useSheetScale'
import {
  HomeIcon,
  LayersIcon,
  MessageIcon,
  ContactsIcon,
  MoreIcon,
  TargetIcon,
  WalletIcon,
  CalendarIcon,
  BookIcon,
  GlobeIcon,
  SparkleIcon,
  UsersIcon,
  LockIcon,
} from '../icons'

// Phone and iPad-portrait navigation (below 1024px): the top pill tabs and
// the floating side capsule don't fit, so the four most-used modules sit in
// an iOS-style tab bar at the bottom and everything else is behind "Más"
// (a sheet that slides up). Only modules this person's role can open appear.
const PRIMARY = [
  { id: 'inicio', label: 'Inicio', Icon: HomeIcon },
  { id: 'workspace', label: 'Workspace', Icon: LayersIcon },
  { id: 'chat', label: 'Chat', Icon: MessageIcon },
  { id: 'clientes', label: 'Clientes', Icon: UsersIcon },
]

const MORE = [
  { id: 'objetivos', label: 'Objetivos', hint: 'Metas del trimestre y cómo vamos', Icon: TargetIcon },
  { id: 'finanzas', label: 'Finanzas', hint: 'Caja, cobros y movimientos', Icon: WalletIcon },
  { id: 'calendario', label: 'Calendario', hint: 'Tus reuniones y tareas del día', Icon: CalendarIcon },
  { id: 'conocimiento', label: 'Conocimiento', hint: 'Documentos, marcos y reglas', Icon: BookIcon },
  { id: 'news', label: 'News', hint: 'Anuncios y comunidad de ADOR', Icon: GlobeIcon },
  { id: 'directorio', label: 'Directorio', hint: 'Personas, equipos y roles', Icon: ContactsIcon },
  { id: 'ador-ia', label: 'ADOR IA', hint: 'Pregunta o pide que haga algo', Icon: SparkleIcon },
  { id: 'admin', label: 'Administración', hint: 'Accesos, plantillas y datos', Icon: LockIcon },
]

// iOS-style tab: icon with its name underneath; the active one sits on a soft grey pill.
function Tab({ label, Icon, active, badge, spin, onClick }) {
  return (
    <button type="button" onClick={() => { haptic(); onClick() }} aria-label={label} title={label} className="relative flex flex-1 items-center justify-center">
      {/* Se hunde al tocar y vuelve con un resorte, como un botón físico. */}
      <motion.span
        whileTap={{ scale: 0.8 }}
        transition={{ type: 'spring', stiffness: 600, damping: 22 }}
        className="relative flex h-[52px] w-full max-w-[68px] flex-col items-center justify-center gap-[3px] rounded-full"
        style={{ color: active ? '#F5F5F5' : '#8E8E93', transition: 'color 200ms ease-out' }}
      >
        {/* One white circle that slides between tabs (shared layoutId) instead of each tab fading its own. */}
        {active && (
          <motion.span
            layoutId="bottomnav-active-circle"
            className="absolute inset-0 rounded-full bg-white/[0.12]"
            transition={{ type: 'spring', stiffness: 520, damping: 38 }}
          />
        )}
        {/* El icono rebota al volverse el activo. */}
        <motion.span
          key={active ? 'on' : 'off'}
          initial={active ? { scale: 0.6, rotate: -14 } : false}
          animate={{ scale: 1, rotate: spin ?? 0 }}
          transition={{ type: 'spring', stiffness: 460, damping: 14 }}
          className="relative flex"
        >
          <Icon size={21} />
        </motion.span>
        <span className="relative text-[10.5px] font-medium leading-none">{label}</span>
        {badge > 0 && (
          <motion.span
            key={badge}
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 520, damping: 15 }}
            className="absolute right-2 top-0.5 flex h-[16px] min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold text-[#1C1A16] ring-2 ring-[#1C1C1E]"
            style={{ background: '#F4EEE2' }}
          >
            {badge > 9 ? '9+' : badge}
          </motion.span>
        )}
      </motion.span>
    </button>
  )
}

export default function BottomNav({ activeModule, onNavigate, canSee, badges = {} }) {
  const [moreOpen, setMoreOpen] = useState(false)
  const [query, setQuery] = useState('')
  const primary = PRIMARY.filter((m) => canSee(m.id))
  const more = MORE.filter((m) => canSee(m.id))
  const moreActive = more.some((m) => m.id === activeModule)

  // Tapping the tab you're already on scrolls back to the top, like every
  // iPhone app — the page itself and any list inside it that's scrolled.
  const go = (id) => {
    setMoreOpen(false)
    setQuery('')
    if (id === activeModule) return scrollToTop()
    onNavigate(id)
  }

  useSheetScale(moreOpen)
  const sheet = useSheetDrag(() => setMoreOpen(false), moreOpen)
  // Cada apertura empieza en su sitio: el desplazamiento del arrastre anterior no se arrastra.
  useEffect(() => { if (moreOpen) sheet.y.set(0) }, [moreOpen]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {/* A floating capsule just above the home indicator, not a
          full-width bar — the way Apple's own newer apps do it. */}
      {createPortal(
      <>
      {/* El contenido se funde en negro al pasar bajo la barra, en vez de cruzarse con ella. */}
      <div aria-hidden className="ador-bottomnav ador-hide-on-kb pointer-events-none fixed inset-x-0 bottom-0 z-[44] h-28 bg-gradient-to-t from-black via-black/70 to-transparent lg:hidden" />
      <nav
        className="ador-bottomnav ador-hide-on-kb fixed inset-x-3 z-[46] flex h-16 items-center rounded-full border border-white/[0.08] bg-[#1C1C1E]/90 px-2 shadow-[0_10px_30px_rgba(0,0,0,0.55)] backdrop-blur-xl lg:hidden"
        style={{ bottom: 'calc(max(8px, calc(var(--sab) - 22px)) - var(--ios-gap, 0px))' }}
      >
        {primary.map((m) => (
          <Tab key={m.id} {...m} active={activeModule === m.id && !moreOpen} badge={badges[m.id]} onClick={() => go(m.id)} />
        ))}
        {more.length > 0 && <Tab label="Más" Icon={MoreIcon} spin={moreOpen ? 90 : 0} active={moreActive || moreOpen} badge={more.reduce((n, m) => n + (badges[m.id] || 0), 0)} onClick={() => setMoreOpen((v) => !v)} />}
      </nav>
      </>,
      document.body
      )}

      {/* El desenfoque vive fuera de AnimatePresence: aparece con la hoja y se quita en el instante de cerrar
          (si esperaba a que terminara la animación de salida, se quedaba un segundo). */}
      {moreOpen && createPortal(<div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[45] backdrop-blur-[6px] lg:hidden" />, document.body)}
      {createPortal(
        <AnimatePresence>
          {moreOpen && (
            <motion.div key="more" className="fixed inset-0 z-[45] lg:hidden" onClick={() => setMoreOpen(false)}>
              <motion.div className="absolute inset-0" style={{ opacity: sheet.backdrop }}>
                <motion.div className="absolute inset-0" initial={{ backgroundColor: 'rgba(0,0,0,0)' }} animate={{ backgroundColor: 'rgba(0,0,0,0.45)' }} exit={{ backgroundColor: 'rgba(0,0,0,0)' }} transition={{ duration: 0.18 }} />
              </motion.div>
              <motion.div
                initial={{ y: 40 }}
                animate={{ y: 0 }}
                exit={{ y: 120, opacity: 0, transition: { duration: 0.18, ease: [0.4, 0, 1, 1] } }}
                transition={SHEET}
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-x-3 mx-auto max-w-[460px]"
                style={{ bottom: 'calc(max(8px, calc(var(--sab) - 22px)) - var(--ios-gap, 0px) + 74px)' }}
              >
                <motion.div ref={sheet.sheetRef} data-sheet-managed style={{ y: sheet.y }} className="ador-modal-surface rounded-[30px] px-3.5 pb-3.5 pt-3">
                  <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
                  <MoreContent scrollRef={sheet.scrollRef} more={more} query={query} setQuery={setQuery} activeModule={activeModule} badges={badges} onGo={(id) => { haptic(); go(id) }} />
                </motion.div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  )
}


// Grupos de la hoja «Más»: cada módulo en el lugar que le toca, ADOR IA arriba como acceso propio.
const GROUPS = [
  { title: 'Trabajo', ids: ['objetivos', 'finanzas', 'calendario'] },
  { title: 'Conocimiento y comunidad', ids: ['conocimiento', 'news', 'directorio'] },
  { title: 'Sistema', ids: ['admin'] },
]
// Iconos de aplicación como en iOS: un cuadrado de esquinas suaves con degradado vivo y el símbolo en blanco.
const TILE = {}
const GRAPHITE = ['#3A3A3D', '#262628']
const Squircle = ({ id, size = 56, radius = 13, tint, children }) => {
  const [a, b] = TILE[id] || GRAPHITE
  return (
    <span className="relative flex flex-shrink-0 items-center justify-center " style={{ color: tint || '#F4EEE2', width: size, height: size, borderRadius: radius, background: `linear-gradient(160deg, ${a}, ${b})`, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08)' }}>
      {children}
    </span>
  )
}
const SPR = { type: 'spring', stiffness: 420, damping: 26 }

function MoreContent({ scrollRef, more, query, setQuery, activeModule, badges, onGo }) {
  const q = query.trim().toLowerCase()
  const match = (m) => !q || `${m.label} ${m.hint}`.toLowerCase().includes(q)
  const byId = Object.fromEntries(more.map((m) => [m.id, m]))
  const ia = byId['ador-ia'] && match(byId['ador-ia']) ? byId['ador-ia'] : null
  const groups = GROUPS.map((g) => ({ ...g, items: g.ids.map((id) => byId[id]).filter((m) => m && match(m)) })).filter((g) => g.items.length)
  // Un solo retraso por grupo (no por icono): la hoja aparece como un bloque, sin que cada icono "parpadee".
  const delay = () => 0
  return (
    <div ref={scrollRef} className="flex max-h-[68vh] flex-col gap-3.5 overflow-y-auto overflow-x-hidden pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style={{ overscrollBehavior: 'contain' }}>
      <motion.label initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }} className="flex items-center gap-2.5 rounded-[14px] bg-white/[0.07] px-3.5 py-2.5">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8E8E93" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4-4" /></svg>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar módulo" aria-label="Buscar módulo" className="min-w-0 flex-1 bg-transparent text-[16px] text-[#F5F5F5] outline-none placeholder:text-[#8E8E93]" />
      </motion.label>

      <SmoothHeight>
        <div className="flex flex-col gap-3.5">
      {ia && (
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...SPR, delay: delay(0) }}
          whileTap={{ scale: 0.97 }}
          onClick={() => onGo(ia.id)}
          className="flex items-center gap-3.5 rounded-[22px] bg-gradient-to-br from-[#2A2830] to-[#1C1C1E] p-4 text-left"
        >
          <motion.span animate={{ rotate: [0, 10, -7, 0] }} transition={{ duration: 4, repeat: Infinity, repeatDelay: 3, ease: 'easeInOut' }} className="flex">
            <Squircle id="ador-ia" tint={moduleColor('ador-ia')} size={48} radius={12}><ia.Icon size={24} /></Squircle>
          </motion.span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-semibold text-[#F5F5F5]">ADOR IA</span>
            <span className="block text-[12.5px] leading-snug text-[#A8A29A]">{ia.hint}</span>
          </span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8E8E93" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
        </motion.button>
      )}

      {groups.map((g, gi) => (
        <section key={g.title}>
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: delay(gi + 1) }} className="mb-2 px-1 text-[12.5px] font-medium text-[#8E8E93]">{g.title}</motion.p>
          <div className={`grid gap-2 ${g.items.length === 1 ? 'grid-cols-1' : 'grid-cols-[repeat(3,minmax(0,1fr))]'}`}>
            {g.items.map((m) => {
              const on = activeModule === m.id
              return (
                <motion.button
                  key={m.id}
                  type="button"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...SPR, delay: delay(gi + 1) }}
                  whileTap={{ scale: 0.9 }}
                  onClick={() => onGo(m.id)}
                  className={`flex items-center ${g.items.length === 1 ? 'flex-row gap-3.5 rounded-[20px] bg-[#232325] px-4 py-3 text-left' : 'flex-col gap-2 px-1 py-1.5 text-center'}`}
                >
                  <span className="relative" style={on ? { filter: 'drop-shadow(0 0 0 #fff)' } : undefined}>
                    <span className="block rounded-[14px]" style={on ? { boxShadow: '0 0 0 2.5px #F5F5F5' } : undefined}>
                      <Squircle id={m.id} tint={on ? undefined : moduleColor(m.id)} size={g.items.length === 1 ? 44 : 64} radius={g.items.length === 1 ? 11 : 15}><m.Icon size={g.items.length === 1 ? 21 : 28} /></Squircle>
                    </span>
                    {badges[m.id] > 0 && (
                      <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 520, damping: 15 }} className="absolute -right-1.5 -top-1.5 flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-[#FF5A4F] px-1 text-[10.5px] font-bold text-white ring-2 ring-[#1C1C1E]">
                        {badges[m.id] > 9 ? '9+' : badges[m.id]}
                      </motion.span>
                    )}
                  </span>
                  <span className={`block text-[12px] font-medium leading-tight text-[#F5F5F5] ${g.items.length === 1 ? 'text-[14px]' : 'w-full'}`}>{m.label}</span>
                </motion.button>
              )
            })}
          </div>
        </section>
      ))}

      {!ia && groups.length === 0 && <p className="py-6 text-center text-[13.5px] text-[#8E8E93]">Ningún módulo coincide con «{query}».</p>}
        </div>
      </SmoothHeight>
    </div>
  )
}

function scrollToTop() {
  const main = document.querySelector('main')
  if (!main) return
  // Message threads read bottom-up — they're marked data-keep-scroll and left alone.
  const scrolled = [main, ...main.querySelectorAll('*')].filter((el) => el.scrollTop > 0 && !el.closest('[data-keep-scroll]'))
  for (const el of scrolled) el.scrollTo({ top: 0, behavior: 'smooth' })
}
