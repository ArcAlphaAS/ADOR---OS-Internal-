import { notifyFail } from '../../lib/notifyFail'
import { toggleScreenDiagnostic, screenInfo } from '../../lib/screenDiagnostic'
import { useEffect, useState } from 'react'
import { subscribeUserProfile, subscribeMaintenance, recordBackup, subscribeDriveFolder, setDriveFolder, subscribeSeasonSettings, setSeasonsOff, subscribeTeamRhythm, saveTeamRhythm } from '../../lib/firestore'
import { useDrivePicker } from '../../hooks/useDrivePicker'
import { isAdmin } from '../../lib/permissions'
import { exportAllData, backupFileName } from '../../lib/backup'
import { uploadBackupToDrive, connectDrive, DriveNeedsConnectError } from '../../lib/googleDrive'
import { auth } from '../../firebase'

// Administración → Datos: the company's Drive folder and "Exportar todo".
// (Moved here from Configuración — both are admin-only.)
const COLLECTION_LABELS = {
  clients: 'clientes',
  tasks: 'tareas',
  chatChannels: 'canales',
  chatDms: 'mensajes directos',
  knowledgeDocs: 'documentos',
  expenses: 'gastos',
  incomes: 'ingresos',
  objetivos: 'objetivos',
  directoryPeople: 'directorio',
}

// "Carpeta de ADOR en Drive" (admins): the company's shared folder — made in
// one partner's Drive and shared with the others as Editor. Once chosen,
// uploads from ADOR OS (Google's picker "Subir" tab) land in it and backups
// go to its "Respaldos" subfolder. See lib/googleDrive.js.
export function DriveFolderSection({ user }) {
  const [profile, setProfile] = useState(null)
  const [folder, setFolder] = useState(null)
  const [error, setError] = useState('')
  const drive = useDrivePicker('admin')
  useEffect(() => (user?.uid && user.uid !== 'preview' ? subscribeUserProfile(user.uid, setProfile) : undefined), [user?.uid])
  useEffect(() => subscribeDriveFolder(setFolder), [])
  if (!profile || !isAdmin(profile)) return null

  const choose = async () => {
    setError('')
    const [picked] = await drive.pick({ folderOnly: true, title: 'Elige la carpeta de ADOR (compartida con tus socios)' })
    if (!picked) return
    try {
      await setDriveFolder({ fileId: picked.fileId, name: picked.name, url: picked.url })
    } catch (e) {
      setError(e.message)
    }
  }

  return (
    <div className="ador-glass w-full rounded-xl px-4 py-3">
      <span className="block text-[13px] font-medium text-[#F5F5F5]">Carpeta de ADOR en Drive</span>
      <span className="mt-0.5 block text-[12px] leading-relaxed text-[#888888]">
        {folder
          ? 'Lo que se sube desde ADOR OS va aquí, y los respaldos a su subcarpeta “Respaldos”.'
          : 'Crea una carpeta “ADOR” en tu Drive, compártela con tus socios como Editor y elígela aquí. Así los archivos son de la empresa, no de una persona.'}
      </span>
      {folder && (
        <a href={folder.url} target="_blank" rel="noopener noreferrer" className="mt-1.5 block truncate text-[12px] text-[#F4EEE2] hover:underline">
          📁 {folder.name}
        </a>
      )}
      <button type="button" onClick={choose} disabled={drive.busy} className="mt-2.5 rounded-lg border border-white/[0.12] px-3 py-1.5 text-[12px] text-[#DDDDDD] hover:border-white/[0.25] disabled:opacity-50">
        {drive.busy ? 'Abriendo Google Drive…' : folder ? 'Cambiar carpeta' : 'Elegir carpeta'}
      </button>
      {error && <p className="mt-2 text-[12px] text-[#EF8A88]">{error}</p>}
      {drive.prompt}
    </div>
  )
}

// "Exportar todo" (admins only): reads every collection and saves one JSON
// file to "ADOR OS — Respaldos" in your Google Drive. See lib/backup.js
// for what's in it and what's deliberately left out.
export function BackupSection({ user }) {
  const [profile, setProfile] = useState(null)
  const [maintenance, setMaintenance] = useState({})
  const [state, setState] = useState({ phase: 'idle' }) // idle | working | done | needsConnect | error

  useEffect(() => (user?.uid && user.uid !== 'preview' ? subscribeUserProfile(user.uid, setProfile) : undefined), [user?.uid])
  useEffect(() => subscribeMaintenance(setMaintenance), [])

  if (!profile || !isAdmin(profile)) return null
  const last = maintenance.lastBackup
  const lastAt = last?.at?.toDate?.()

  const run = async () => {
    setState({ phase: 'working', label: 'Leyendo datos…' })
    try {
      const backup = await exportAllData((name) => setState({ phase: 'working', label: `Leyendo ${COLLECTION_LABELS[name] || name}…` }))
      setState({ phase: 'working', label: 'Guardando en tu Google Drive…' })
      const file = await uploadBackupToDrive(user.uid, backupFileName(), JSON.stringify(backup, null, 1))
      await recordBackup({ by: user.displayName || user.email, link: file.webViewLink, documentCount: backup.documentCount }).catch(() => {})
      setState({ phase: 'done', link: file.webViewLink, count: backup.documentCount })
    } catch (error) {
      if (error instanceof DriveNeedsConnectError) setState({ phase: 'needsConnect', message: error.message })
      else setState({ phase: 'error', message: error.message })
    }
  }

  return (
    <div className="ador-glass w-full rounded-xl px-4 py-3">
      <span className="block text-[13px] font-medium text-[#F5F5F5]">Respaldo de datos</span>
      <span className="mt-0.5 block text-[12px] leading-relaxed text-[#888888]">
        Guarda una copia completa de ADOR OS en Google Drive (en la carpeta de ADOR si está elegida; si no, en “ADOR OS — Respaldos” de tu Drive).
      </span>
      {lastAt && (
        <span className="mt-1.5 block text-[11px] text-[#8A8A8A]">
          Último: {lastAt.toLocaleDateString('es', { day: 'numeric', month: 'short' })} {lastAt.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })} · {last.by}
          {last.link && (
            <a href={last.link} target="_blank" rel="noopener noreferrer" className="ml-1.5 text-[#F4EEE2] hover:underline">
              abrir
            </a>
          )}
        </span>
      )}

      <div className="mt-2.5">
        {state.phase === 'working' ? (
          <span className="flex items-center gap-2 text-[12px] text-[#AAAAAA]">
            <span className="h-3 w-3 animate-spin rounded-full border border-white/60 border-t-transparent" /> {state.label}
          </span>
        ) : state.phase === 'needsConnect' ? (
          <span className="flex flex-col gap-1.5">
            <span className="text-[12px] text-[#AAAAAA]">{state.message} Solo pide permiso para los archivos que ADOR OS crea o que tú eliges.</span>
            <button type="button" onClick={() => connectDrive(user.uid, 'admin')} className="self-start rounded-lg bg-[#F5F5F5] px-3 py-1.5 text-[12px] font-medium text-[#0A0A0A] hover:bg-white">
              Conectar Google Drive
            </button>
          </span>
        ) : (
          <button type="button" onClick={run} className="rounded-lg bg-[#F5F5F5] px-3 py-1.5 text-[12px] font-medium text-[#0A0A0A] hover:bg-white">
            Exportar todo a Drive
          </button>
        )}
        {state.phase === 'done' && (
          <p className="mt-2 text-[12px] text-[#8FD19A]">
            Listo — {state.count} registros guardados.{' '}
            {state.link && (
              <a href={state.link} target="_blank" rel="noopener noreferrer" className="underline">
                Ver en Drive
              </a>
            )}
          </p>
        )}
        {state.phase === 'error' && <p className="mt-2 text-[12px] text-[#EF8A88]">{state.message}</p>}
      </div>
    </div>
  )
}


// "Ambiente de temporada": company-wide on/off for the festive touches
// (lib/seasons.js). Only admins reach this screen.
// "Probar avisos de fecha": ejecuta ahora el mismo proceso que corre solo cada 30 min
// y dice si la cuenta de servicio y las variables de Cloudflare están bien puestas.
export function DeadlineTestSection({ user }) {
  const [profile, setProfile] = useState(null)
  const [state, setState] = useState(null)
  useEffect(() => (user?.uid && user.uid !== 'preview' ? subscribeUserProfile(user.uid, setProfile) : undefined), [user?.uid])
  if (!profile || !isAdmin(profile)) return null
  const runAll = async () => {
    setState({ busy: true })
    try {
      const token = await auth.currentUser.getIdToken()
      const res = await fetch('/api/jobs/run', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
      setState({ all: await res.json() })
    } catch (e) {
      setState({ all: { ok: false, error: e.message } })
    }
  }
  const run = async () => {
    setState({ busy: true })
    try {
      const token = await auth.currentUser.getIdToken()
      const res = await fetch('/api/deadlines/run', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
      setState({ result: await res.json() })
    } catch (e) {
      setState({ result: { ok: false, error: e.message } })
    }
  }
  const r = state?.result
  return (
    <div className="ador-glass w-full rounded-xl px-4 py-3">
      <span className="block text-[13px] font-medium text-[#F5F5F5]">Avisos de fecha límite</span>
      <span className="mt-0.5 block text-[12px] leading-relaxed text-[#888888]">Cada 30 minutos el servidor avisa de las tareas que vencen mañana, hoy o ya vencieron, aunque la app esté cerrada. Aquí puedes probarlo ahora.</span>
      <button type="button" onClick={run} disabled={state?.busy} className="mt-2.5 rounded-lg bg-[#F5F5F5] px-3 py-1.5 text-[12px] font-medium text-[#0A0A0A] disabled:opacity-60">{state?.busy ? 'Probando…' : 'Probar avisos de fecha'}</button>
      <button type="button" onClick={runAll} disabled={state?.busy} className="ml-2 mt-2.5 rounded-lg bg-white/[0.1] px-3 py-1.5 text-[12px] font-medium text-[#F5F5F5] disabled:opacity-60">Ejecutar todos los trabajos ahora</button>
      {state?.all && (
        <p className="mt-2 text-[12px] leading-relaxed" style={{ color: state.all.ok ? '#8FD19A' : '#EF8A88' }}>
          {state.all.ok && state.all.report?.skipped && 'Faltan variables en Cloudflare: no hizo nada.'}
          {state.all.ok && !state.all.report?.skipped && Object.entries(state.all.report || {}).map(([k, v]) => `${k}: ${v}`).join(' · ')}
          {!state.all.ok && state.all.missing && `Faltan en Cloudflare: ${state.all.missing.join(', ')}.`}
          {!state.all.ok && !state.all.missing && `No funcionó: ${state.all.error || 'error desconocido'}.`}
        </p>
      )}
      {r && (
        <p className="mt-2 text-[12px] leading-relaxed" style={{ color: r.ok ? '#8FD19A' : '#EF8A88' }}>
          {r.ok && r.skipped && 'Faltan variables en Cloudflare: no hizo nada.'}
          {r.ok && !r.skipped && r.sample && r.noDevice && 'El proceso funciona, pero no tienes notificaciones activadas en este dispositivo. Actívalas en Configuración → Notificaciones y vuelve a probar.'}
          {r.ok && !r.skipped && r.sample && !r.noDevice && `Funciona ✓ — no había tareas por avisar, así que te mandé un aviso de prueba (${r.sent}).`}
          {r.ok && !r.skipped && !r.sample && `Funciona ✓ — se enviaron ${r.sent || 0} avisos ahora.`}
          {!r.ok && r.missing && `Faltan en Cloudflare: ${r.missing.join(', ')}.`}
          {!r.ok && !r.missing && `No funcionó: ${r.error || 'error desconocido'}.`}
        </p>
      )}
    </div>
  )
}

// Horario núcleo y pausa de almuerzo: solo orientan al agendar reuniones (aviso suave en Calendario).
export function RhythmSection({ actorName }) {
  const [saved, setSaved] = useState(null)
  useEffect(() => subscribeTeamRhythm(setSaved), [])
  if (!saved) return null
  const r = { enabled: true, coreFrom: '10:00', coreTo: '16:00', lunchFrom: '13:00', lunchTo: '14:00', ...saved }
  const save = (patch) => saveTeamRhythm(patch, actorName).catch(notifyFail)
  const time = 'rounded-lg bg-white/[0.08] px-2 py-1 text-[12px] text-[#F5F5F5] outline-none [color-scheme:dark]'
  return (
    <div className="ador-glass w-full rounded-xl px-4 py-3">
      <div className="flex items-center justify-between gap-4">
        <span>
          <span className="block text-[13px] font-medium text-[#F5F5F5]">Ritmo del equipo</span>
          <span className="mt-0.5 block text-[12px] leading-relaxed text-[#888888]">Las reuniones se concentran en un horario núcleo y se respeta la pausa de almuerzo; fuera de ese horario cada quien organiza su día con libertad. Al agendar, el calendario avisa si una reunión cae fuera. Es solo una guía, no bloquea nada.</span>
        </span>
        <button type="button" onClick={() => save({ enabled: !r.enabled })} aria-pressed={r.enabled} className="relative h-[22px] w-[38px] flex-shrink-0 rounded-full transition-colors duration-200" style={{ background: r.enabled ? '#B8860B' : 'rgba(255,255,255,0.12)' }}>
          <span className="absolute top-[2px] h-[18px] w-[18px] rounded-full bg-white transition-transform duration-200" style={{ left: 2, transform: `translateX(${r.enabled ? 16 : 0}px)` }} />
        </button>
      </div>
      {r.enabled && (
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-[#C9C9C9]">
          <span className="flex items-center gap-2">Horario núcleo <input type="time" className={time} value={r.coreFrom} onChange={(e) => e.target.value && save({ coreFrom: e.target.value })} /> a <input type="time" className={time} value={r.coreTo} onChange={(e) => e.target.value && save({ coreTo: e.target.value })} /></span>
          <span className="flex items-center gap-2">Almuerzo <input type="time" className={time} value={r.lunchFrom} onChange={(e) => e.target.value && save({ lunchFrom: e.target.value })} /> a <input type="time" className={time} value={r.lunchTo} onChange={(e) => e.target.value && save({ lunchTo: e.target.value })} /></span>
        </div>
      )}
    </div>
  )
}

export function SeasonSection() {
  const [settings, setSettings] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => subscribeSeasonSettings(setSettings), [])
  if (!settings) return null
  const off = !!settings.off
  const toggle = async () => {
    setError('')
    try {
      await setSeasonsOff(!off)
    } catch (e) {
      setError(e.message)
    }
  }
  return (
    <div className="ador-glass flex w-full items-center justify-between gap-4 rounded-xl px-4 py-3">
      <span>
        <span className="block text-[13px] font-medium text-[#F5F5F5]">Ambiente de temporada</span>
        <span className="mt-0.5 block text-[12px] leading-relaxed text-[#888888]">
          Un toque sutil en fechas especiales (Halloween, Navidad, Fiestas Patrias…). Vale para todo el equipo.
        </span>
        {error && <span className="mt-1 block text-[12px] text-[#EF8A88]">{error}</span>}
      </span>
      <button
        type="button"
        onClick={toggle}
        aria-pressed={!off}
        className="relative h-[22px] w-[38px] flex-shrink-0 rounded-full transition-colors duration-200"
        style={{ background: off ? 'rgba(255,255,255,0.12)' : '#B8860B' }}
      >
        <span className="absolute top-[2px] h-[18px] w-[18px] rounded-full bg-white transition-transform duration-200" style={{ left: 2, transform: `translateX(${!off ? 16 : 0}px)` }} />
      </button>
    </div>
  )
}

// Herramienta para revisar la pantalla de un teléfono: marca los bordes que usa la app.
export function ScreenDiagnosticSection() {
  const [on, setOn] = useState(false)
  return (
    <div className="ador-glass flex w-full items-center justify-between gap-4 rounded-xl px-4 py-3">
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-[#F5F5F5]">Diagnóstico de pantalla</span>
        <span className="mt-0.5 block text-[12px] leading-relaxed text-[#888888]">
          Marca los bordes reales de la pantalla (magenta, cian y verde) para ver qué zona usa la app en un teléfono. Vuelve a tocarlo para quitarlo.
        </span>
        <span className="mt-1 block break-words text-[11px] text-[#636366]">{screenInfo()}</span>
      </span>
      <button
        type="button"
        onClick={() => setOn(toggleScreenDiagnostic())}
        className="flex-shrink-0 rounded-full bg-white/[0.1] px-4 py-2 text-[12.5px] font-medium text-[#F5F5F5] hover:bg-white/[0.16]"
      >
        {on ? 'Quitar marcas' : 'Marcar bordes'}
      </button>
    </div>
  )
}
