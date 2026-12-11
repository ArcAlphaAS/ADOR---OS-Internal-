import { useEffect, useState } from 'react'
import { getUserProfile, saveUserProfile } from '../../lib/firestore'
import { notifyFail } from '../../lib/notifyFail'

// "Confirmación de lectura" opcional, como WhatsApp: si la apagas, nadie ve cuándo leíste
// y tú tampoco ves cuándo leen los demás. Los mensajes marcados como Importantes siempre piden confirmación.
export default function ReadReceiptsToggle({ user, large = false }) {
  const [on, setOn] = useState(true)
  useEffect(() => {
    if (!user?.uid || user.uid === 'preview') return
    getUserProfile(user.uid).then((p) => setOn(p?.readReceipts !== false)).catch(() => {})
  }, [user?.uid])
  if (!user?.uid) return null
  const toggle = () => {
    const next = !on
    setOn(next)
    saveUserProfile(user.uid, { readReceipts: next }).catch((e) => { setOn(!next); notifyFail(e) })
  }
  return (
    <div className={large ? 'px-5 py-3.5' : 'ador-glass rounded-2xl p-3'}>
      <div className="flex items-center justify-between gap-4">
        <span className="min-w-0">
          <span className={`block ${large ? 'text-[16px] text-[#F5F5F5]' : 'text-[13px] font-medium text-[#F5F5F5]'}`}>Confirmación de lectura (✓✓)</span>
          <span className="mt-0.5 block text-[12px] leading-snug text-[#8A8A8A]">Si la apagas, nadie ve cuándo lees sus mensajes y tú tampoco ves cuándo leen los tuyos. Los mensajes importantes siempre piden confirmación.</span>
        </span>
        <button type="button" role="switch" aria-checked={on} onClick={toggle} className="relative h-[28px] w-[48px] flex-shrink-0 rounded-full transition-colors duration-200" style={{ background: on ? '#4CAF50' : 'rgba(255,255,255,0.18)' }}>
          <span className="absolute top-[2px] h-6 w-6 rounded-full bg-white shadow transition-transform duration-200" style={{ left: 2, transform: `translateX(${on ? 20 : 0}px)` }} />
        </button>
      </div>
    </div>
  )
}
