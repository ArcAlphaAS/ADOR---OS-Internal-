import { useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'

// La altura cambia con un resorte cuando el contenido cambia de tamaño (de 6 tareas a 1, de una pestaña
// larga a una corta), en vez de saltar de golpe: mide el contenido y anima la caja que lo envuelve.
// Si le das `swapKey`, lo nuevo además entra con un fundido corto y un leve ascenso.
//   <SmoothHeight swapKey={filtro}> …contenido… </SmoothHeight>
export default function SmoothHeight({ children, swapKey, className = '' }) {
  const inner = useRef(null)
  const [h, setH] = useState(null)
  const reduce = useReducedMotion()
  useEffect(() => {
    const el = inner.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(() => setH(el.offsetHeight))
    ro.observe(el)
    setH(el.offsetHeight)
    return () => ro.disconnect()
  }, [])
  return (
    <motion.div
      className={className}
      animate={h == null ? undefined : { height: h }}
      initial={false}
      transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 40 }}
      style={{ overflow: 'hidden' }}
    >
      <div ref={inner}>
        {swapKey === undefined ? children : (
          <motion.div key={swapKey} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>{children}</motion.div>
        )}
      </div>
    </motion.div>
  )
}
