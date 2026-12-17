import { motion, useReducedMotion } from 'framer-motion'

// Barra de avance luminosa: un relleno claro con resplandor suave sobre una pista grafito.
// Se llena con un resorte al aparecer y se desliza cuando el valor cambia. Pensada para un
// avance real hacia una meta (nunca decorativa): Métrica Norte, el día, metas.
//   pct       0–100 (se limita)
//   tone      'ivory' (por defecto) | 'gold' (algo importante o logrado) | 'red' (muy atrasado)
//   height    alto de la barra en px (12 delgada · 28 media · 56 protagonista)
//   scale     muestra 0 · 50 · 100 encima (solo con barras altas)
//   marker    posición 0–100 de una marca fina (ej. el ritmo esperado del trimestre)
const TONES = {
  ivory: { fill: '#F5F1E8', glow: 'rgba(245,241,232,0.55)', edge: 'rgba(0,0,0,0.16)' },
  gold: { fill: '#F0CF72', glow: 'rgba(232,193,90,0.6)', edge: 'rgba(80,50,0,0.22)' },
  red: { fill: '#F2837D', glow: 'rgba(239,83,80,0.55)', edge: 'rgba(80,0,0,0.2)' },
}
const clamp = (n) => Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0))

export default function GlowBar({ pct = 0, tone = 'ivory', height = 28, scale = false, marker = null, markerLabel, label, delay = 0, className = '' }) {
  const reduce = useReducedMotion()
  const p = clamp(pct)
  const t = TONES[tone] || TONES.ivory
  const radius = Math.min(height / 2, Math.max(8, height * 0.3))
  const spring = reduce ? { duration: 0 } : { type: 'spring', stiffness: 90, damping: 20, mass: 0.9, delay }
  // Un relleno de 0% no debe dibujar un resplandor suelto.
  const hasFill = p > 0.4

  return (
    <div className={className} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p)} aria-label={label}>
      {scale && (
        <div className="mb-2 flex justify-between font-mono text-[11px] tabular-nums text-[#8E8E93]" aria-hidden="true">
          <span>0</span><span>50</span><span>100</span>
        </div>
      )}
      <div className="relative" style={{ height }}>
        <div className="absolute inset-0 bg-white/[0.07]" style={{ borderRadius: radius, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.04)' }} />
        {hasFill && (
          <>
            {/* Resplandor: el mismo relleno, desenfocado detrás (filter, no backdrop-filter). */}
            <motion.div
              aria-hidden="true"
              className="absolute left-0 top-0 h-full"
              style={{ background: t.glow, borderRadius: radius, filter: `blur(${Math.max(8, height * 0.55)}px)`, opacity: 0.75 }}
              initial={{ width: 0 }}
              animate={{ width: `${p}%` }}
              transition={spring}
            />
            <motion.div
              className="absolute left-0 top-0 h-full overflow-hidden"
              style={{ background: t.fill, borderRadius: radius }}
              initial={{ width: 0 }}
              animate={{ width: `${p}%` }}
              transition={spring}
            >
              {/* Línea fina cerca del borde derecho, como el detalle del diseño de referencia. */}
              {height >= 24 && <span className="absolute right-[18%] top-[28%] h-[44%] w-px" style={{ background: t.edge }} />}
            </motion.div>
          </>
        )}
        {marker != null && marker > 0 && marker < 100 && (
          <span title={markerLabel} className="pointer-events-none absolute top-[-4px] h-[calc(100%+8px)] w-px -translate-x-1/2 bg-white/55" style={{ left: `${marker}%` }}>
            <span className="absolute -top-0.5 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-white/80" />
          </span>
        )}
      </div>
    </div>
  )
}
