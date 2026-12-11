import { motion, useReducedMotion } from 'framer-motion'

// Texto que aparece letra por letra (inspirado en SplitText de React Bits), hecho con Framer Motion,
// que ya está en la app: sin GSAP ni dependencias nuevas (GSAP + ScrollTrigger + SplitText suman
// ~50 KB que cargan al abrir Inicio). Cada palabra es un bloque que no se parte, cada letra entra
// con un desenfoque que se aclara mientras sube, escalonada. Accesible: el lector de pantalla lee
// el texto entero y no letra por letra. Con «reducir movimiento» se muestra el texto sin animar.
//  · `charStyle`: estilo para cada letra (p. ej. el degradado del nombre, que debe aplicarse por letra
//    porque el desenfoque de cada una crea su propia capa y rompería un degradado del contenedor).
const EFFECTS = {
  blur: { hidden: { opacity: 0, y: '0.32em', filter: 'blur(10px)' }, show: { opacity: 1, y: 0, filter: 'blur(0px)' } },
  rise: { hidden: { opacity: 0, y: '0.6em' }, show: { opacity: 1, y: 0 } },
  fade: { hidden: { opacity: 0 }, show: { opacity: 1 } },
}

export default function SplitText({ text = '', as: Tag = 'span', className = '', style, charStyle, effect = 'blur', delay = 0, stagger = 0.032, duration = 0.8 }) {
  const reduce = useReducedMotion()
  if (reduce) return <Tag className={className} style={{ ...style, ...charStyle }}>{text}</Tag>
  const fx = EFFECTS[effect] || EFFECTS.blur
  const MotionTag = motion[Tag] || motion.span
  const words = text.split(' ')
  return (
    <MotionTag
      aria-label={text}
      className={className}
      style={style}
      initial="hidden"
      animate="show"
      variants={{ hidden: {}, show: { transition: { delayChildren: delay, staggerChildren: stagger } } }}
    >
      {words.map((word, w) => (
        <span key={w} aria-hidden="true" style={{ display: 'inline-block', whiteSpace: 'nowrap' }}>
          {[...word].map((ch, i) => (
            <motion.span
              key={i}
              variants={{ hidden: fx.hidden, show: { ...fx.show, transition: { duration, ease: [0.22, 1, 0.36, 1] } } }}
              style={{ display: 'inline-block', ...charStyle }}
            >
              {ch}
            </motion.span>
          ))}
          {w < words.length - 1 ? ' ' : ''}
        </span>
      ))}
    </MotionTag>
  )
}
