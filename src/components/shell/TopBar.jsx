import { subscribeMyPresence, subscribeUserProfile } from '../../lib/firestore'
import { presenceOf } from '../../lib/chat'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { SearchIcon, BellIcon, ChevronDownIcon } from '../icons'
import Logo from '../Logo'
import NotificationCenter from './NotificationCenter'
import BirthdayCenter, { greetBirthday } from './BirthdayCenter'
import ProfileMenu from './ProfileMenu'
import PhoneProfile from './PhoneProfile'
import { useArchivedNotifications } from '../../hooks/useArchivedNotifications'
import usePhone from '../../hooks/usePhone'
import { MODULE_LABELS, moduleColor } from '../../lib/moduleColors'
import ProfileModal from './ProfileModal'
import SettingsModal from './SettingsModal'
import SearchResults from './SearchResults'
import PhoneSearch from './PhoneSearch'
import Avatar from './Avatar'
import useSeasonsOff from '../../hooks/useSeasons'
import { useClientNotifications } from '../../hooks/useClientNotifications'
import { useTaskNotifications } from '../../hooks/useTaskNotifications'
import { useChatNotifications } from '../../hooks/useChatNotifications'
import { useCommunityNotifications } from '../../hooks/useCommunityNotifications'
import { useTaskAlerts } from '../../hooks/useTaskAlerts'
import { useNewsAttention } from '../../hooks/useNews'
import { useTodaysBirthdays } from '../../hooks/useTodaysBirthdays'
import { useUserPhoto } from '../../hooks/useUserPhoto'
import { useGlobalSearch } from '../../hooks/useGlobalSearch'

// Shared easing for the top-bar's layout reflows (search opening, profile
// pill expanding) — a symmetric ease-in-out curve reads as smoother/more
// deliberate than a pure ease-out, which front-loads all the motion into the
// first ~100ms and reads as an abrupt snap. `type: 'tween'` is required here:
// Framer Motion's `layout` prop defaults to a spring for size/position
// animations and silently ignores a plain duration/ease transition otherwise.
const REFLOW_TRANSITION = { type: 'tween', duration: 0.35, ease: [0.65, 0, 0.35, 1] }

const PRIMARY_MODULES = [
  { id: 'inicio', label: 'Inicio' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'objetivos', label: 'Objetivos' },
  { id: 'clientes', label: 'Clientes' },
  { id: 'finanzas', label: 'Finanzas' },
]

// First name + first surname only, ignoring any middle names.
function shortFullName(user) {
  const raw = user?.displayName || user?.email?.split('@')[0] || 'Usuario'
  return raw.trim().split(/\s+/).slice(0, 2).join(' ')
}


const PHONE_TITLES = { workspace: 'Workspace', objetivos: 'Objetivos', clientes: 'Clientes', finanzas: 'Finanzas', calendario: 'Calendario', conocimiento: 'Conocimiento', chat: 'Comunicación', news: 'News', directorio: 'Directorio', admin: 'Administración', inicio: 'Inicio' }

function PillTabs({ activeModule, onNavigate, canSee }) {
  const [hover, setHover] = useState(null)
  return (
    <nav className="ador-glass ador-grain flex items-center gap-1 rounded-full p-1" onMouseLeave={() => setHover(null)}>
      {PRIMARY_MODULES.filter((item) => canSee(item.id)).map((item) => {
        const active = activeModule === item.id
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            onMouseEnter={() => setHover(item.id)}
            className="relative rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors duration-200"
            style={{ color: active ? '#F5F5F5' : hover === item.id ? '#F5F5F5' : '#888888' }}
          >
            {hover === item.id && !active && (
              <motion.span
                layoutId="topbar-hover-pill"
                className="absolute inset-0 rounded-full bg-white/[0.08]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ type: 'spring', stiffness: 520, damping: 38, opacity: { duration: 0.15 } }}
              />
            )}
            {active && (
              <motion.span
                layoutId="topbar-active-pill"
                className="absolute inset-0 rounded-full bg-white/[0.14]"
                transition={{ duration: 0.25, ease: 'easeOut' }}
              />
            )}
            <span className="relative">{item.label}</span>
          </button>
        )
      })}
    </nav>
  )
}

function SearchToggle({ onNavigate, uid, canSee }) {
  const phone = usePhone()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [rect, setRect] = useState(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef(null)
  const raw = useGlobalSearch(query, uid)
  // A member never sees results from modules they can't open (Finanzas…).
  const groups = raw.groups.map((g) => ({ ...g, items: g.items.filter((i) => canSee(i.target[0])) })).filter((g) => g.items.length)
  const results = { ...raw, groups, hasResults: groups.length > 0 }
  const flat = groups.flatMap((g) => g.items)

  const close = () => {
    setOpen(false)
    setQuery('')
  }

  const openSearch = () => {
    setOpen(true)
    requestAnimationFrame(() => {
      if (inputRef.current) setRect(inputRef.current.getBoundingClientRect())
    })
  }

  useEffect(() => {
    if (!open) return
    const measure = () => {
      if (inputRef.current) setRect(inputRef.current.getBoundingClientRect())
    }
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [open])

  const goTo = (moduleId, focus) => {
    onNavigate(moduleId, focus)
    close()
  }
  const choose = (item) => goTo(item.target[0], item.target[1])

  return (
    <motion.div layout="position" transition={REFLOW_TRANSITION} className="flex items-center">
      {phone && (
        <AnimatePresence>
          {open && <PhoneSearch query={query} setQuery={setQuery} results={results} onSelect={choose} onClose={close} />}
        </AnimatePresence>
      )}
      <AnimatePresence>
        {open && !phone && (
          <motion.input
            key="search-input"
            ref={inputRef}
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: typeof window !== 'undefined' && window.innerWidth < 640 ? 150 : 220, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={REFLOW_TRANSITION}
            autoFocus
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActiveIndex(0)
            }}
            placeholder="Buscar en todo ADOR OS…"
            onBlur={close}
            onKeyDown={(e) => {
              if (e.key === 'Escape') return close()
              if (!flat.length) return
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActiveIndex((i) => (i + 1) % flat.length)
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActiveIndex((i) => (i - 1 + flat.length) % flat.length)
              } else if (e.key === 'Enter') {
                e.preventDefault()
                choose(flat[Math.min(activeIndex, flat.length - 1)])
              }
            }}
            className="ador-glass mr-2 rounded-full px-4 py-1.5 text-[13px] text-[#F5F5F5] placeholder:text-[#8A8A8A] outline-none"
          />
        )}
      </AnimatePresence>
      <button
        type="button"
        onClick={() => (open ? close() : openSearch())}
        className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-[#888888] transition-colors duration-150 hover:bg-white/[0.06] hover:text-[#F5F5F5]"
      >
        <SearchIcon size={16} />
      </button>

      <AnimatePresence>
        {open && !phone && query.trim() && (
          <SearchResults
            results={results}
            anchorRect={rect}
            activeIndex={activeIndex}
            onSelect={choose}
          />
        )}
      </AnimatePresence>
    </motion.div>
  )
}

// Two independent, click-driven states (no hover): `expanded` reveals
// name/role/chevron and stays open until clicked again — not a hover
// tooltip. `menuOpen` (only reachable once expanded, via the chevron) shows
// the actual Mi Perfil/Configuración/Cerrar Sesión dropdown. This pill lives
// in normal flex flow (not portaled) so its growth pushes the search/bell
// icons left instead of covering them — this container is a plain flex row,
// not a shrink-wrapped rounded-full capsule, so it doesn't hit the
// width-leak bug described in Sidebar.jsx. Only the dropdown itself is
// portaled, since it needs to float above everything at a viewport-anchored
// position.
// Aro de temporada alrededor de la foto: fino, nítido y quieto (sin giro ni brillos), solo en fechas especiales.
//   diciembre → rojo, dorado y verde · julio → rojo y blanco (Perú) · Semana Santa y octubre (Mes morado) → morado.
// El resto del año es un aro marfil. El interruptor de temporada de Administración → Datos quita solo los colores.
function easterSunday(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(y, month - 1, day)
}
function seasonRing(now = new Date()) {
  const m = now.getMonth(), t = new Date(now.getFullYear(), m, now.getDate()).getTime()
  if (m === 11) return 'conic-gradient(from 0deg, #6B0A18 0deg, #C8102E 180deg, #FF5468 300deg, #6B0A18 360deg)'
  if (m === 6) return 'conic-gradient(#D91023 0deg 180deg, #F5F5F5 180deg 360deg)'
  const easter = easterSunday(now.getFullYear()).getTime()
  const holy = t >= easter - 7 * 86400000 && t <= easter // Domingo de Ramos → Domingo de Resurrección
  if (m === 9 || holy) return 'conic-gradient(from 0deg, #4A2A78 0deg, #8E63CC 200deg, #C9B0F0 320deg, #4A2A78 360deg)'
  return null
}
function XmasFrame({ children, statusColor = null }) {
  const off = useSeasonsOff()
  // Siempre hay aro: marfil el resto del año, de color en las fechas especiales. Gira muy despacio (a lo Apple).
  const ring = (statusColor && `conic-gradient(from 0deg, ${statusColor}66, ${statusColor} 50%, ${statusColor}66 100%)`) || (!off && seasonRing()) || 'conic-gradient(from 0deg, #6E6A62, #F4EEE2 45%, #6E6A62 100%)'
  return (
    <span className="relative inline-flex">
      <span
        aria-hidden
        className="ador-ring pointer-events-none absolute inset-0 rounded-full"
        style={{
          background: ring,
          WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.5px))',
          mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.5px))',
        }}
      />
      <span className="inline-flex" style={{ transform: 'scale(0.82)' }}>{children}</span>
    </span>
  )
}

function ProfileTrigger({ user, expanded, onToggleExpanded, menuOpen, onToggleMenu, onCloseAll, onSelect, onNavigate, isAdmin }) {
  const triggerRef = useRef(null)
  const [rect, setRect] = useState(null)
  const [myPresence, setMyPresence] = useState(null)
  useEffect(() => subscribeMyPresence(user?.uid, setMyPresence), [user?.uid])
  const myStatus = presenceOf(myPresence)
  const photoURL = useUserPhoto(user?.uid, user?.photoURL)

  // Measured continuously (not just while the menu is open) so ProfileMenu
  // can stay permanently mounted — see that file for why: a backdrop-filter
  // layer built fresh on every open visibly takes the browser a couple of
  // frames to render at full blur, however carefully the entrance animation
  // is sequenced. Keeping it mounted (hidden via opacity/pointer-events
  // instead of unmounting) means the layer is already composited by the
  // time it needs to appear.
  useEffect(() => {
    const measure = () => {
      if (triggerRef.current) setRect(triggerRef.current.getBoundingClientRect())
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [expanded, menuOpen])

  // Collapses the pill when expanded-but-menu-closed and the user clicks
  // elsewhere. When the menu IS open, its own full-screen backdrop already
  // handles outside clicks (and closes both states via onCloseAll).
  useEffect(() => {
    if (!expanded || menuOpen) return
    const handleClick = (e) => {
      if (triggerRef.current && !triggerRef.current.contains(e.target)) onCloseAll()
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [expanded, menuOpen, onCloseAll])

  const name = shortFullName(user)
  const role = 'Fundador'

  return (
    <>
      {/* CLAUDE.md §1/§11: this box's `layout` animation (it grows from a
          bare 32px avatar circle into the full name+role pill) is a
          transform under the hood — combining that with `.ador-glass`'s
          backdrop-filter on the SAME element is the exact bug documented
          there (Chromium/WebKit can stop compositing, or visibly re-resolve,
          the blur while the element is transforming). This one was missed
          when the other 13 files got split. Outer motion.div owns the
          layout/transform + hit area only; the inner plain div owns the
          glass surface, unanimated. */}
      <motion.div
        ref={triggerRef}
        layout
        onClick={onToggleExpanded}
        transition={REFLOW_TRANSITION}
        className="cursor-pointer overflow-hidden rounded-full"
        style={{ minHeight: 40 }}
      >
        <div className="flex h-full items-center overflow-hidden rounded-full bg-white/[0.07] transition-colors duration-200 hover:bg-white/[0.1]">
          <AnimatePresence initial={false}>
            {expanded && (
              <motion.span
                key="info"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="flex items-center gap-1.5 whitespace-nowrap py-1.5 pl-3.5"
              >
                <span className="leading-tight">
                  <span className="block text-[13px] font-semibold text-[#F5F5F5]">{name}</span>
                  <span className="block text-[11px] text-[#888888]">{role}</span>
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onToggleMenu()
                  }}
                  className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-[#888888] transition-colors duration-150 hover:bg-white/[0.08] hover:text-[#F5F5F5]"
                >
                  <ChevronDownIcon
                    size={14}
                    style={{
                      transform: menuOpen ? 'rotate(180deg)' : 'none',
                      transition: 'transform 150ms ease-out',
                    }}
                  />
                </button>
              </motion.span>
            )}
          </AnimatePresence>
          <span className="relative m-1 flex flex-shrink-0">
            <XmasFrame statusColor={['dnd', 'focus', 'meeting'].includes(myStatus.status) ? myStatus.color : null}><Avatar photoURL={photoURL} displayName={user?.displayName} email={user?.email} size={32} /></XmasFrame>
            {myStatus.color && ['dnd', 'focus', 'meeting'].includes(myStatus.status) && (
              <span title={myStatus.label} className="absolute bottom-[0.5px] right-[0.5px] h-[8px] w-[8px] rounded-full ring-[1.5px] ring-black" style={{ background: myStatus.color }} />
            )}
          </span>
        </div>
      </motion.div>

      {rect &&
        createPortal(
          <>
            {menuOpen && (
              <div className="fixed inset-0 z-[998]" onClick={onCloseAll} />
            )}
            {/* Permanently mounted (never unmounted) once first measured —
                see ProfileMenu.jsx for why: visibility toggles via its own
                `open` prop instead, so the backdrop-filter layer stays warm
                across opens rather than being rebuilt from scratch (and
                visibly popping in) every time. */}
            <ProfileMenu user={user} anchorRect={rect} open={menuOpen} onClose={onCloseAll} onSelect={onSelect} onNavigate={onNavigate} isAdmin={isAdmin} />
          </>,
          document.body
        )}
    </>
  )
}

export default function TopBar({
  user,
  onSignOut,
  onUpdateDisplayName,
  onResetPassword,
  activeModule,
  onNavigate,
  onShowOnboarding,
  access = { isAdmin: true, canSee: () => true },
  navHidden = false,
  scrolled = false,
}) {
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifRect, setNotifRect] = useState(null)
  const [profileExpanded, setProfileExpanded] = useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [activeModal, setActiveModal] = useState(null) // null | 'profile' | 'settings' | 'phoneProfile'
  const phone = usePhone()
  const bellRef = useRef(null)
  const birthdays = useTodaysBirthdays()
  const clientNotifications = useClientNotifications()
  const taskNotifications = useTaskNotifications(user?.uid)
  // Chat items lead: a mention or a direct message is someone waiting on
  // you right now; deadlines and client reminders are slower-moving.
  const chatNotifications = useChatNotifications(user?.uid, onNavigate)
  const news = useNewsAttention(user?.uid, onNavigate)
  const communityNotifications = useCommunityNotifications(user?.uid, onNavigate)
  const taskAlerts = useTaskAlerts(user?.uid, onNavigate)
  const [myProfile, setMyProfile] = useState(null)
  useEffect(() => (user?.uid && user.uid !== 'preview' ? subscribeUserProfile(user.uid, setMyProfile) : undefined), [user?.uid])
  const profileNudge = myProfile?.profileNudge && !myProfile.photoDataUrl
    ? [{ key: `nudge:${myProfile.profileNudge.at?.toMillis?.() || 0}`, at: myProfile.profileNudge.at?.toMillis?.() || 0, text: `📷 ${myProfile.profileNudge.by || 'Tu equipo'} te recuerda añadir tu foto de perfil`, time: '', onClick: () => setActiveModal('profile') }]
    : []
  // Cumpleaños de hoy: se quedan en la campana todo el día (aunque la tarjeta se cierre sola).
  const birthdayItems = birthdays.map((p) => ({
    key: `bday:${p.uid}:${new Date().toDateString()}`,
    text: p.uid === user?.uid ? '🎂 Hoy es tu cumpleaños. ¡Feliz día!' : `🎂 Hoy cumple años ${p.displayName}`,
    time: 'hoy',
    ...(p.uid === user?.uid ? {} : { onClick: () => greetBirthday(user, p, onNavigate) }),
  }))
  const tag = (kind) => (i) => ({ ...i, kind })
  const notifications = [
    ...chatNotifications.map(tag('chat')),
    ...birthdayItems.map(tag('community')),
    ...profileNudge.map(tag('task')),
    ...taskAlerts.map(tag('task')),
    ...news.items.map(tag('news')),
    ...communityNotifications.map(tag('community')),
    ...taskNotifications.map(tag('task')),
    ...clientNotifications.map(tag('client')),
  ]
  const { isArchived, archive, restore } = useArchivedNotifications(user?.uid)
  const inbox = notifications.filter((n) => !isArchived(n))
  const archivedItems = notifications.filter((n) => isArchived(n))
  const hasUnreadNotifications = inbox.length > 0
  // El número sobre el icono de la app (pantalla de inicio / Dock), como en
  // Instagram: solo lo que te lleva a algo (chat, tareas, anuncios, comunidad),
  // no los recordatorios diarios de fechas. Instalada, iOS 16.4+ / Android.
  const badgeCount = inbox.filter((n) => n.onClick).length
  // La campana se menea un instante cuando llega un aviso nuevo (no con los que ya estaban al
  // cargar la app: se espera unos segundos a que lleguen los datos).
  const bellGlyph = useRef(null)
  const bellMountedAt = useRef(Date.now())
  const prevInbox = useRef(inbox.length)
  useEffect(() => {
    const was = prevInbox.current
    prevInbox.current = inbox.length
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (inbox.length > was && Date.now() - bellMountedAt.current > 6000 && !reduce) {
      bellGlyph.current?.animate?.(
        [{ transform: 'rotate(0deg)' }, { transform: 'rotate(15deg)' }, { transform: 'rotate(-12deg)' }, { transform: 'rotate(7deg)' }, { transform: 'rotate(-3deg)' }, { transform: 'rotate(0deg)' }],
        { duration: 640, easing: 'ease-in-out' }
      )
    }
  }, [inbox.length])
  useEffect(() => {
    if (!('setAppBadge' in navigator) || user?.uid === 'preview') return
    const set = badgeCount > 0 ? navigator.setAppBadge(badgeCount) : navigator.clearAppBadge()
    set?.catch?.(() => {})
    navigator.serviceWorker?.controller?.postMessage({ type: 'ador-badge', count: badgeCount })
  }, [badgeCount, user?.uid])

  const closeProfileAll = () => {
    setProfileExpanded(false)
    setProfileMenuOpen(false)
  }

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape') return
      setNotifOpen(false)
      closeProfileAll()
      setActiveModal(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  const toggleNotif = () => setNotifOpen((v) => !v)

  // Measured on mount (not just on open) so NotificationCenter can stay
  // permanently mounted — see that file for why.
  useEffect(() => {
    const measure = () => {
      if (bellRef.current) setNotifRect(bellRef.current.getBoundingClientRect())
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  const handleMenuSelect = (id) => {
    if (id === 'logout') onSignOut?.()
    else if (id === 'perfil') setActiveModal('profile')
    else if (id === 'config') setActiveModal('settings')
    else if (id === 'admin') onNavigate('admin')
    else if (id === 'tour') onShowOnboarding?.()
  }

  return (
    <header
      className="ador-topbar pointer-events-none absolute inset-x-0 top-0 z-40 flex w-full items-center justify-between gap-3 px-4 pt-[env(safe-area-inset-top)] lg:grid lg:grid-cols-3 lg:px-5 [&>*]:pointer-events-auto"
      style={{ height: 'calc(64px + env(safe-area-inset-top, 0px))' }}
    >
      {/* Al desplazarte, el contenido se funde en negro bajo la barra en vez de cruzarse con sus pestañas. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 hidden transition-opacity duration-300 lg:block" style={{ height: 96, opacity: scrolled && !navHidden ? 1 : 0, background: 'linear-gradient(to bottom, rgba(0,0,0,0.94) 0%, rgba(0,0,0,0.78) 55%, rgba(0,0,0,0) 100%)' }} />
      {/* Teléfono: mientras bajas, la barra se despeja y el nombre de la sección queda arriba al centro,
          como el título compacto de iPhone. Tocarlo vuelve al inicio. */}
      <AnimatePresence>
        {phone && navHidden && scrolled && PHONE_TITLES[activeModule] && (
          <motion.div key="compact-title" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8, transition: { duration: 0.15 } }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }} className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <button type="button" onClick={() => document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' })} className="pointer-events-auto rounded-full bg-black/60 px-5 py-2 text-[15px] font-semibold text-[#F5F5F5] backdrop-blur-xl">
              {PHONE_TITLES[activeModule]}
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* "ADOR OS" — the wordmark's bottom edge is the letters' baseline
          (see Logo.jsx), so "OS" sits on the same line. It used to have
          0.3em tracking, which read as "O S". */}
      {/* En teléfono el nombre lleva la misma cápsula translúcida que tu foto,
          la campana y la búsqueda, para que no flote suelto sobre el contenido.
          El movimiento va en el contenedor y el desenfoque en el hijo: juntos
          en un mismo elemento se pierde el blur (CLAUDE.md §11). */}
      <motion.div
        animate={{ opacity: navHidden ? 0 : 1, y: navHidden ? -16 : 0 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="justify-self-start"
        aria-label="ADOR OS"
      >
        <div className="flex items-center max-lg:h-[40px] max-lg:rounded-full max-lg:bg-black/55 max-lg:px-4 max-lg:backdrop-blur-xl">
          {/* Las letras de "ADOR" ocupan solo 21 de las 27,45 unidades de alto de su
              imagen (el resto es aire): a 13 px de alto sus mayúsculas miden ~9,9 px.
              "OS" a 13,7 px tiene mayúsculas de ~9,9 px, y ambos se apoyan en la misma
              línea base: mismo tamaño y alineados. */}
          <span className="flex items-baseline gap-[6px]">
            <Logo size={13} />
            <span className="font-semibold leading-none text-[#9A9A9A]" style={{ fontSize: 13.7, letterSpacing: '0.04em' }}>
              OS
            </span>
          </span>
        </div>
      </motion.div>

      {/* Below 1024px these tabs live in the bottom bar (BottomNav). */}
      <motion.div
        animate={{ opacity: navHidden ? 0 : 1, y: navHidden ? -16 : 0 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        style={{ pointerEvents: navHidden ? 'none' : 'auto' }}
        className="hidden justify-self-center lg:block"
      >
        <PillTabs activeModule={activeModule} onNavigate={onNavigate} canSee={access.canSee} />
      </motion.div>

      <motion.div layout="position" transition={REFLOW_TRANSITION} className="justify-self-end lg:pr-3">
        <div className={`flex items-center gap-2 rounded-full p-1 transition-[background-color,backdrop-filter] duration-300 ${navHidden ? 'bg-transparent' : 'bg-black/55 backdrop-blur-xl'}`}>
        <div className={`flex items-center gap-2 transition-opacity duration-200 ${navHidden ? 'pointer-events-none opacity-0' : 'opacity-100'}`} aria-hidden={navHidden}>
        <SearchToggle onNavigate={onNavigate} uid={user?.uid} canSee={access.canSee} />

        <BirthdayCenter birthdays={birthdays} user={user} onNavigate={onNavigate} />

        <motion.div layout="position" transition={REFLOW_TRANSITION} className="relative">
          <button
            ref={bellRef}
            type="button"
            onClick={toggleNotif}
            className="relative flex h-8 w-8 items-center justify-center rounded-full text-[#888888] transition-colors duration-150 hover:bg-white/[0.06] hover:text-[#F5F5F5]"
          >
            <span ref={bellGlyph} className="inline-flex" style={{ transformOrigin: '50% 16%' }}><BellIcon size={18} /></span>
            {hasUnreadNotifications && (
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#E05252]" />
            )}
          </button>

          {notifOpen &&
            createPortal(
              <div className="fixed inset-0 z-[998]" onClick={() => setNotifOpen(false)} />,
              document.body
            )}
          {/* Permanently mounted, visibility toggles via `open` — see
              NotificationCenter.jsx. */}
          <NotificationCenter items={inbox} archivedItems={archivedItems} onArchive={archive} onRestore={restore} anchorRect={notifRect} open={notifOpen} onItemClick={() => setNotifOpen(false)} />
        </motion.div>

        </div>

        <ProfileTrigger
          user={user}
          expanded={profileExpanded}
          onToggleExpanded={() => (phone ? setActiveModal('phoneProfile') : profileExpanded ? closeProfileAll() : setProfileExpanded(true))}
          menuOpen={profileMenuOpen}
          onToggleMenu={() => setProfileMenuOpen((v) => !v)}
          onCloseAll={closeProfileAll}
          onSelect={handleMenuSelect}
          onNavigate={onNavigate}
          isAdmin={access.isAdmin}
        />
        </div>
      </motion.div>

      <AnimatePresence>
        {activeModal === 'phoneProfile' && (
          <PhoneProfile
            key="phone-profile"
            user={user}
            isAdmin={access.isAdmin}
            onClose={() => setActiveModal(null)}
            onEditProfile={() => setActiveModal('profile')}
            onResetPassword={onResetPassword}
            onShowOnboarding={() => { setActiveModal(null); onShowOnboarding?.() }}
            onAdmin={() => { setActiveModal(null); onNavigate('admin') }}
            onSignOut={() => { setActiveModal(null); onSignOut?.() }}
            onNavigate={onNavigate}
          />
        )}
        {activeModal === 'profile' && (
          <ProfileModal
            key="profile-modal"
            user={user}
            onClose={() => setActiveModal(null)}
            onSave={onUpdateDisplayName}
          />
        )}
        {activeModal === 'settings' && (
          <SettingsModal
            key="settings-modal"
            user={user}
            onClose={() => setActiveModal(null)}
            onResetPassword={onResetPassword}
            onShowOnboarding={onShowOnboarding}
          />
        )}
      </AnimatePresence>
    </header>
  )
}
