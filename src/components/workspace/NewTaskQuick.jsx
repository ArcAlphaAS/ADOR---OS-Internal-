import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { createTask, findOrCreateGeneralProyecto } from '../../lib/firestore'
import { withTimeout, workstreamId as buildWorkstreamId } from '../../lib/workspace'
import { useToast } from '../../hooks/useToast'
import { useEscape } from '../../hooks/useEscape'
import { SPRING } from '../../lib/motion'

// Una línea para crear una tarea desde donde estés (clic derecho en un día del Calendario o en el fondo de Lista).
// Enter la crea, Esc cancela. Sin fecha → queda sin fecha; con fecha → es su fecha límite. Va a "General" salvo que
// se indique otro proyecto (workstreamId).
export default function NewTaskQuick({ date = null, workstreamId = null, initialTitle = '', assignTo = null, userId, actorName, onClose }) {
  const [title, setTitle] = useState(initialTitle)
  const [saving, setSaving] = useState(false)
  const ref = useRef(null)
  const showToast = useToast()
  useEscape(onClose)
  useEffect(() => { ref.current?.focus(); const l = ref.current?.value.length || 0; ref.current?.setSelectionRange(l, l) }, [])

  const submit = async () => {
    const t = title.trim()
    if (!t || saving) return
    setSaving(true)
    try {
      const wsId = workstreamId || buildWorkstreamId('proyecto', await findOrCreateGeneralProyecto(actorName))
      await withTimeout(createTask({ title: t, description: '', workstreamId: wsId, priority: 'media', assignedTo: [assignTo || userId].filter(Boolean), startDate: null, endDate: null, dueDate: date }, actorName, userId))
      showToast(date ? `Tarea creada para el ${date.toLocaleDateString('es', { day: 'numeric', month: 'long' })}` : 'Tarea creada')
      onClose()
    } catch (e) {
      showToast(`No se pudo crear: ${e.message}`)
      setSaving(false)
    }
  }

  return createPortal(
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-[120] flex items-start justify-center bg-black/45 px-4 pt-[22vh] backdrop-blur-[4px]" onMouseDown={onClose}>
      <motion.div initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={SPRING} onMouseDown={(e) => e.stopPropagation()} className="w-full max-w-[460px]" role="dialog" aria-label="Nueva tarea">
        <div className="ador-modal-surface rounded-[20px] p-5">
          <p className="text-[12px] text-[#8E8E93]">{date ? `Nueva tarea · ${date.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })}` : 'Nueva tarea'}</p>
          <input
            ref={ref}
            value={title}
            disabled={saving}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="¿Qué hay que hacer?"
            className="mt-2 w-full bg-transparent text-[20px] font-semibold tracking-[-0.01em] text-[#F5F5F5] outline-none placeholder:text-[#6E6E73]"
          />
          <p className="mt-3 text-[11.5px] text-[#8A8A8A]">Enter crea la tarea · Esc cancela</p>
        </div>
      </motion.div>
    </motion.div>,
    document.body
  )
}
