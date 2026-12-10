import { useEffect, useState } from 'react'
import { subscribeUserProfile, setNotifyPref } from '../../lib/firestore'
import { NOTIFY_PREFS, prefOn } from '../../lib/notifyPrefs'
import { notifyFail } from '../../lib/notifyFail'
import { haptic } from '../../lib/haptics'

// "Qué avisos recibir": un interruptor por tipo de aviso push. Es por persona (vale en todos sus
// dispositivos) y no cambia lo que ves dentro de ADOR OS: la campana y los contadores siguen igual.
function Switch({ on, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onChange}
      className="relative h-[28px] w-[48px] flex-shrink-0 rounded-full transition-colors duration-200"
      style={{ background: on ? '#4CAF50' : 'rgba(255,255,255,0.18)' }}
    >
      <span className="absolute top-[2px] h-6 w-6 rounded-full bg-white shadow transition-transform duration-200" style={{ left: 2, transform: `translateX(${on ? 20 : 0}px)` }} />
    </button>
  )
}

export default function NotifyPrefs({ user, phone = false }) {
  const [profile, setProfile] = useState(null)
  useEffect(() => (user?.uid && user.uid !== 'preview' ? subscribeUserProfile(user.uid, setProfile) : undefined), [user?.uid])
  if (!user?.uid || user.uid === 'preview') return null
  const toggle = (id) => {
    haptic('tap')
    setNotifyPref(user.uid, id, !prefOn(profile, id)).catch(notifyFail)
  }
  return (
    <div className={phone ? '' : 'ador-glass overflow-hidden rounded-2xl'}>
      {NOTIFY_PREFS.map((p, i) => (
        <div key={p.id} className={`flex items-center justify-between gap-4 ${phone ? 'px-5 py-3' : 'px-4 py-3'} ${i ? 'border-t border-white/[0.06]' : ''}`}>
          <span className="min-w-0">
            <span className={`block ${phone ? 'text-[16px]' : 'text-[13.5px]'} text-[#F5F5F5]`}>{p.label}</span>
            <span className={`mt-0.5 block ${phone ? 'text-[12.5px]' : 'text-[12px]'} leading-snug text-[#8A8A8A]`}>{p.hint}</span>
          </span>
          <Switch on={prefOn(profile, p.id)} onChange={() => toggle(p.id)} label={p.label} />
        </div>
      ))}
    </div>
  )
}
