import './BranchTree.css'

// Piezas del árbol con ramas. Ver BranchTree.css para cómo se dibuja y las reglas de uso.
//   <BranchHead open onClick>…título…</BranchHead>      cabecera que se pliega
//   <BranchGroup open>                                  el tronco con sus filas
//     <BranchRow mid={18} active reached>…</BranchRow>
//   </BranchGroup>
export function BranchGroup({ open = true, fold = true, indent, trunk, children, className = '', style }) {
  const vars = { ...(indent != null ? { '--bt-indent': `${indent}px` } : null), ...(trunk != null ? { '--bt-trunk': `${trunk}px` } : null), ...style }
  const group = (
    <div className={`bt-group ${className}`} style={vars} role="group">
      {children}
    </div>
  )
  if (!fold) return group
  return (
    <div className="bt-fold" data-open={open ? '' : undefined}>
      <div className="bt-fold-in">{group}</div>
    </div>
  )
}

export function BranchRow({ mid, active = false, reached = false, className = '', style, children, ...rest }) {
  return (
    <div
      className={`bt-row ${className}`}
      data-active={active ? '' : undefined}
      data-reached={reached ? '' : undefined}
      style={mid != null ? { '--bt-mid': `${mid}px`, ...style } : style}
      {...rest}
    >
      {children}
    </div>
  )
}

export function BranchChevron({ size = 10 }) {
  return (
    <svg className="bt-chev" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m9 6 6 6-6 6" />
    </svg>
  )
}

export function BranchHead({ open, onClick, children, className = '', ...rest }) {
  return (
    <button type="button" className={`bt-head ${className}`} data-open={open ? '' : undefined} aria-expanded={open} onClick={onClick} {...rest}>
      {children}
    </button>
  )
}

// Cuántas filas se ven antes de "Ver N más" (que el árbol no se alargue).
export const visibleRows = (list, limit, expanded) => (expanded || list.length <= limit + 1 ? list : list.slice(0, limit))
