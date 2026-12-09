import { useEffect, useState } from 'react'
import { faceLockSupported, faceLockOn, enableFaceLock, disableFaceLock } from '../../lib/faceLock'

// Interruptor "Face ID para desbloquear" (solo aparece si el dispositivo tiene biometría).
export default function FaceLockToggle({ user, large = false }) {
  const [supported, setSupported] = useState(false)
  const [on, setOn] = useState(() => faceLockOn(user?.uid))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    faceLockSupported().then(setSupported)
  }, [])
  if (!supported || !user?.uid) return null
  const toggle = async () => {
    setMsg('')
    if (on) {
      disableFaceLock(user.uid)
      setOn(false)
      return
    }
    setBusy(true)
    const ok = await enableFaceLock(user.uid, user.email || user.displayName)
    setBusy(false)
    setOn(ok)
    if (!ok) setMsg('No se pudo activar. Inténtalo de nuevo.')
  }
  return (
    <div className={large ? 'px-5 py-3.5' : 'ador-glass rounded-2xl p-3'}>
      <div className="flex items-center justify-between gap-4">
        <span className="min-w-0">
          <span className={`block ${large ? 'text-[16px] text-[#F5F5F5]' : 'text-[13px] font-medium text-[#F5F5F5]'}`}>Face ID para desbloquear</span>
          <span className="mt-0.5 block text-[12px] leading-snug text-[#8A8A8A]">Tras la pantalla de reposo, pide Face ID (o tu huella) para volver a entrar.</span>
          {msg && <span className="mt-1 block text-[12px] text-[#EF8A88]">{msg}</span>}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          disabled={busy}
          onClick={toggle}
          className="relative h-[28px] w-[48px] flex-shrink-0 rounded-full transition-colors duration-200 disabled:opacity-60"
          style={{ background: on ? '#4CAF50' : 'rgba(255,255,255,0.18)' }}
        >
          <span className="absolute top-[2px] h-6 w-6 rounded-full bg-white shadow transition-transform duration-200" style={{ left: 2, transform: `translateX(${on ? 20 : 0}px)` }} />
        </button>
      </div>
    </div>
  )
}
