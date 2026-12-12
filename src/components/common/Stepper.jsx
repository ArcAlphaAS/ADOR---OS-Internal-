import { Children, isValidElement, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { haptic } from '../../lib/haptics'
import './Stepper.css'

// Stepper de React Bits adaptado a ADOR OS: íconos propios (sin librería extra), textos en español,
// colores planos de la app (sin sombras ni degradados) y marfil como acento. Mantiene lo mejor del
// original: píldora que se desliza entre pasos, altura animada y contenido que entra en resorte.
const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect
const SPRING = 'linear(0, 0.0603, 0.2033, 0.3821, 0.5633, 0.7258, 0.8584, 0.9574, 1.0242, 1.0634, 1.0809, 1.0828, 1.0747, 1.0613, 1.046, 1.0313, 1.0186, 1.0085, 1.0012, 0.9965, 0.994, 0.9931, 0.9933, 0.9941, 0.9953, 0.9966, 0.9978, 0.9988, 1)'
const SETTLE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const ease = () => (typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', 'linear(0, 1)') ? SPRING : 'cubic-bezier(0.34, 1.4, 0.64, 1)')

const Tick = ({ s = 14 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
)
const Arrow = ({ dir = 1 }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={dir > 0 ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'} /></svg>
)

export function Step({ children }) {
  return <div className="stepper__step">{children}</div>
}

export default function Stepper({
  children,
  step,
  initialStep = 1,
  onStepChange = () => {},
  onFinalStepCompleted = () => {},
  linear = false,
  showFooter = true,
  backButtonText = 'Atrás',
  nextButtonText = 'Continuar',
  completeButtonText = 'Listo',
  backButtonProps = {},
  nextButtonProps = {},
  width = '100%',
  className = '',
  style,
}) {
  const steps = Children.toArray(children).filter(isValidElement)
  const total = steps.length
  const controlled = typeof step === 'number'
  const [internal, setInternal] = useState(initialStep)
  const current = clamp(Math.round(controlled ? step : internal), 1, total)
  const [reached, setReached] = useState(current)
  if (current > reached) setReached(current)
  const [view, setView] = useState({ step: current, previous: null, direction: 1, id: 0 })
  if (view.step !== current) setView({ step: current, previous: view.step, direction: current > view.step ? 1 : -1, id: view.id + 1 })

  const trackRef = useRef(null)
  const gliderRef = useRef(null)
  const markers = useRef([])
  const viewportRef = useRef(null)
  const paneRef = useRef(null)
  const leavingRef = useRef(null)
  const heightRef = useRef(0)
  const placed = useRef(false)

  const go = (target) => {
    const next = clamp(target, 1, total)
    if (next === current) return
    haptic('tap')
    if (!controlled) setInternal(next)
    onStepChange(next)
  }
  const reachable = (n) => n !== current && (!linear || n <= reached)

  useIso(() => {
    const vp = viewportRef.current
    if (!vp) return undefined
    heightRef.current = vp.offsetHeight
    const ob = new ResizeObserver(() => { heightRef.current = vp.offsetHeight })
    ob.observe(vp)
    return () => ob.disconnect()
  }, [])

  useIso(() => {
    if (view.id === 0) return
    const vp = viewportRef.current
    const pane = paneRef.current
    const leaving = leavingRef.current
    const id = view.id
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const finish = () => setView((s) => (s.id === id ? { ...s, previous: null } : s))
    if (!vp || typeof vp.animate !== 'function') { finish(); return }
    for (const el of [vp, pane, leaving]) el?.getAnimations().forEach((a) => a.cancel())
    const from = heightRef.current
    const to = vp.offsetHeight
    const spring = ease()
    if (Math.abs(from - to) > 0.5) vp.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: reduced ? 200 : 520, easing: reduced ? SETTLE : spring })
    const shift = reduced ? 0 : 32
    if (pane) {
      if (shift) pane.animate([{ transform: `translateX(${view.direction * shift}px)` }, { transform: 'none' }], { duration: 520, easing: spring })
      pane.animate([{ opacity: 0 }, { opacity: 0, offset: 0.25 }, { opacity: 1 }], { duration: 380, easing: 'ease-out' })
    }
    if (leaving) {
      leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'cubic-bezier(0.2, 0, 0.4, 1)', fill: 'forwards' })
      const exit = leaving.animate([{ transform: 'none' }, { transform: `translateX(${-view.direction * shift}px)` }], { duration: 200, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' })
      exit.onfinish = finish
    } else finish()
  }, [view.id])

  useIso(() => {
    const track = trackRef.current
    const glider = gliderRef.current
    if (!track || !glider) return undefined
    const place = (animate) => {
      const seg = markers.current[current - 1]
      if (!seg) return
      const spring = ease()
      glider.style.transition = animate ? `transform 520ms ${spring}, width 520ms ${spring}, height 520ms ${spring}` : 'none'
      glider.style.transform = `translate3d(${seg.offsetLeft}px, ${seg.offsetTop}px, 0)`
      glider.style.width = `${seg.offsetWidth}px`
      glider.style.height = `${seg.offsetHeight}px`
      glider.style.opacity = '1'
    }
    place(placed.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    placed.current = true
    const ob = new ResizeObserver(() => place(false))
    ob.observe(track)
    return () => ob.disconnect()
  }, [current, total])

  const isLast = current === total
  const { className: backClass = '', onClick: onBack, ...backRest } = backButtonProps
  const { className: nextClass = '', onClick: onNext, ...nextRest } = nextButtonProps

  return (
    <div className={`stepper ${className}`.trim()} style={{ '--stepper-width': typeof width === 'number' ? `${width}px` : width, ...style }}>
      <div ref={trackRef} className="stepper__track">
        <span ref={gliderRef} className="stepper__glider" aria-hidden="true" />
        {steps.map((entry, i) => {
          const n = i + 1
          const status = n < current ? 'complete' : n === current ? 'active' : 'upcoming'
          const title = entry.props.title
          return (
            <button
              key={n}
              ref={(el) => { markers.current[i] = el }}
              type="button"
              className="stepper__segment"
              data-status={status}
              aria-label={typeof title === 'string' ? `Paso ${n}: ${title}` : `Paso ${n}`}
              aria-current={n === current ? 'step' : undefined}
              disabled={!reachable(n)}
              onClick={() => go(n)}
            >
              <span className="stepper__badge" data-status={status}>{status === 'complete' ? <Tick /> : n}</span>
              {title && <span className="stepper__title" data-status={status}>{title}</span>}
            </button>
          )
        })}
      </div>
      <div className="stepper__body">
        <div ref={viewportRef} className="stepper__viewport" aria-live="polite">
          {view.previous !== null && (
            <div key={view.id - 1} ref={leavingRef} className="stepper__pane stepper__pane--leaving" aria-hidden="true" inert>
              {steps[view.previous - 1]}
            </div>
          )}
          <div key={view.id} ref={paneRef} className="stepper__pane" tabIndex={-1}>
            {steps[view.step - 1]}
          </div>
        </div>
        {showFooter && (
          <div className="stepper__footer">
            <button type="button" {...backRest} className={`stepper__button stepper__button--back ${backClass}`.trim()} data-hidden={current <= 1 ? '' : undefined} onClick={(e) => { onBack?.(e); if (!e.defaultPrevented) go(current - 1) }}>
              <Arrow dir={-1} /><span>{backButtonText}</span>
            </button>
            <button type="button" {...nextRest} className={`stepper__button stepper__button--next ${nextClass}`.trim()} onClick={(e) => { onNext?.(e); if (!e.defaultPrevented) { if (isLast) onFinalStepCompleted(); else go(current + 1) } }}>
              <span>{isLast ? completeButtonText : nextButtonText}</span>{isLast ? <Tick s={15} /> : <Arrow />}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
