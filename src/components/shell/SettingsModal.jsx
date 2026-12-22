import { useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import PushNotificationsCard from './PushNotificationsCard'
import Avatar from './Avatar'
import { useUserPhoto } from '../../hooks/useUserPhoto'
import { SPRING } from '../../lib/motion'
import { useEscape } from '../../hooks/useEscape'
import NotifyPrefs from './NotifyPrefs'
import FaceLockToggle from '../common/FaceLockToggle'
import ReadReceiptsToggle from '../common/ReadReceiptsToggle'
import VoiceQualityPicker from '../common/VoiceQualityPicker'
import { IDLE_KEY, IDLE_OPTIONS, readIdlePref } from '../../hooks/useIdleLock'

function Section({ title, children }) {
  return (
    <section>
      <h3 className="mb-2 px-1 text-[11px] font-medium uppercase tracking-[0.12em] text-[#8A8A8A]">{title}</h3>
      {children}
    </section>
  )
}

function IdlePicker() {
  const [pref, setPref] = useState(readIdlePref)
  const pick = (id) => {
    setPref(id)
    try { localStorage.setItem(IDLE_KEY, id) } catch { /* sin almacenamiento: queda en auto */ }
  }
  return (
    <div className="ador-glass rounded-2xl p-3">
      <div className="flex gap-1 rounded-xl bg-white/[0.05] p-1">
        {IDLE_OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => pick(o.id)}
            className={`flex-1 rounded-lg px-2 py-1.5 text-[12.5px] font-medium transition-colors duration-150 ${pref === o.id ? 'bg-white/[0.14] text-[#F5F5F5]' : 'text-[#B5B5B5] hover:text-white'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <p className="mt-2.5 px-1 text-[12px] leading-snug text-[#8A8A8A]">
        Si te alejas un rato, al volver te recibe con lo que importa ahora. Auto: 5 min en celular y 10 en escritorio. No interrumpe si estás escribiendo.
      </p>
    </div>
  )
}

// Filas agrupadas con divisores, como los ajustes de iOS.
function Group({ children }) {
  return <div className="ador-glass divide-y divide-white/[0.07] overflow-hidden rounded-2xl">{children}</div>
}

function Row({ title, hint, onClick, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-white/[0.05] disabled:opacity-60"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] text-[#F5F5F5]">{title}</span>
        <span className="mt-0.5 block text-[12px] text-[#8A8A8A]">{hint}</span>
      </span>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#767676" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
    </button>
  )
}

export default function SettingsModal({ user, onClose, onResetPassword, onShowOnboarding }) {
  useEscape(onClose)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const photo = useUserPhoto(user?.uid, user?.photoURL)

  const handleResetPassword = async () => {
    if (!user?.email) return
    setError('')
    setStatus('')
    setSending(true)
    try {
      await onResetPassword(user.email)
      setStatus('Te enviamos un correo para restablecer tu contraseña.')
    } catch {
      setError('No pudimos enviar el correo.')
    } finally {
      setSending(false)
    }
  }

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[10px]"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98 }}
        transition={SPRING}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ador-modal-surface ador-grain w-[min(400px,calc(100vw-32px))] max-h-[calc(100dvh-48px)] overflow-y-auto rounded-[28px] p-7">
          <div className="flex items-center gap-3.5">
            <Avatar photoURL={photo} displayName={user?.displayName} email={user?.email} size={46} />
            <div className="min-w-0">
              <h2 className="truncate text-[17px] font-semibold text-[#F5F5F5]">{user?.displayName || 'Configuración'}</h2>
              <p className="truncate text-[12.5px] text-[#8A8A8A]">{user?.email}</p>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-5">
            <Section title="Avisos">
              <PushNotificationsCard user={user} />
            </Section>

            <Section title="Qué avisos recibir">
              <NotifyPrefs user={user} />
              <p className="mt-2 px-1 text-[12px] leading-snug text-[#8A8A8A]">Es para las notificaciones del teléfono o la computadora. Dentro de ADOR OS, la campana sigue mostrándote todo.</p>
            </Section>

            <Section title="Notas de voz">
              <div className="ador-glass rounded-2xl p-3"><VoiceQualityPicker /></div>
            </Section>

            <Section title="Pantalla de reposo">
              <div className="mb-3"><FaceLockToggle user={user} /></div>
              <div className="mb-3"><ReadReceiptsToggle user={user} /></div>
              <IdlePicker />
            </Section>

            <Section title="Ayuda y cuenta">
              <Group>
                <Row
                  title="Conoce ADOR OS"
                  hint="Un repaso rápido de cada módulo"
                  onClick={() => {
                    onClose()
                    onShowOnboarding()
                  }}
                />
                <Row title="Cambiar contraseña" hint="Te enviaremos un correo para restablecerla" onClick={handleResetPassword} disabled={sending} />
              </Group>
              {status && <p className="mt-2 px-1 text-[12px] text-[#9A9A9A]">{status}</p>}
              {error && <p className="mt-2 px-1 text-[12px] text-[#D98A86]">{error}</p>}
            </Section>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-[13px] text-[#888888] transition-colors hover:text-[#F5F5F5]"
            >
              Cerrar
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>,
    document.body
  )
}
