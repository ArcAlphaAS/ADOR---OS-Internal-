import { BranchGroup, BranchRow, BranchHead, BranchChevron } from '../common/BranchTree'
import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  subscribeAllowedEmails,
  subscribeUsers,
  subscribeUsersRaw, setCommunityOrganizer,
  subscribeAllTasks,
  deleteUserProfile,
  unassignFromTasks,
  subscribePresence,
  subscribeAccessSettings,
  setMemberModules,
  setUserRole,
  allowEmail,
  revokeEmail,
  saveUserProfile,
  subscribeInterventionTemplate,
  saveInterventionTemplate,
  subscribeErrorLogs,
  subscribeMaintenance,
  resolveErrorLog,
} from '../../lib/firestore'
import { isAdmin as isAdminProfile } from '../../lib/permissions'
import { MODULES, DEFAULT_MEMBER_MODULES } from '../../lib/access'
import { presenceOf } from '../../lib/chat'
import { inviteMember, resendAccessEmail } from '../../lib/invite'
import { withTimeout, LAYERS, PRIORITIES, layerWeekSpan } from '../../lib/workspace'
import { useToast } from '../../hooks/useToast'
import usePhone from '../../hooks/usePhone'
import { useEdgeSwipeBack } from '../../hooks/useEdgeSwipeBack'
import Avatar from '../shell/Avatar'
import PhotoCropper from '../common/PhotoCropper'
import { DriveFolderSection, BackupSection, ScreenDiagnosticSection, SeasonSection, RhythmSection, DeadlineTestSection } from './DataSections'
import ServicesTab from './ServicesTab'
import HoldButton from '../common/HoldButton'
import Select from '../common/Select'

// Administración (admins only — lib/access.js). Four tabs:
//   Personas — who has access, their role, invite / resend / remove
//   Accesos  — which modules a Miembro can open
//   Errores  — failures reported from anyone's ADOR OS (lib/errorLog.js)
//   Datos    — the company's Drive folder and "Exportar todo"
const TABS = [
  { id: 'personas', label: 'Personas' },
  { id: 'accesos', label: 'Accesos' },
  { id: 'plantilla', label: 'Plantilla' },
  { id: 'servicios', label: 'Servicios' },
  { id: 'errores', label: 'Errores' },
  { id: 'datos', label: 'Datos' },
]

const card = 'ador-glass ador-grain rounded-2xl p-6'
const inputClass = 'w-full rounded-xl border border-white/[0.08] bg-[#1A1A1A] px-3.5 py-2.5 text-[13px] text-[#F5F5F5] placeholder:text-[#8A8A8A] outline-none focus:border-white/[0.2]'

function actorNameFor(user) {
  return user?.displayName || user?.email?.split('@')[0] || 'Administrador'
}

function RoleSelect({ value, disabled, onChange }) {
  return (
    <Select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-lg border border-white/[0.1] bg-[#141414] px-2.5 py-1.5 text-[12.5px] text-[#DDDDDD] outline-none disabled:opacity-50"
    >
      <option value="admin">Administrador</option>
      <option value="miembro">Miembro</option>
    </Select>
  )
}

function PeopleTab({ user }) {
  const [allowed, setAllowed] = useState([])
  const [users, setUsers] = useState([])
  const [presence, setPresence] = useState({})
  const [form, setForm] = useState({ name: '', email: '', role: 'miembro' })
  const [inviting, setInviting] = useState(false)
  const [confirmRevoke, setConfirmRevoke] = useState(null)
  const [rawUsers, setRawUsers] = useState([])
  const [tasks, setTasks] = useState([])
  const [cleaning, setCleaning] = useState(false)
  const [editing, setEditing] = useState(null) // { email (original), name, newEmail }
  const [saving, setSaving] = useState(false)
  const [photoTarget, setPhotoTarget] = useState(null) // the row whose photo is being set
  const [cropFile, setCropFile] = useState(null)
  const photoInput = useRef(null)
  const showToast = useToast()

  useEffect(() => subscribeAllowedEmails(setAllowed), [])
  useEffect(() => subscribeUsers(setUsers), [])
  useEffect(() => subscribePresence(setPresence), [])
  useEffect(() => subscribeUsersRaw(setRawUsers), [])
  useEffect(() => subscribeAllTasks(setTasks), [])

  const byEmail = new Map(users.filter((u) => u.email).map((u) => [u.email.toLowerCase(), u]))
  const rows = allowed
    .map((a) => {
      const email = a.id.toLowerCase()
      const account = byEmail.get(email)
      const role = account ? (isAdminProfile(account) ? 'admin' : 'miembro') : a.role || 'miembro'
      return { email, account, name: account?.displayName || a.name || email.split('@')[0], role, invited: !account, allowed: a }
    })
    .sort((x, y) => (x.role === y.role ? x.name.localeCompare(y.name) : x.role === 'admin' ? -1 : 1))
  const adminCount = rows.filter((r) => r.role === 'admin' && !r.invited).length
  const me = (user?.email || '').toLowerCase()

  // Restos de personas que ya no tienen acceso: su perfil sigue en `users` y
  // sus tareas abiertas siguen a su nombre. Aquí se limpian con un clic.
  const allowedSet = new Set(allowed.map((a) => a.id.toLowerCase()))
  const activeIds = new Set(users.map((u) => u.id))
  const ghosts = rawUsers.filter((u) => !u.email || !allowedSet.has(u.email.toLowerCase()))
  const orphanTasks = tasks
    .filter((t) => t.status !== 'completado' && (t.assignedTo || []).some((id) => !activeIds.has(id)))
    .map((t) => ({
      id: t.id,
      assignedTo: (t.assignedTo || []).filter((id) => activeIds.has(id)),
      pendingConfirmations: (t.pendingConfirmations || []).filter((id) => activeIds.has(id)),
    }))
  const cleanUp = async () => {
    setCleaning(true)
    try {
      if (orphanTasks.length) await withTimeout(unassignFromTasks(orphanTasks), 20000)
      for (const g of ghosts) await withTimeout(deleteUserProfile(g.id))
      showToast('Listo: limpiamos los restos de personas sin acceso.')
    } catch (e) {
      showToast(`No se pudo limpiar: ${e.message}`)
    } finally {
      setCleaning(false)
    }
  }

  const changeRole = async (row, role) => {
    if (row.email === me) return showToast('No puedes cambiar tu propio rol.')
    if (row.role === 'admin' && role !== 'admin' && adminCount <= 1) return showToast('Debe quedar al menos un administrador.')
    try {
      await withTimeout(allowEmail(row.email, { role }))
      if (row.account) await withTimeout(setUserRole(row.account.id, role === 'admin'))
      showToast(`${row.name.split(' ')[0]} ahora es ${role === 'admin' ? 'Administrador' : 'Miembro'}.`)
    } catch (e) {
      showToast(`No se pudo cambiar el rol: ${e.message}`)
    }
  }

  const toggleOrganizer = async (row) => {
    if (!row.account) return
    const next = row.account.communityOrganizer !== true
    try {
      await withTimeout(setCommunityOrganizer(row.account.id, next))
      showToast(next ? `${row.name.split(' ')[0]} ya puede organizar encuentros.` : `${row.name.split(' ')[0]} ya no organiza encuentros.`)
    } catch (e) {
      showToast(`No se pudo cambiar el permiso: ${e.message}`)
    }
  }

  // The admin sets (or removes) a member's photo. It's the account's own
  // photo (users/{uid}.photoDataUrl), so it shows everywhere that person does
  // — unless their Directorio entry has a photo of its own, which wins.
  const pickPhotoFor = (row) => {
    setPhotoTarget(row)
    photoInput.current?.click()
  }
  const savePhoto = async (row, photoDataUrl) => {
    if (!row?.account) return
    try {
      await withTimeout(saveUserProfile(row.account.id, { photoDataUrl }))
      showToast(photoDataUrl ? `Foto de ${row.name.split(' ')[0]} actualizada.` : `Foto de ${row.name.split(' ')[0]} quitada.`)
    } catch (e) {
      showToast(`No se pudo guardar la foto: ${e.message}`)
    }
  }

  const revoke = async (row, held = false) => {
    if (row.email === me) return showToast('No puedes quitarte el acceso a ti mismo.')
    if (row.role === 'admin' && adminCount <= 1) return showToast('Debe quedar al menos un administrador.')
    if (!held && confirmRevoke !== row.email) return setConfirmRevoke(row.email)
    setConfirmRevoke(null)
    try {
      await withTimeout(revokeEmail(row.email))
      showToast(`${row.name.split(' ')[0]} ya no tiene acceso a ADOR OS.`)
    } catch (e) {
      showToast(`No se pudo quitar el acceso: ${e.message}`)
    }
  }

  // Editar nombre y, mientras la persona aún no ha entrado, su correo. Cambiar el
  // correo = invitar al correcto (mismo rol) y quitar el acceso del equivocado.
  // Quien ya entró tiene una cuenta ligada a su correo actual: cambiarlo crearía
  // otra cuenta y perdería su historial, así que ahí solo se edita el nombre.
  const saveEdit = async (row) => {
    if (!editing || saving) return
    const name = editing.name.trim()
    const newEmail = editing.newEmail.trim().toLowerCase()
    setSaving(true)
    try {
      if (row.invited && newEmail && newEmail !== row.email) {
        await inviteMember({ email: newEmail, name, role: row.role, invitedBy: actorNameFor(user) })
        await withTimeout(revokeEmail(row.email))
        showToast(`Correo corregido: ${newEmail}. Le enviamos el correo para entrar.`)
      } else {
        await withTimeout(allowEmail(row.email, { name }))
        if (row.account && name) await withTimeout(saveUserProfile(row.account.id, { displayName: name }))
        showToast('Nombre actualizado.')
      }
      setEditing(null)
    } catch (err) {
      showToast(`No se pudo guardar: ${err.message}`)
    } finally {
      setSaving(false)
    }
  }

  const invite = async (e) => {
    e.preventDefault()
    if (!form.email.trim() || inviting) return
    setInviting(true)
    try {
      const { existed } = await inviteMember({ ...form, invitedBy: actorNameFor(user) })
      showToast(existed ? `Acceso dado a ${form.email}. Le enviamos un correo para entrar.` : `Invitación enviada a ${form.email}: recibirá un correo para crear su contraseña.`)
      setForm({ name: '', email: '', role: 'miembro' })
    } catch (err) {
      showToast(`No se pudo invitar: ${err.message}`)
    } finally {
      setInviting(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <input
        ref={photoInput}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) setCropFile(file)
        }}
      />
      {cropFile && photoTarget && (
        <PhotoCropper
          file={cropFile}
          round
          outWidth={256}
          title={`Foto de ${photoTarget.name.split(' ')[0]}`}
          onDone={(url) => {
            const row = photoTarget
            setCropFile(null)
            setPhotoTarget(null)
            savePhoto(row, url)
          }}
          onCancel={() => {
            setCropFile(null)
            setPhotoTarget(null)
          }}
        />
      )}
      <form onSubmit={invite} className={card}>
        <h3 className="text-[15px] font-semibold text-[#F5F5F5]">Invitar a alguien</h3>
        <p className="mt-1 text-[12.5px] leading-relaxed text-[#888888]">
          ADOR OS crea su cuenta y le envía un correo para que elija su contraseña. Entra con el rol que elijas.
        </p>
        <div className="mt-4 grid grid-cols-1 items-center gap-2.5 sm:grid-cols-[1fr_1.3fr_auto_auto]">
          <input className={inputClass} placeholder="Nombre" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          <input className={inputClass} type="email" placeholder="correo@ejemplo.com" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
          <RoleSelect value={form.role} onChange={(role) => setForm((f) => ({ ...f, role }))} />
          <button type="submit" disabled={!form.email.trim() || inviting} className="ador-btn-primary rounded-xl px-4 py-2.5 text-[13px] font-medium">
            {inviting ? 'Invitando…' : 'Invitar'}
          </button>
        </div>
      </form>

      <div className={card}>
        <h3 className="text-[15px] font-semibold text-[#F5F5F5]">Personas con acceso ({rows.length})</h3>
        <div className="mt-3 flex flex-col divide-y divide-white/[0.06]">
          {rows.map((row) => {
            const p = row.account ? presenceOf(presence[row.account.id]) : null
            if (editing?.email === row.email) {
              return (
                <form key={row.email} onSubmit={(e) => { e.preventDefault(); saveEdit(row) }} className="flex flex-col gap-2 py-3">
                  <div className="flex flex-wrap gap-2">
                    <input className={inputClass} placeholder="Nombre" value={editing.name} onChange={(e) => setEditing((v) => ({ ...v, name: e.target.value }))} />
                    <input
                      className={inputClass}
                      type="email"
                      placeholder="correo@ejemplo.com"
                      value={editing.newEmail}
                      disabled={!row.invited}
                      onChange={(e) => setEditing((v) => ({ ...v, newEmail: e.target.value }))}
                    />
                  </div>
                  <p className="text-[11.5px] text-[#8A8A8A]">
                    {row.invited
                      ? 'Si cambias el correo, se invita al nuevo (mismo rol), se le envía el correo para entrar y se quita el acceso del anterior.'
                      : 'Esta persona ya entró: su correo está ligado a su cuenta y no se puede cambiar desde aquí. El nombre sí.'}
                  </p>
                  <div className="flex gap-2">
                    <button type="submit" disabled={saving} className="ador-btn-primary rounded-xl px-4 py-2 text-[12.5px] font-medium">{saving ? 'Guardando…' : 'Guardar'}</button>
                    <button type="button" onClick={() => setEditing(null)} className="rounded-xl px-3 py-2 text-[12.5px] text-[#888888] hover:text-[#F5F5F5]">Cancelar</button>
                  </div>
                </form>
              )
            }
            return (
              <div key={row.email} className="flex flex-wrap items-center gap-3 py-3">
                <Avatar photoURL={row.account?.photoDataUrl} displayName={row.name} email={row.email} size={38} />
                <div className="min-w-0 flex-1 basis-[180px]">
                  <p className="truncate text-[13.5px] font-medium text-[#F5F5F5]">
                    {row.name}
                    {row.email === me && <span className="ml-1.5 text-[11px] font-normal text-[#8A8A8A]">(tú)</span>}
                  </p>
                  <p className="truncate text-[12px] text-[#8A8A8A]">
                    {row.email} · {row.invited ? <span className="text-[#E8C15A]">Invitado, aún no entra</span> : p?.label || ''}
                  </p>
                </div>
                <div className="flex w-full flex-wrap items-center gap-x-1.5 gap-y-1 pl-[50px] md:contents">
                <button
                  type="button"
                  onClick={() => setEditing({ email: row.email, name: row.account?.displayName || row.allowed?.name || '', newEmail: row.email })}
                  className="rounded-lg px-2.5 py-1.5 text-[12px] text-[#AAAAAA] hover:text-[#F5F5F5]"
                >
                  Editar
                </button>
                {row.account && (
                  <>
                    <button
                      type="button"
                      onClick={() => pickPhotoFor(row)}
                      className="rounded-lg px-2.5 py-1.5 text-[12px] text-[#AAAAAA] hover:text-[#F5F5F5]"
                    >
                      {row.account.photoDataUrl ? 'Cambiar foto' : 'Poner foto'}
                    </button>
                    {row.account.photoDataUrl && (
                      <button type="button" onClick={() => savePhoto(row, null)} className="rounded-lg px-2 py-1.5 text-[12px] text-[#8A8A8A] hover:text-[#EF8A88]">
                        Quitar foto
                      </button>
                    )}
                  </>
                )}
                {row.role !== 'admin' && row.account && (
                  <button
                    type="button"
                    onClick={() => toggleOrganizer(row)}
                    aria-pressed={row.account.communityOrganizer === true}
                    title="Permite crear encuentros en Comunidad (los administradores siempre pueden)"
                    className="rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors"
                    style={
                      row.account.communityOrganizer === true
                        ? { borderColor: 'rgba(232,193,90,0.5)', color: '#E8C15A', background: 'rgba(232,193,90,0.08)' }
                        : { borderColor: 'rgba(255,255,255,0.12)', color: '#888888' }
                    }
                  >
                    {row.account.communityOrganizer === true ? '✓ Organiza encuentros' : 'Organiza encuentros'}
                  </button>
                )}
                <RoleSelect value={row.role} disabled={row.email === me} onChange={(role) => changeRole(row, role)} />
                {row.invited && (
                  <button
                    type="button"
                    onClick={() => resendAccessEmail(row.email).then(() => showToast('Correo reenviado.')).catch((e) => showToast(e.message))}
                    className="rounded-lg px-2.5 py-1.5 text-[12px] text-[#AAAAAA] hover:text-[#F5F5F5]"
                  >
                    Reenviar correo
                  </button>
                )}
                {row.email !== me && (
                  <HoldButton size="sm" holdTime={1400} doneLabel="Quitando…" onHold={() => revoke(row, true)}>Mantén para quitar acceso</HoldButton>
                )}
                </div>
              </div>
            )
          })}
        </div>
        <p className="mt-3 text-[11.5px] leading-relaxed text-[#8A8A8A]">
          "Organiza encuentros" deja a un miembro crear eventos en Comunidad (los administradores siempre pueden). Quitar el acceso le impide ver cualquier dato de inmediato. Su cuenta de inicio de sesión sigue existiendo en Firebase; si quieres borrarla del todo: Firebase → Authentication → Users.
        </p>
      </div>

      {(ghosts.length > 0 || orphanTasks.length > 0) && (
        <div className={card}>
          <h3 className="text-[15px] font-semibold text-[#F5F5F5]">Restos de personas sin acceso</h3>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[#888888]">
            {ghosts.length > 0 && <>Perfiles guardados de cuentas que ya no tienen acceso: {ghosts.map((g) => g.displayName || g.email || `perfil sin nombre (${g.id.slice(0, 6)}…)`).join(', ')}. </>}
            {orphanTasks.length > 0 && <>{orphanTasks.length} {orphanTasks.length === 1 ? 'tarea abierta sigue asignada' : 'tareas abiertas siguen asignadas'} a esas personas. </>}
            Limpiar borra esos perfiles y deja esas tareas sin asignar (no borra ninguna tarea ni mensaje).
          </p>
          <button type="button" onClick={cleanUp} disabled={cleaning} className="ador-btn-primary mt-3 rounded-xl px-4 py-2 text-[12.5px] font-medium">
            {cleaning ? 'Limpiando…' : 'Limpiar'}
          </button>
        </div>
      )}
    </div>
  )
}

// The methodology template: which tasks each of the 7 layers brings when a
// SPC becomes an active Intervención (created automatically, spread across
// the run's weeks — see applyInterventionTemplate in lib/firestore.js).
function TemplateTab({ user }) {
  const showToast = useToast()
  const [layers, setLayers] = useState(null) // { '1': [{id,title,priority}], … }
  const [saved, setSaved] = useState(null)
  const [saving, setSaving] = useState(false)
  // Las 7 capas se pliegan: al entrar solo está abierta la primera que tiene tareas, así la página
  // no se alarga con la plantilla completa.
  const [openLayers, setOpenLayers] = useState(null)

  useEffect(() => subscribeInterventionTemplate((t) => {
    setSaved(JSON.stringify(t?.layers || {}))
    setLayers((cur) => cur ?? (t?.layers || {}))
  }), [])

  if (!layers) return <div className={card}><p className="text-[13px] text-[#8A8A8A]">Cargando…</p></div>
  const dirty = JSON.stringify(layers) !== saved
  const list = (i) => layers[String(i + 1)] || []
  const setList = (i, next) => setLayers((l) => ({ ...l, [String(i + 1)]: next }))
  const total = LAYERS.reduce((n, _, i) => n + list(i).filter((t) => t.title.trim()).length, 0)
  const firstWithTasks = Math.max(0, LAYERS.findIndex((_, i) => list(i).length > 0))
  const openSet = openLayers ?? new Set([firstWithTasks])
  const toggleLayer = (i) => setOpenLayers((cur) => { const n = new Set(cur ?? [firstWithTasks]); if (n.has(i)) n.delete(i); else n.add(i); return n })

  const save = async () => {
    setSaving(true)
    try {
      const clean = {}
      LAYERS.forEach((_, i) => {
        clean[String(i + 1)] = list(i).filter((t) => t.title.trim()).map((t) => ({ id: t.id, title: t.title.trim(), priority: t.priority || 'media' }))
      })
      await withTimeout(saveInterventionTemplate(clean, actorNameFor(user)))
      setLayers(clean)
      setSaved(JSON.stringify(clean))
      showToast('Plantilla guardada.')
    } catch (e) {
      showToast(`No se pudo guardar: ${e.message}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className={card}>
        <h3 className="text-[15px] font-semibold text-[#F5F5F5]">Plantilla de Intervención</h3>
        <p className="mt-1 text-[12.5px] leading-relaxed text-[#888888]">
          Las tareas que trae cada capa de la metodología. Cuando un SPC pasa a <strong className="font-medium text-[#DDDDDD]">Intervención Activa</strong>, su Intervención nace con estas tareas, repartidas en las semanas de cada capa (con timeline y fecha límite), asignadas a su asociado responsable. Los cambios aplican a las Intervenciones que nazcan desde ahora; las que ya existen se pueden completar con “Aplicar plantilla” dentro de Workspace.
        </p>
      </div>

      <div className="-mb-2 flex justify-end px-1">
        <button type="button" onClick={() => setOpenLayers(openSet.size === LAYERS.length ? new Set() : new Set(LAYERS.map((_, k) => k)))} className="text-[12.5px] text-[#8A8A8A] transition-colors hover:text-[#F5F5F5]">
          {openSet.size === LAYERS.length ? 'Plegar todas' : 'Desplegar todas'}
        </button>
      </div>

      {LAYERS.map((name, i) => {
        const span = layerWeekSpan(i + 1, 8)
        const isOpen = openSet.has(i)
        const n = list(i).filter((t) => t.title.trim()).length
        return (
          <div key={name} className={card}>
            <BranchHead open={isOpen} onClick={() => toggleLayer(i)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 text-left">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2C2C2E] text-[11px] font-semibold text-[#F5F5F5]">{i + 1}</span>
              <span className="text-[14px] font-semibold text-[#F5F5F5]">{name}</span>
              {span && <span className="text-[11.5px] text-[#8A8A8A]">{span.startWeek === span.endWeek ? `Semana ${span.startWeek}` : `Semanas ${span.startWeek}–${span.endWeek}`} de 8</span>}
              <span className="ml-auto flex items-center gap-2 text-[11.5px] text-[#8A8A8A]">
                {n > 0 ? `${n} ${n === 1 ? 'tarea' : 'tareas'}` : 'Sin tareas'}
                <BranchChevron size={11} />
              </span>
            </BranchHead>
            <BranchGroup open={isOpen} indent={34} trunk={12} className="mt-1">
              {list(i).map((t, j) => (
                <BranchRow key={t.id} mid={20} className="py-[3px]">
                  <div className="flex items-center gap-2">
                    <input
                      value={t.title}
                      onChange={(e) => setList(i, list(i).map((x, k) => (k === j ? { ...x, title: e.target.value } : x)))}
                      placeholder="Título de la tarea"
                      className={inputClass}
                    />
                    <Select
                      value={t.priority || 'media'}
                      onChange={(e) => setList(i, list(i).map((x, k) => (k === j ? { ...x, priority: e.target.value } : x)))}
                      className="flex-shrink-0 rounded-xl border border-white/[0.08] bg-[#1A1A1A] px-2.5 py-2.5 text-[12.5px] text-[#F5F5F5] outline-none"
                    >
                      {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                    </Select>
                    <button type="button" onClick={() => setList(i, list(i).filter((_, k) => k !== j))} className="flex-shrink-0 px-2 text-[16px] text-[#8A8A8A] hover:text-[#EF5350]" title="Quitar tarea">×</button>
                  </div>
                </BranchRow>
              ))}
              <BranchRow mid={17} className="py-[3px]">
                <button
                  type="button"
                  onClick={() => setList(i, [...list(i), { id: Math.random().toString(36).slice(2, 10), title: '', priority: 'media' }])}
                  className="w-fit rounded-lg px-2.5 py-1.5 text-[12.5px] text-[#AAAAAA] hover:bg-white/[0.06] hover:text-[#F5F5F5]"
                >
                  + Agregar tarea
                </button>
              </BranchRow>
            </BranchGroup>
          </div>
        )
      })}

      <div className="sticky bottom-4 flex items-center gap-3 self-end rounded-2xl border border-white/[0.1] bg-[#141414]/95 px-4 py-2.5 backdrop-blur">
        <span className="text-[12.5px] text-[#888888]">{total} {total === 1 ? 'tarea' : 'tareas'} en la plantilla{dirty ? ' · sin guardar' : ''}</span>
        <button type="button" onClick={save} disabled={!dirty || saving} className="ador-btn-primary rounded-xl px-4 py-2 text-[12.5px] font-medium disabled:opacity-40">
          {saving ? 'Guardando…' : 'Guardar plantilla'}
        </button>
      </div>
    </div>
  )
}

function AccessTab() {
  const [settings, setSettings] = useState(null)
  const showToast = useToast()
  useEffect(() => subscribeAccessSettings(setSettings), [])
  const current = settings?.memberModules || DEFAULT_MEMBER_MODULES

  const toggle = (id) => {
    const next = current.includes(id) ? current.filter((m) => m !== id) : [...current, id]
    withTimeout(setMemberModules(next)).catch((e) => showToast(`No se pudo guardar: ${e.message}`))
  }

  return (
    <div className={card}>
      <h3 className="text-[15px] font-semibold text-[#F5F5F5]">Qué puede abrir un Miembro</h3>
      <p className="mt-1 text-[12.5px] leading-relaxed text-[#888888]">
        Los administradores ven todo. Un Miembro solo ve las secciones marcadas; las demás desaparecen de su menú y de la búsqueda.
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {MODULES.map((m) => {
          const on = m.always || current.includes(m.id)
          return (
            <label
              key={m.id}
              className="flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-colors"
              style={{ borderColor: on ? 'rgba(244,238,226,0.5)' : 'rgba(255,255,255,0.08)', background: on ? 'rgba(244,238,226,0.08)' : 'transparent', opacity: m.always ? 0.6 : 1 }}
            >
              <input type="checkbox" checked={on} disabled={m.always} onChange={() => toggle(m.id)} className="accent-[#F4EEE2]" />
              <span className="text-[13px] text-[#DDDDDD]">{m.label}</span>
              {m.sensitive && <span className="ml-auto text-[11px] text-[#E8C15A]">datos sensibles</span>}
              {m.always && <span className="ml-auto text-[11px] text-[#8A8A8A]">siempre</span>}
            </label>
          )
        })}
      </div>
      <p className="mt-3 text-[11.5px] text-[#8A8A8A]">Administración nunca está disponible para Miembros.</p>
    </div>
  )
}

function formatWhen(ts) {
  const d = ts?.toDate?.()
  if (!d) return ''
  return d.toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function ErrorsTab() {
  const [logs, setLogs] = useState([])
  const [open, setOpen] = useState(null)
  const showToast = useToast()
  useEffect(() => subscribeErrorLogs(setLogs), [])

  const resolve = (id) => withTimeout(resolveErrorLog(id)).catch((e) => showToast(e.message))
  const resolveAll = () => Promise.all(logs.map((l) => resolveErrorLog(l.id))).catch((e) => showToast(e.message))

  return (
    <div className={card}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold text-[#F5F5F5]">Errores recientes</h3>
          <p className="mt-1 text-[12.5px] text-[#888888]">Fallas ocurridas en el ADOR OS de cualquier persona. Se borran solas a los 30 días.</p>
        </div>
        {logs.length > 0 && (
          <button type="button" onClick={resolveAll} className="flex-shrink-0 rounded-lg border border-white/[0.1] px-3 py-1.5 text-[12px] text-[#AAAAAA] hover:text-[#F5F5F5]">
            Marcar todos como revisados
          </button>
        )}
      </div>
      {logs.length === 0 ? (
        <p className="mt-6 flex items-center gap-2 text-[13px] text-[#8FD19A]">
          <span className="h-2 w-2 rounded-full bg-[#4CAF50]" /> Sin errores registrados. Todo en orden.
        </p>
      ) : (
        <div className="mt-4 flex flex-col divide-y divide-white/[0.06]">
          {logs.map((l) => (
            <div key={l.id} className="py-3">
              <div className="flex items-start gap-3">
                <button type="button" onClick={() => setOpen(open === l.id ? null : l.id)} className="min-w-0 flex-1 text-left">
                  <p className="truncate text-[13px] text-[#F5F5F5]">{l.message}</p>
                  <p className="mt-0.5 text-[11.5px] text-[#8A8A8A]">
                    {formatWhen(l.createdAt)} · {l.userName || 'alguien'} · {l.module || l.path || '—'} · {l.source}
                  </p>
                </button>
                <button type="button" onClick={() => resolve(l.id)} className="flex-shrink-0 text-[12px] text-[#888888] hover:text-[#F5F5F5]">
                  Revisado
                </button>
              </div>
              {open === l.id && l.stack && <pre className="mt-2 max-h-[200px] overflow-auto rounded-lg bg-black/40 p-3 text-[11px] leading-relaxed text-[#999999]">{l.stack}</pre>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const SECTIONS = [
  { id: 'personas', label: 'Personas', hint: 'Quién entra y con qué rol', d: <><circle cx="9" cy="8" r="3.4" /><path d="M3 19c.6-3.4 3-5.2 6-5.2s5.4 1.8 6 5.2" /><path d="M16 5.2a3.2 3.2 0 0 1 0 5.8M18 14.2c1.9.6 3.1 2.2 3.5 4.8" /></> },
  { id: 'accesos', label: 'Accesos', hint: 'Qué módulos ve un Miembro', d: <><rect x="5" y="11" width="14" height="9" rx="2.2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></> },
  { id: 'plantilla', label: 'Plantilla', hint: 'Tareas de una Intervención', d: <><path d="M7 4h10a2 2 0 0 1 2 2v14l-4-2.5-3 2.5-3-2.5-4 2.5V6a2 2 0 0 1 2-2Z" /><path d="M9 9h6M9 13h4" /></> },
  { id: 'servicios', label: 'Servicios', hint: 'Tipos y modalidades de cobro', d: <><rect x="3.5" y="6" width="17" height="12" rx="2.4" /><path d="M3.5 10.5h17M7 15h3" /></> },
  { id: 'errores', label: 'Errores', hint: 'Fallos reportados por el equipo', d: <><path d="M12 4 3 19.5h18L12 4Z" /><path d="M12 10v4.2M12 17h.01" /></> },
  { id: 'datos', label: 'Datos', hint: 'Respaldos, Drive y ajustes', d: <><ellipse cx="12" cy="6.5" rx="7" ry="2.8" /><path d="M5 6.5v11c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-11M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8" /></> },
]
const NavIcon = ({ d, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>

function daysAgoText(date) {
  if (!date) return null
  const d = Math.floor((Date.now() - date.getTime()) / 86400000)
  return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`
}

// Estado del sistema de un vistazo: cuatro tarjetas con un punto verde / ámbar / rojo.
function Overview({ onOpen }) {
  const [allowed, setAllowed] = useState([])
  const [rawUsers, setRawUsers] = useState([])
  const [maintenance, setMaintenance] = useState({})
  const [errors, setErrors] = useState([])
  const [access, setAccess] = useState(null)
  useEffect(() => subscribeAllowedEmails(setAllowed), [])
  useEffect(() => subscribeUsersRaw(setRawUsers), [])
  useEffect(() => subscribeMaintenance(setMaintenance), [])
  useEffect(() => subscribeErrorLogs(setErrors), [])
  useEffect(() => subscribeAccessSettings(setAccess), [])
  const loggedIn = new Set(rawUsers.map((u) => (u.email || '').toLowerCase()))
  const invited = allowed.filter((a) => !loggedIn.has((a.id || a.email || '').toLowerCase())).length
  const backupAt = maintenance.lastBackup?.at?.toDate?.()
  const backupDays = backupAt ? Math.floor((Date.now() - backupAt.getTime()) / 86400000) : null
  const open = errors.filter((e) => !e.resolved).length
  const modules = (access?.memberModules || DEFAULT_MEMBER_MODULES).length
  const cards = [
    { id: 'personas', label: 'Personas', value: allowed.length, note: invited ? `${invited} ${invited === 1 ? 'invitada' : 'invitadas'}, aún no ${invited === 1 ? 'entra' : 'entran'}` : 'Todas han entrado', tone: invited ? '#E8C15A' : '#4CAF50' },
    { id: 'datos', label: 'Último respaldo', value: backupAt ? daysAgoText(backupAt) : 'Nunca', note: backupAt ? (backupDays > 14 ? 'Conviene hacer uno nuevo' : 'Al día') : 'Aún no hay ninguno', tone: !backupAt || backupDays > 14 ? '#EF5350' : backupDays > 7 ? '#E8C15A' : '#4CAF50', small: true },
    { id: 'errores', label: 'Errores abiertos', value: open, note: open ? 'Revísalos y márcalos' : 'Todo en calma', tone: open > 5 ? '#EF5350' : open ? '#E8C15A' : '#4CAF50' },
    { id: 'accesos', label: 'Módulos para Miembros', value: modules, note: `de ${MODULES.length} disponibles`, tone: '#F4EEE2' },
  ]
  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
      {cards.map((c) => (
        <button key={c.id} type="button" onClick={() => onOpen(c.id)} className="ador-glass flex flex-col items-start rounded-[22px] p-4 text-left transition-colors hover:bg-white/[0.07]">
          <span className="flex items-center gap-2 text-[12px] text-[#8E8E93]"><span className="h-2 w-2 rounded-full" style={{ background: c.tone }} />{c.label}</span>
          <span className={`mt-2 font-semibold leading-none tracking-[-0.02em] text-[#F5F5F5] ${c.small ? 'text-[22px]' : 'text-[30px]'}`}>{c.value}</span>
          <span className="mt-2 text-[12px] leading-snug text-[#8E8E93]">{c.note}</span>
        </button>
      ))}
    </div>
  )
}

function Group({ title, hint, children }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="px-1">
        <h3 className="text-[15px] font-semibold text-[#F5F5F5]">{title}</h3>
        {hint && <p className="mt-0.5 text-[12.5px] text-[#8E8E93]">{hint}</p>}
      </div>
      {children}
    </section>
  )
}

function SectionBody({ id, user }) {
  if (id === 'personas') return <PeopleTab user={user} />
  if (id === 'accesos') return <AccessTab />
  if (id === 'plantilla') return <TemplateTab user={user} />
  if (id === 'servicios') return <ServicesTab user={user} />
  if (id === 'errores') return <ErrorsTab />
  return (
    <div className="flex flex-col gap-8">
      <Group title="Empresa" hint="Dónde viven los archivos y cómo se organiza el equipo.">
        <DriveFolderSection user={user} />
        <RhythmSection actorName={user?.displayName || user?.email} />
      </Group>
      <Group title="Respaldos" hint="Una copia de todos los datos en tu Google Drive.">
        <BackupSection user={user} />
      </Group>
      <Group title="Apariencia" hint="Ambiente de temporada para toda la empresa.">
        <SeasonSection />
      </Group>
      <Group title="Diagnóstico" hint="Para comprobar que los avisos y la pantalla funcionan.">
        <DeadlineTestSection user={user} />
        <ScreenDiagnosticSection />
      </Group>
    </div>
  )
}

export default function AdminModule({ user }) {
  const phone = usePhone()
  const [tab, setTab] = useState(null) // null = portada (en teléfono) · en escritorio se usa 'personas' si no hay otra
  const current = tab || (phone ? null : 'personas')
  const meta = SECTIONS.find((x) => x.id === current)
  useEdgeSwipeBack(() => setTab(null), phone && Boolean(current))

  const header = (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#8A8A8A]">Solo administradores</p>
      <h1 className="ador-title mt-1">Administración</h1>
      <p className="mt-1 text-[13.5px] text-[#888888]">Quién entra a ADOR OS, qué puede ver cada rol, errores y datos de la empresa.</p>
    </div>
  )

  if (phone) {
    return (
      <div className="mx-auto flex w-full max-w-[900px] flex-col gap-5 px-4 pb-16 pt-6">
        {!current ? (
          <>
            {header}
            <Overview onOpen={setTab} />
            <div className="overflow-hidden rounded-[26px] bg-[#1C1C1E] [&>*+*]:border-t [&>*+*]:border-white/[0.06]">
              {SECTIONS.map((x) => (
                <button key={x.id} type="button" onClick={() => setTab(x.id)} className="flex w-full items-center gap-3.5 px-5 py-3.5 text-left active:bg-white/[0.05]">
                  <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#2C2C2E] text-[#E4DCCB]"><NavIcon d={x.d} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] text-[#F5F5F5]">{x.label}</span>
                    <span className="block text-[12.5px] text-[#8E8E93]">{x.hint}</span>
                  </span>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#636366" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="relative flex h-11 items-center justify-center">
              <button type="button" onClick={() => setTab(null)} aria-label="Volver a Administración" className="absolute left-0 flex h-11 w-11 items-center justify-center rounded-full bg-[#1C1C1E] text-[#F5F5F5]">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 6-6 6 6 6" /></svg>
              </button>
              <h2 className="text-[17px] font-semibold text-[#F5F5F5]">{meta?.label}</h2>
            </div>
            <SectionBody id={current} user={user} />
          </>
        )}
      </div>
    )
  }

  return (
    <motion.div initial={false} className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-8 pb-16 pt-10 lg:px-12">
      {header}
      <Overview onOpen={setTab} />
      <div className="grid grid-cols-[220px_minmax(0,1fr)] items-start gap-8">
        <nav aria-label="Secciones de Administración" className="sticky top-4 flex flex-col gap-0.5">
          {SECTIONS.map((x) => {
            const active = current === x.id
            return (
              <button key={x.id} type="button" onClick={() => setTab(x.id)} className="relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-white/[0.04]" style={{ color: active ? '#F5F5F5' : '#9A9A9F' }}>
                {active && <motion.span layoutId="admin-side" className="absolute inset-0 rounded-xl bg-white/[0.08]" transition={{ type: 'spring', stiffness: 500, damping: 34 }} />}
                <span className="relative"><NavIcon d={x.d} /></span>
                <span className="relative text-[14px] font-medium">{x.label}</span>
              </button>
            )
          })}
        </nav>
        <div className="min-w-0">
          <div className="mb-5">
            <h2 className="text-[20px] font-semibold tracking-[-0.01em] text-[#F5F5F5]">{meta?.label}</h2>
            <p className="mt-0.5 text-[13px] text-[#8E8E93]">{meta?.hint}</p>
          </div>
          <SectionBody id={current} user={user} />
        </div>
      </div>
    </motion.div>
  )
}
