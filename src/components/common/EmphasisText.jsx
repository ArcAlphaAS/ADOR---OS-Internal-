// Texto con énfasis editorial: lo que va entre **dobles asteriscos** queda en blanco y el resto
// en gris apagado, como en las tarjetas de Apple. Se lee de un vistazo y se siente cuidado.
//   <EmphasisText text="Hoy **Leonardo** cumple **28 años**." />
export default function EmphasisText({ text = '', className = '', dim = '#6E6E73', strong = '#F5F5F5' }) {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g).filter(Boolean)
  return (
    <p className={className}>
      {parts.map((part, i) =>
        part.startsWith('**') ? (
          <span key={i} style={{ color: strong }}>{part.slice(2, -2)}</span>
        ) : (
          <span key={i} style={{ color: dim }}>{part}</span>
        )
      )}
    </p>
  )
}
