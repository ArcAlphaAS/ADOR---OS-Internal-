import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import './GlideSelect.css'

// Selector desplegable de React Bits (GlideSelect), adaptado a ADOR OS:
//  · íconos propios (sin librería extra) y textos en español;
//  · el menú sale por un portal en <body> (regla del proyecto: nada flotante dentro de contenedores
//    con recorte), con posición fija medida desde el botón;
//  · `block` estira el botón al ancho del contenedor (como un campo de formulario) y `className`
//    se aplica al botón para que herede el estilo del campo;
//  · lista con scroll para muchas opciones y el elemento activo siempre a la vista.
const SIZES = {
  sm: { chip: 28, row: 28, font: 12 },
  md: { chip: 32, row: 32, font: 13 },
  lg: { chip: 44, row: 40, font: 14 },
}
const PAD = 4
const GAP = 1
const MENU_GAP = 6
const MAX_MENU_H = 300

const norm = (o) => (typeof o === 'string' ? { value: o, label: o } : o)
const textOf = (it) => (typeof it.label === 'string' ? it.label : it.value)
const typeaheadIndex = (items, from, ch) => {
  const c = ch.toLowerCase()
  const n = items.length
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n
    if (textOf(items[i]).toLowerCase().startsWith(c)) return i
  }
  return from
}

const Chevron = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
)
const Tick = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
)

export default function GlideSelect({
  options = [],
  value,
  defaultValue,
  onChange,
  placeholder = 'Elegir…',
  showTags = true,
  accentColor = '#F4EEE2',
  surfaceColor = '#2C2C2E',
  highlightColor = '#3A3A3C',
  textColor = '#F5F5F5',
  size = 'md',
  radius = 12,
  menuWidth = 176,
  placement = 'bottom',
  align = 'left',
  popDuration = 180,
  glideDuration = 220,
  rememberPosition = true,
  disabled = false,
  ariaLabel = 'Seleccionar',
  className = '',
  triggerClassName = '',
  block = false,
  style,
}) {
  const items = options.map(norm)
  const [inner, setInner] = useState(defaultValue ?? '')
  const current = value ?? inner
  const selected = items.findIndex((it) => it.value === current)
  const [phase, setPhase] = useState('closed')
  const [active, setActive] = useState(null)
  const [side, setSide] = useState(placement)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const listRef = useRef(null)
  const pillRef = useRef(null)
  const instant = useRef(false)
  const closeTimer = useRef(undefined)
  const scrub = useRef(null)
  const id = useId()
  const S = SIZES[size] ?? SIZES.md
  const step = S.row + GAP
  const popOut = Math.round((popDuration * 2) / 3)

  useLayoutEffect(() => {
    if (phase !== 'open') return
    const el = menuRef.current
    const root = rootRef.current
    if (!el || !root) return
    const r = root.getBoundingClientRect()
    const w = block ? r.width : Math.max(menuWidth, r.width)
    el.style.width = `${w}px`
    const need = Math.min(el.offsetHeight, MAX_MENU_H + PAD * 2) + MENU_GAP
    const flipTop = placement === 'bottom' && r.bottom + need > window.innerHeight && r.top - need > 0
    const flipBottom = placement === 'top' && r.top - need < 0
    const s = flipTop ? 'top' : flipBottom ? 'bottom' : placement
    setSide(s)
    const h = Math.min(el.offsetHeight, MAX_MENU_H + PAD * 2)
    el.style.top = `${s === 'bottom' ? r.bottom + MENU_GAP : r.top - h - MENU_GAP}px`
    el.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, align === 'right' ? r.right - w : r.left))}px`
    el.style.transitionDuration = instant.current ? '0ms' : ''
    el.dataset.state = 'closed'
    void el.offsetHeight
    el.dataset.state = 'open'
    const p = pillRef.current
    if (p) {
      p.style.transition = 'none'
      p.style.transform = `translateY(${Math.max(0, selected) * step}px)`
      p.style.opacity = '0'
      void p.offsetHeight
      p.style.transition = ''
    }
    const sc = listRef.current?.parentElement
    if (sc && selected > 2) sc.scrollTop = Math.max(0, selected * step - sc.clientHeight / 2 + S.row / 2)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase])

  useLayoutEffect(() => {
    const p = pillRef.current
    if (!p || phase !== 'open') return
    if (active === null) {
      p.style.opacity = '0'
      return
    }
    const jump = instant.current || p.style.opacity !== '1'
    p.style.transitionDuration = jump ? '0ms, 150ms' : ''
    p.style.transform = `translateY(${active * step}px)`
    p.style.opacity = '1'
    instant.current = false
    listRef.current?.children[active + 1]?.scrollIntoView({ block: 'nearest' })
  }, [active, phase, step])

  const open = (viaKey) => {
    if (disabled) return
    clearTimeout(closeTimer.current)
    instant.current = true
    setActive(selected >= 0 ? selected : viaKey ? 0 : null)
    setPhase('open')
  }
  const close = (mode) => {
    setActive(null)
    clearTimeout(closeTimer.current)
    const el = menuRef.current
    if (mode === 'instant' || !el) {
      setPhase('closed')
      return
    }
    el.style.transitionDuration = ''
    el.dataset.state = 'closed'
    setPhase('closing')
    closeTimer.current = setTimeout(() => setPhase('closed'), popOut + 20)
  }
  const pick = (i, viaKey) => {
    const it = items[i]
    if (!it) {
      close('instant')
      return
    }
    if (it.value !== current) {
      if (value === undefined) setInner(it.value)
      onChange?.(it.value, it)
      if (!viaKey && rootRef.current) rootRef.current.dataset.swap = ''
    }
    close('instant')
    triggerRef.current?.focus({ preventScroll: true })
  }

  const onTriggerKey = (e) => {
    const k = e.key
    const n = items.length
    if (!n) return
    const cur = active ?? Math.max(0, selected)
    if (phase !== 'open') {
      if (k === 'Enter' || k === ' ' || k === 'ArrowDown' || k === 'ArrowUp') {
        e.preventDefault()
        open(true)
      }
      return
    }
    const go = (i) => {
      e.preventDefault()
      instant.current = true
      setActive(Math.min(n - 1, Math.max(0, i)))
    }
    if (k === 'ArrowDown' || k === 'ArrowUp') go(active === null ? cur : cur + (k === 'ArrowDown' ? 1 : -1))
    else if (k === 'Home' || k === 'End') go(k === 'Home' ? 0 : n - 1)
    else if (k === 'Enter' || k === ' ') {
      e.preventDefault()
      pick(cur, true)
    } else if (k === 'Escape' || k === 'Tab') {
      if (k === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
      }
      close('instant')
    } else if (k.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) go(typeaheadIndex(items, cur, k))
  }

  useEffect(() => {
    if (phase === 'closed') return undefined
    const onDown = (e) => {
      if (rootRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return
      close('pop')
    }
    const onScroll = (e) => {
      if (menuRef.current?.contains(e.target)) return
      close('instant')
    }
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase])
  useEffect(() => {
    if (disabled && phase !== 'closed') close('instant')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled])
  useEffect(() => () => clearTimeout(closeTimer.current), [])

  const rowAt = (y) => {
    const s = scrub.current
    if (!s) return null
    const i = Math.floor((y - s.top - PAD) / step)
    return i >= 0 && i < items.length ? i : null
  }
  const onListDown = (e) => {
    if (scrub.current) return
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* sin captura */ }
    scrub.current = { id: e.pointerId, top: e.currentTarget.getBoundingClientRect().top }
    instant.current = true
    setActive(rowAt(e.clientY))
  }
  const onListMove = (e) => {
    if (!scrub.current || scrub.current.id !== e.pointerId) return
    const i = rowAt(e.clientY)
    if (i !== active) setActive(i)
  }
  const onListUp = (e) => {
    if (!scrub.current || scrub.current.id !== e.pointerId) return
    const i = e.type === 'pointerup' ? rowAt(e.clientY) : null
    scrub.current = null
    if (i !== null) pick(i, false)
    else if (!rememberPosition) setActive(null)
  }
  const onListOver = (e) => {
    if (e.pointerType === 'touch' || scrub.current) return
    const row = e.target.closest('[data-index]')
    if (!row) return
    const i = Number(row.dataset.index)
    if (i !== active) setActive(i)
  }

  const vars = {
    '--gs-accent': accentColor,
    '--gs-surface': surfaceColor,
    '--gs-highlight': highlightColor,
    '--gs-text': textColor,
    '--gs-radius': `${radius}px`,
    '--gs-inner-radius': `${Math.max(3, radius - 4)}px`,
    '--gs-chip': `${S.chip}px`,
    '--gs-row': `${S.row}px`,
    '--gs-font': `${S.font}px`,
    '--gs-menu-w': `${menuWidth}px`,
    '--gs-pop': `${popDuration}ms`,
    '--gs-pop-out': `${popOut}ms`,
    '--gs-glide': `${glideDuration}ms`,
    '--gs-origin': `${side === 'bottom' ? 'top' : 'bottom'} ${align}`,
  }

  return (
    <div
      ref={rootRef}
      className={`glide-select${block ? ' glide-select--block' : ''}${triggerClassName || className ? ' glide-select--custom' : ''}`}
      data-size={size}
      data-disabled={disabled ? '' : undefined}
      style={vars}
      onAnimationEnd={(e) => {
        if (e.animationName === 'gs-swap' && rootRef.current) delete rootRef.current.dataset.swap
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={phase === 'open'}
        aria-controls={`${id}-list`}
        aria-activedescendant={active !== null ? `${id}-${active}` : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        style={style}
        className={`glide-select__trigger ${triggerClassName} ${className}`}
        onPointerDown={(e) => {
          if (e.button !== 0 || disabled) return
          e.currentTarget.focus({ preventScroll: true })
          if (phase === 'open') close('pop')
          else open(false)
        }}
        onKeyDown={onTriggerKey}
      >
        <span className="glide-select__label" key={current} data-empty={selected < 0 ? '' : undefined}>
          {selected >= 0 ? items[selected].label : placeholder}
        </span>
        <span className="glide-select__chevron" aria-hidden="true"><Chevron /></span>
      </button>
      {phase !== 'closed' &&
        createPortal(
          <div ref={menuRef} className="glide-select__menu" data-state="open" data-side={side} style={{ ...vars, position: 'fixed' }}>
            <div className="glide-select__scroll">
              <div
                ref={listRef}
                id={`${id}-list`}
                role="listbox"
                aria-label={ariaLabel}
                className="glide-select__list"
                data-live={active !== null ? '' : undefined}
                onPointerOver={onListOver}
                onPointerLeave={() => {
                  if (!scrub.current && !rememberPosition) setActive(null)
                }}
                onPointerDown={onListDown}
                onPointerMove={onListMove}
                onPointerUp={onListUp}
                onPointerCancel={onListUp}
                onLostPointerCapture={onListUp}
              >
                <span ref={pillRef} className="glide-select__pill" aria-hidden="true" />
                {items.map((it, i) => (
                  <div key={it.value} id={`${id}-${i}`} role="option" aria-selected={i === selected} data-index={i} className="glide-select__option">
                    <span className="glide-select__name">{it.label}</span>
                    {showTags && it.tag ? <span className="glide-select__tag">{it.tag}</span> : null}
                    <span className="glide-select__check" data-on={i === selected ? '' : undefined} aria-hidden="true"><Tick /></span>
                  </div>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
