import { useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { createClient } from '../../lib/firestore'
import { STAGES } from '../../lib/clientStages'
import { useToast } from '../../hooks/useToast'
import { SPRING } from '../../lib/motion'
import { useEscape } from '../../hooks/useEscape'
import Stepper, { Step } from '../common/Stepper'
import Select from '../common/Select'

const labelClass = 'mb-1.5 block font-medium text-[#8A8A8A]'
const labelStyle = { fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase' }
const inputClass =
  'w-full rounded-xl border border-white/[0.08] bg-[#1A1A1A] px-3.5 py-[10px] text-[13px] text-[#F5F5F5] placeholder:text-[#8A8A8A] outline-none transition-colors duration-150 focus:border-white/[0.2]'

const INITIAL = {
  name: '',
  industria: '',
  revenueEstimado: '',
  website: '',
  linkedin: '',
  contactName: '',
  contactRole: '',
  contactEmail: '',
  contactWhatsapp: '',
  fracturaIdentificada: '',
  stage: 'generacion',
  assignedTo: '',
  montoAcordado: '',
}

function Field({ form, setForm, field, label, placeholder, type = 'text', required }) {
  return (
    <div>
      <label className={labelClass} style={labelStyle}>
        {label} {required && <span style={{ color: '#B8860B' }}>*</span>}
      </label>
      <input
        type={type}
        value={form[field]}
        onChange={(e) => setForm((f) => ({ ...f, [field]: e.target.value }))}
        placeholder={placeholder}
        className={inputClass}
      />
    </div>
  )
}

export default function NewClientModal({ users, actorName, onClose, onCreated }) {
  useEscape(onClose)
  const [step, setStep] = useState(1)
  const [form, setForm] = useState(INITIAL)
  const [creating, setCreating] = useState(false)
  const showToast = useToast()

  const canAdvance =
    (step === 1 && form.name.trim()) ||
    (step === 2 && form.contactName.trim() && form.contactRole.trim()) ||
    (step === 3 && form.stage && form.assignedTo)

  const handleCreate = async () => {
    setCreating(true)
    try {
      const id = await createClient(
        {
          name: form.name.trim(),
          industria: form.industria,
          revenueEstimado: Number(form.revenueEstimado) || null,
          website: form.website,
          linkedin: form.linkedin,
          contactName: form.contactName.trim(),
          contactRole: form.contactRole.trim(),
          contactEmail: form.contactEmail,
          contactWhatsapp: form.contactWhatsapp,
          fracturaIdentificada: form.fracturaIdentificada,
          stage: form.stage,
          assignedTo: form.assignedTo,
          montoAcordado: Number(form.montoAcordado) || null,
          pago1: { status: 'Pendiente' },
          pago2: { status: 'Pendiente' },
        },
        actorName
      )
      showToast(`${form.name.trim()} fue creado correctamente.`)
      onCreated(id)
    } finally {
      setCreating(false)
    }
  }

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[10px]"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98 }}
        transition={SPRING}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ador-modal-surface ador-grain w-[440px] rounded-[28px] p-8">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[#F5F5F5]">Nuevo SPC</h2>
        </div>
        <div className="mt-5">
          <Stepper step={step} linear showFooter={false} onStepChange={setStep}>
            <Step title="Organización"><div className="flex flex-col gap-4">
                <Field form={form} setForm={setForm} field="name" label="Nombre de la organización" required placeholder="Nombre de la empresa" />
                <Field form={form} setForm={setForm} field="industria" label="Industria" placeholder="Retail, Fintech..." />
                <Field form={form} setForm={setForm} field="revenueEstimado" label="Revenue estimado (soles)" type="number" placeholder="0" />
                <div className="grid grid-cols-2 gap-3">
                  <Field form={form} setForm={setForm} field="website" label="Website" placeholder="empresa.com" />
                  <Field form={form} setForm={setForm} field="linkedin" label="LinkedIn" placeholder="linkedin.com/..." />
                </div>
              </div></Step>
            <Step title="Contacto"><div className="flex flex-col gap-4">
                <Field form={form} setForm={setForm} field="contactName" label="Nombre" required placeholder="Nombre completo" />
                <Field form={form} setForm={setForm} field="contactRole" label="Cargo" required placeholder="CEO, Founder..." />
                <Field form={form} setForm={setForm} field="contactEmail" label="Email" placeholder="correo@empresa.com" />
                <Field form={form} setForm={setForm} field="contactWhatsapp" label="WhatsApp" placeholder="+51 999 999 999" />
              </div></Step>
            <Step title="Pipeline"><div className="flex flex-col gap-4">
                <div>
                  <label className={labelClass} style={labelStyle}>
                    Fractura inicial
                  </label>
                  <textarea
                    value={form.fracturaIdentificada}
                    onChange={(e) => setForm((f) => ({ ...f, fracturaIdentificada: e.target.value }))}
                    rows={3}
                    placeholder="¿Qué problema detectamos inicialmente?"
                    className={`${inputClass} resize-none`}
                  />
                </div>
                <div>
                  <label className={labelClass} style={labelStyle}>
                    Etapa inicial <span style={{ color: '#B8860B' }}>*</span>
                  </label>
                  <Select
                    value={form.stage}
                    onChange={(e) => setForm((f) => ({ ...f, stage: e.target.value }))}
                    className={inputClass}
                  >
                    {STAGES.filter((s) => s.type === 'SPC').map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className={labelClass} style={labelStyle}>
                    Asociado responsable <span style={{ color: '#B8860B' }}>*</span>
                  </label>
                  <Select
                    value={form.assignedTo}
                    onChange={(e) => setForm((f) => ({ ...f, assignedTo: e.target.value }))}
                    className={inputClass}
                  >
                    <option value="">Selecciona...</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.displayName || u.email}
                      </option>
                    ))}
                  </Select>
                </div>
                <Field form={form} setForm={setForm} field="montoAcordado" label="Monto acordado (soles)" type="number" placeholder="Opcional" />
              </div></Step>
          </Stepper>
        </div>

        <div className="mt-7 flex justify-between">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s - 1)}
              className="rounded-xl px-4 py-2 text-[13px] text-[#888888] transition-colors hover:text-[#F5F5F5]"
            >
              Atrás
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-[13px] text-[#888888] transition-colors hover:text-[#F5F5F5]"
            >
              Cancelar
            </button>
          )}

          {step < 3 ? (
            <motion.button
              type="button"
              disabled={!canAdvance}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.99 }}
              onClick={() => setStep((s) => s + 1)}
              className="ador-btn-primary rounded-xl px-5 py-2 text-[13px] font-medium disabled:opacity-40"
            >
              Siguiente
            </motion.button>
          ) : (
            <motion.button
              type="button"
              disabled={!canAdvance || creating}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.99 }}
              onClick={handleCreate}
              className="ador-btn-primary rounded-xl px-5 py-2 text-[13px] font-medium disabled:opacity-40"
            >
              {creating ? 'Creando…' : 'Crear SPC'}
            </motion.button>
          )}
        </div>
        </div>
      </motion.div>
    </motion.div>,
    document.body
  )
}
