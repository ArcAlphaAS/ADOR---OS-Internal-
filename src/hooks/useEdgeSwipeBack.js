import { useEffect } from 'react'
import { haptic } from '../lib/haptics'

// El gesto de volver de iOS: empezar a deslizar desde el borde izquierdo de la pantalla hacia
// la derecha. Solo teléfono/tablet táctil y mientras `enabled`. `onBack` se llama una vez.
// Los módulos que ya tienen su propia pantalla «atrás» avisan aquí para que el gesto general no actúe también.
export const markEdgeHandled = () => { window.__adorEdgeAt = Date.now() }

// Gesto general (AppShell): si nadie lo atendió, cierra lo que esté abierto al frente (panel u hoja) y,
// si no hay nada abierto, vuelve a la pantalla anterior. Así el gesto hace lo mismo en toda la app.
export function useGlobalEdgeBack(fallback, enabled = true) {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || !window.matchMedia?.('(pointer: coarse)').matches) return undefined
    let st = null
    const down = (e) => {
      const t = e.touches?.[0]
      st = t && t.clientX < 26 ? { x: t.clientX, y: t.clientY, at: Date.now() } : null
    }
    const up = (e) => {
      const t = e.changedTouches?.[0]
      const s0 = st
      st = null
      if (!s0 || !t || t.clientX - s0.x < 80 || Math.abs(t.clientY - s0.y) > 60) return
      setTimeout(() => {
        if ((window.__adorEdgeAt || 0) >= s0.at) return // otro lo atendió
        if (document.querySelector('.ador-modal-surface, [role="dialog"]')) {
          haptic('tap')
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
          return
        }
        fallback?.()
      }, 60)
    }
    window.addEventListener('touchstart', down, { passive: true })
    window.addEventListener('touchend', up, { passive: true })
    return () => { window.removeEventListener('touchstart', down); window.removeEventListener('touchend', up) }
  }, [fallback, enabled])
}

export function useEdgeSwipeBack(onBack, enabled = true) {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || !window.matchMedia?.('(pointer: coarse)').matches) return undefined
    let start = null
    const down = (e) => {
      const t = e.touches?.[0]
      start = t && t.clientX < 26 ? { x: t.clientX, y: t.clientY } : null
    }
    const move = (e) => {
      if (!start) return
      const t = e.touches?.[0]
      if (!t) return
      if (Math.abs(t.clientY - start.y) > 60) { start = null; return }
      if (t.clientX - start.x > 72) {
        start = null
        haptic('tap')
        markEdgeHandled()
        onBack()
      }
    }
    const end = () => { start = null }
    window.addEventListener('touchstart', down, { passive: true })
    window.addEventListener('touchmove', move, { passive: true })
    window.addEventListener('touchend', end, { passive: true })
    return () => {
      window.removeEventListener('touchstart', down)
      window.removeEventListener('touchmove', move)
      window.removeEventListener('touchend', end)
    }
  }, [onBack, enabled])
}
