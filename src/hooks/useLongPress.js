import { useRef } from 'react'
import { haptic } from '../lib/haptics'

// Mantener pulsado ~0,5 s en el teléfono = el clic derecho del escritorio. Devuelve props para esparcir
// en el elemento; `cb(x, y)` recibe dónde se tocó. Si el dedo se mueve (scroll) se cancela, y el
// «clic» fantasma al soltar no abre la fila.
export function useLongPress(cb, ms = 520) {
  const timer = useRef(null)
  const start = useRef(null)
  const firedAt = useRef(0)
  const clear = () => clearTimeout(timer.current)
  return {
    onTouchStart: (e) => {
      const t = e.touches?.[0]
      if (!t || !cb) return
      clear()
      start.current = { x: t.clientX, y: t.clientY }
      timer.current = setTimeout(() => {
        haptic('heavy')
        firedAt.current = Date.now()
        cb(t.clientX, t.clientY)
      }, ms)
    },
    onTouchMove: (e) => {
      const t = e.touches?.[0]
      if (t && start.current && Math.hypot(t.clientX - start.current.x, t.clientY - start.current.y) < 8) return
      clear()
    },
    onTouchEnd: clear,
    onTouchCancel: clear,
    onClickCapture: (e) => {
      if (Date.now() - firedAt.current < 700) { e.stopPropagation(); e.preventDefault() }
    },
    onContextMenu: (e) => { if (cb) e.preventDefault() },
    style: { WebkitTouchCallout: 'none' },
  }
}
