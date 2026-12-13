import { useEffect, useRef, useState } from 'react'
import { auth } from '../firebase'

// Cuando OTRA persona cambia algo que estás mirando, ese elemento se ilumina un instante (marfil suave)
// en lugar de cambiar en silencio. No se ilumina al cargar ni por tus propios cambios, y no revela quién
// está conectado: solo que algo se movió. `sig` resume lo que cambia; `by` es quién hizo el último cambio.
export function useFlashOnChange(sig, by) {
  const prev = useRef(sig)
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (prev.current === sig) return undefined
    prev.current = sig
    const me = auth?.currentUser?.uid
    if (!by || by === me) return undefined
    setOn(true)
    const t = setTimeout(() => setOn(false), 1500)
    return () => clearTimeout(t)
  }, [sig, by])
  return on
}
