import { Children, Fragment, isValidElement } from 'react'
import GlideSelect from './GlideSelect'
import usePhone from '../../hooks/usePhone'

// Reemplazo directo de <select> nativo: mismas props (`value`, `onChange(e)` con `e.target.value`,
// `<option>` como hijos, `className`, `disabled`), pero en computadora usa el desplegable animado
// (GlideSelect). En el teléfono se queda el selector nativo de iOS/Android, que ya es excelente.
function collect(children, out = []) {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return
    if (child.type === Fragment) return collect(child.props.children, out)
    if (child.type === 'option') {
      const label = Children.toArray(child.props.children).join('')
      out.push({ value: String(child.props.value ?? label), label, disabled: Boolean(child.props.disabled) })
    } else if (child.type === 'optgroup') collect(child.props.children, out)
  })
  return out
}

export default function Select({ children, value, onChange, className = '', disabled, style, placeholder, 'aria-label': ariaLabel, title, ...rest }) {
  const phone = usePhone()
  if (phone) return <select value={value} onChange={onChange} className={className} disabled={disabled} style={style} aria-label={ariaLabel} title={title} {...rest}>{children}</select>
  const all = collect(children)
  const val = value === undefined || value === null ? '' : String(value)
  // Las opciones «Elegir…» deshabilitadas no se listan; si es lo seleccionado, su texto sirve de marcador.
  const ph = all.find((o) => o.disabled && o.value === val)?.label || all.find((o) => o.value === '' && o.disabled)?.label || placeholder
  const options = all.filter((o) => !o.disabled).map(({ value: v, label }) => ({ value: v, label }))
  const compact = /\brounded-full\b/.test(className)
  return (
    <GlideSelect
      block={!compact}
      size="md"
      options={options}
      value={val}
      placeholder={ph || 'Elegir…'}
      disabled={disabled}
      ariaLabel={ariaLabel || title || 'Seleccionar'}
      triggerClassName={className}
      style={style}
      menuWidth={compact ? 200 : 176}
      onChange={(v) => onChange?.({ target: { value: v }, currentTarget: { value: v } })}
    />
  )
}
