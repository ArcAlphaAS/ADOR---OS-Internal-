import { useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useWorkspaceData } from '../../hooks/useWorkspaceData'
import { subscribeNotes, getUserProfile, saveUserProfile } from '../../lib/firestore'
import { computeWorkload, isDueToday, isOverdue, isPendingFor } from '../../lib/workspace'
import { KanbanIcon, ListViewIcon, TimelineIcon, CalendarIcon, GridIcon } from '../icons'
import WorkspaceSidebar from './WorkspaceSidebar'
import PhoneAgenda from './PhoneAgenda'
import PhoneLista from './PhoneLista'
import CardSkeleton from '../common/CardSkeleton'
import PhoneTaskCalendar from './PhoneTaskCalendar'
import usePhone from '../../hooks/usePhone'
import { useAccess } from '../../hooks/useAccess'
import HoyView from './HoyView'
import { TaskIndexContext } from './TaskIndexContext'
import ListaView from './ListaView'
import PersonalOverview from './PersonalOverview'
import KanbanView from './KanbanView'
import TimelineView from './TimelineView'
import CalendarView from './CalendarView'
import TaskDetailPanel from './TaskDetailPanel'
import NewProyectoModal from './NewProyectoModal'
import ViewToolbar from './ViewToolbar'
import BulkBar from './BulkBar'
import { applyTaskFilters, activeFilterCount, DEFAULT_FILTERS, DEFAULT_SORT, DEFAULT_GROUP } from '../../lib/workspaceFilters'
import Select from '../common/Select'

function actorNameFor(user) {
  return user?.displayName || user?.email?.split('@')[0] || 'Usuario'
}

// "Hoy" leads the list on purpose — see HoyView.jsx for the reasoning
// (Sunsama/Akiflow's "today first" model over Linear's backlog-triage one).
// Every tab now carries a text label, not just an icon, after direct
// feedback that an icon-only switcher didn't read as self-explanatory to a
// non-technical founder opening this for the first time. Notas used to be
// its own tab here — folded into Hoy the same day (see HoyView.jsx) after
// feedback that a separate personal-notebook tab felt redundant with a
// personal-today tab; there's only one "your day" screen now.
const VIEWS = [
  { id: 'hoy', label: 'Mis tareas', Icon: CalendarIcon },
  { id: 'lista', label: 'Lista', Icon: ListViewIcon },
  { id: 'kanban', label: 'Kanban', Icon: KanbanIcon },
  { id: 'timeline', label: 'Timeline', Icon: TimelineIcon },
  { id: 'calendario', label: 'Calendario', Icon: GridIcon },
]

const HEADER_COPY = {
  hoy: {
    title: () => 'Hoy',
    subtitle: () => 'Lo vencido, lo que vence hoy, y lo que anotes — tu único punto de partida del día.',
  },
}

export default function WorkspaceModule({ user, focusTaskId, onFocusHandled, onNavigate }) {
  const { workstreams, tasksByWorkstream, tasks, users, userById, loaded } = useWorkspaceData()
  const [notes, setNotes] = useState([])
  const [view, setView] = useState('hoy')
  // Mis tareas se puede ver de dos formas: por tiempo (vencidas, hoy, próximas) o por proyecto (tus tareas agrupadas
  // por proyecto, con tu avance en cada uno). Es lo mismo, mirado desde dos lados; se recuerda la última elegida.
  const [mineMode, setMineMode] = useState(() => {
    try { return localStorage.getItem('ador_mine_mode') === 'proyecto' ? 'proyecto' : 'tiempo' } catch { return 'tiempo' }
  })
  const changeMineMode = (m) => {
    setMineMode(m)
    try { localStorage.setItem('ador_mine_mode', m) } catch { /* sin almacenamiento */ }
  }
  const [selectedWorkstreamId, setSelectedWorkstreamId] = useState(null)
  const [onlyMine, setOnlyMine] = useState(false)
  const [openTaskId, setOpenTaskId] = useState(null)
  const [panelSection, setPanelSection] = useState(null) // 'comments' = the bubble on a row
  const [panelOrigin, setPanelOrigin] = useState(null) // posición de la tarjeta tocada (teléfono): el panel crece desde ahí
  const openTaskPanel = (t, section = null, rect = null) => {
    setPanelSection(section)
    setPanelOrigin(rect)
    setOpenTaskId(t.id)
  }
  const [showNewProyecto, setShowNewProyecto] = useState(false)
  // Filters / sort / grouping follow you between Lista, Kanban and Timeline;
  // saved views are the only part that persists (users/{uid}.workspaceSavedViews).
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [sort, setSort] = useState(DEFAULT_SORT)
  const [group, setGroup] = useState(DEFAULT_GROUP)
  const [savedViews, setSavedViews] = useState([])
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState(() => new Set())

  const actorName = actorNameFor(user)
  const access = useAccess()
  const phone = usePhone()

  useEffect(() => subscribeNotes(setNotes), [])

  // Opens straight to a task's detail panel when arriving from a
  // global-search result (see AppShell.jsx's `focus` state / SearchResults.jsx).
  useEffect(() => {
    if (!focusTaskId) return
    setOpenTaskId(focusTaskId)
    onFocusHandled?.()
  }, [focusTaskId, onFocusHandled])

  useEffect(() => {
    if (!user?.uid) return
    getUserProfile(user.uid).then((profile) => {
      // Falls back to 'hoy' for anyone whose stored preference is the now-
      // removed 'notas' tab (folded into Hoy — see VIEWS above).
      if (profile?.workspaceView && VIEWS.some((v) => v.id === profile.workspaceView)) setView(profile.workspaceView)
      if (Array.isArray(profile?.workspaceSavedViews)) setSavedViews(profile.workspaceSavedViews)
    })
  }, [user?.uid])

  const dirRef = useRef(0)
  const changeView = (next) => {
    // El contenido nuevo entra desde el lado hacia el que te mueves en las pestañas.
    dirRef.current = Math.sign(VIEWS.findIndex((v) => v.id === next) - VIEWS.findIndex((v) => v.id === view))
    setView(next)
    if (user?.uid && user.uid !== 'preview') saveUserProfile(user.uid, { workspaceView: next })
  }

  const workstreamById = Object.fromEntries(workstreams.map((w) => [w.id, w]))

  // A task pending your own confirmation (see AssignmentConfirmGate.jsx)
  // doesn't count as "yours" yet anywhere in Workspace — it's excluded from
  // Personal counts/filters and Hoy until you accept or reject it.
  const isMine = (t) => (t.assignedTo || []).includes(user?.uid) && !isPendingFor(t, user?.uid)
  const myTaskCount = tasks.filter((t) => isMine(t) && t.status !== 'completado').length
  const myUrgentCount = tasks.filter((t) => isMine(t) && t.status !== 'completado' && (isOverdue(t) || isDueToday(t))).length
  const workload = computeWorkload(tasks, users)
  const tasksIndex = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks])

  // Equipo scope (Todo / a selected Intervención / Proyecto) and the
  // Personal filter (everything assigned to me, any workstream) are
  // mutually exclusive — one active scope at a time, applied only to the
  // Lista/Kanban/Timeline team views. Hoy (above) is its own always-personal
  // view and doesn't go through this at all.
  const matchesFilter = (t) => (onlyMine ? isMine(t) : true)

  const byWorkstream = selectedWorkstreamId ? workstreams.filter((w) => w.id === selectedWorkstreamId) : workstreams
  const filtersOn = activeFilterCount(filters) > 0
  const visibleTasks = applyTaskFilters(
    tasks.filter((t) => (!selectedWorkstreamId || t.workstreamId === selectedWorkstreamId) && matchesFilter(t)),
    filters
  )
  const visibleTasksByWorkstream = new Map()
  for (const t of visibleTasks) {
    if (!t.workstreamId) continue
    visibleTasksByWorkstream.set(t.workstreamId, [...(visibleTasksByWorkstream.get(t.workstreamId) || []), t])
  }
  const visibleWorkstreams = onlyMine || filtersOn ? byWorkstream.filter((w) => (visibleTasksByWorkstream.get(w.id) || []).length > 0) : byWorkstream

  const selectWorkstream = (id) => {
    setOnlyMine(false)
    setSelectedWorkstreamId(id)
  }
  const toggleOnlyMine = () => {
    setSelectedWorkstreamId(null)
    setOnlyMine((v) => !v)
  }

  const openTask = tasks.find((t) => t.id === openTaskId) || null
  const lastSelRef = useRef(null)
  const toggleSelected = (id, opts) => {
    if (opts?.enter) setSelectMode(true)
    let range = null
    if (opts?.range && lastSelRef.current && lastSelRef.current !== id) {
      const ids = [...document.querySelectorAll('[data-task-id]')].map((el) => el.getAttribute('data-task-id'))
      const a = ids.indexOf(lastSelRef.current), b = ids.indexOf(id)
      if (a >= 0 && b >= 0) range = ids.slice(Math.min(a, b), Math.max(a, b) + 1)
    }
    lastSelRef.current = id
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (range) range.forEach((x) => next.add(x))
      else next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }
  // Esc sale del modo selección; ⌘A selecciona todas las filas visibles de la Lista.
  useEffect(() => {
    if (!selectMode) return
    const onKey = (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable) return
      if (e.key === 'Escape') { setSelectMode(false); setSelectedIds(new Set()) }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        setSelectedIds(new Set([...document.querySelectorAll('[data-task-id]')].map((el) => el.getAttribute('data-task-id'))))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectMode])
  const endSelection = () => {
    setSelectMode(false)
    setSelectedIds(new Set())
  }
  const persistViews = (next) => {
    setSavedViews(next)
    if (user?.uid && user.uid !== 'preview') saveUserProfile(user.uid, { workspaceSavedViews: next })
  }
  const showToolbar = view !== 'hoy' && !(view === 'lista' && onlyMine)
  const headerCopy = HEADER_COPY[view]
  // Page titles for the Lista/Kanban/Timeline scopes — deliberately not
  // "Workspace" here (direct feedback: "Workspace" is the whole section's
  // name, using it again as a page title inside itself said nothing about
  // whether you're looking at your own work or the team's). "Personal" and
  // "Grupo" stay as the short sidebar labels; the page title spells out the
  // same distinction more fully.
  const title = headerCopy ? headerCopy.title() : onlyMine ? 'Proyectos Individuales' : 'Proyectos Colaborativos'
  const subtitle = headerCopy
    ? headerCopy.subtitle()
    : onlyMine
      ? 'Todo lo asignado a ti, cruzando Intervenciones y Proyectos Internos.'
      : 'Intervenciones y Proyectos Internos — todo lo que ADOR ejecuta con el equipo.'

  return (
    <TaskIndexContext.Provider value={tasksIndex}>
    <motion.div
      initial={false}
      className={phone ? 'ador-ws-phone flex' : '-mt-16 flex h-[calc(100%+4rem)]'}
    >
      {/* La barra lateral está siempre: antes se escondía en "Mis tareas" y todo el contenido saltaba 232 px al
          cambiar de pestaña. "Personal" abre Mis tareas; elegir Equipo o un proyecto desde Mis tareas lleva a Lista. */}
      <WorkspaceSidebar
        canManage={access.isAdmin}
        taskCounts={Object.fromEntries([...tasksByWorkstream.entries()].map(([k, v]) => [k, v.length]))}
        openCounts={Object.fromEntries([...tasksByWorkstream.entries()].map(([k, v]) => [k, v.filter((t) => t.status !== 'completado').length]))}
        actorName={actorName}
        workstreams={workstreams}
        selectedId={selectedWorkstreamId}
        personalActive={view === 'hoy'}
        onPersonal={() => { setOnlyMine(false); setSelectedWorkstreamId(null); changeView('hoy') }}
        onSelect={(id) => { selectWorkstream(id); if (view === 'hoy') changeView('lista') }}
        onNewProyecto={() => setShowNewProyecto(true)}
        onlyMine={onlyMine}
        onToggleOnlyMine={toggleOnlyMine}
        myTaskCount={myTaskCount}
        workload={workload}
      />

      <div className={`min-w-0 flex-1 px-4 md:px-8 ${phone ? 'pb-[calc(var(--sab,0px)+120px)] pt-6' : 'overflow-y-auto pb-16 pt-[88px] [scrollbar-gutter:stable] lg:pt-[104px]'}`}>
        {/* Hoy renders its own richer header (date, rotating quote, live
            stats — see HoyHeader in HoyView.jsx), so the generic
            title/subtitle here would just be a redundant second "Hoy"
            sitting right above it. Every other view still uses it. */}
        {phone ? (
          <div className="mb-5 flex flex-col gap-3.5">
            <h1 className="ador-title">Workspace</h1>
            {/* Las vistas como filas de chips con su nombre (sin iconos sueltos que adivinar). */}
            <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]">
              <div className="flex gap-2">
                {VIEWS.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => changeView(v.id)}
                    className="flex flex-shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-[13.5px] font-medium"
                    style={{ background: view === v.id ? '#F5F5F5' : '#1C1C1E', color: view === v.id ? '#0A0A0A' : '#9A9A9A' }}
                  >
                    {v.id === 'timeline' ? 'Agenda' : v.label}
                    {v.id === 'hoy' && myUrgentCount > 0 && view !== 'hoy' && <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-semibold" style={{ background: '#EF5350', color: '#F5F5F5' }}>{myUrgentCount}</span>}
                  </button>
                ))}
              </div>
            </div>
            {view !== 'hoy' && (
              <Select
                value={onlyMine ? '__mine' : selectedWorkstreamId || '__all'}
                onChange={(e) => {
                  const v = e.target.value
                  if (v === '__mine') {
                    if (!onlyMine) toggleOnlyMine()
                  } else selectWorkstream(v === '__all' ? null : v)
                }}
                className="w-full rounded-full bg-[#1C1C1E] px-5 py-3 text-[16px] text-[#F5F5F5] outline-none"
              >
                <option value="__mine">Personal — asignadas a mí</option>
                <option value="__all">Equipo — todas las tareas</option>
                {workstreams.map((w) => (
                  <option key={w.id} value={w.id}>{w.name}</option>
                ))}
              </Select>
            )}
          </div>
        ) : (
        <div className="mb-6 flex flex-col gap-4">
          {/* Siempre el mismo orden: el nombre de la sección, debajo el selector de vistas y,
              debajo, el título de la vista que estás viendo (Mis tareas, Proyectos…). */}
          <h1 className="ador-title">Workspace</h1>
          {/* A real iOS segmented control slides its selection background
              between segments rather than just recoloring each one —
              Motion's layoutId does exactly that: the same element "moves"
              from the old active button to the new one with a spring. */}
          <div className="ador-glass flex w-fit items-center gap-1 rounded-full p-1">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => changeView(v.id)}
                className="relative flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors duration-150"
                style={{ color: view === v.id ? '#0A0A0A' : '#888888' }}
              >
                {view === v.id && (
                  <motion.div
                    layoutId="workspace-view-indicator"
                    className="absolute inset-0 rounded-full"
                    style={{ background: '#F5F5F5' }}
                    transition={{ type: 'spring', stiffness: 500, damping: 34 }}
                  />
                )}
                <span className="relative flex items-center gap-1.5">
                  <v.Icon size={14} />
                  <span className="hidden sm:inline">{v.label}</span>
                  {v.id === 'hoy' && myUrgentCount > 0 && view !== 'hoy' && (
                    <span
                      className="flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-semibold"
                      style={{ background: '#EF5350', color: '#F5F5F5' }}
                    >
                      {myUrgentCount}
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
          {/* Phones: the side filter column is hidden, so the same choice
              (Personal / Grupo / one workstream) is a compact select here. */}
          {view !== 'hoy' && (
            <Select
              value={onlyMine ? '__mine' : selectedWorkstreamId || '__all'}
              onChange={(e) => {
                const v = e.target.value
                if (v === '__mine') {
                  if (!onlyMine) toggleOnlyMine()
                } else selectWorkstream(v === '__all' ? null : v)
              }}
              className="w-full rounded-xl border border-white/[0.1] bg-[#141414] px-3 py-2 text-[13px] text-[#DDDDDD] outline-none md:hidden"
            >
              <option value="__mine">Personal — lo mío</option>
              <option value="__all">Grupo — todo el equipo</option>
              {workstreams.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          )}
          {view !== 'hoy' && (
            <div>
              <h2 className="ador-subtitle">{title}</h2>
              <p className="mt-0.5 text-[13px] text-[#888888]">{subtitle}</p>
            </div>
          )}
        </div>
        )}

        {showToolbar && (
          <ViewToolbar
            filters={filters}
            onFilters={setFilters}
            sort={sort}
            onSort={setSort}
            group={group}
            onGroup={setGroup}
            users={users}
            savedViews={savedViews}
            onSaveView={(name) => persistViews([...savedViews, { id: Math.random().toString(36).slice(2, 10), name, filters, sort, group }])}
            onApplyView={(v) => {
              setFilters(v.filters || DEFAULT_FILTERS)
              setSort(v.sort || DEFAULT_SORT)
              setGroup(v.group || DEFAULT_GROUP)
            }}
            onDeleteView={(id) => persistViews(savedViews.filter((v) => v.id !== id))}
            showGroup={view === 'lista'}
            showSort={view === 'lista'}
            selectMode={selectMode}
            onToggleSelect={view === 'lista' ? () => (selectMode ? endSelection() : setSelectMode(true)) : null}
            resultCount={visibleTasks.length}
          />
        )}

        {phone && !loaded && view !== 'kanban' && <CardSkeleton rows={5} />}
        <AnimatePresence initial={false}>
          {phone && !loaded && view !== 'kanban' ? null : view === 'hoy' ? (
            <motion.div key="hoy" initial={{ opacity: 0, x: dirRef.current * 22 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0 } }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
              {!phone && (
                <div className="mb-5 flex justify-end">
                  <div className="inline-flex gap-0.5 rounded-full bg-white/[0.07] p-1" role="tablist" aria-label="Cómo ver tus tareas">
                    {[['tiempo', 'Por tiempo'], ['proyecto', 'Por proyecto']].map(([id, label]) => (
                      <button key={id} type="button" role="tab" aria-selected={mineMode === id} onClick={() => changeMineMode(id)} className="relative rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors" style={{ color: mineMode === id ? '#0A0A0A' : '#A8A8AD' }}>
                        {mineMode === id && <motion.span layoutId="mine-mode" className="absolute inset-0 rounded-full bg-[#F5F5F5]" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                        <span className="relative">{label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {mineMode === 'proyecto' && !phone ? (
                <PersonalOverview
                  user={user}
                  tasks={tasks}
                  workstreams={workstreams}
                  workstreamById={workstreamById}
                  userById={userById}
                  users={users}
                  onOpenTask={openTaskPanel}
                  actorUserId={user?.uid}
                  actorName={actorName}
                  onToggleOnlyMine={() => { setOnlyMine(false); setSelectedWorkstreamId(null); changeView('lista') }}
                  onGoToHoy={() => changeMineMode('tiempo')}
                  onNavigate={onNavigate}
                  onNewProyecto={() => setShowNewProyecto(true)}
                />
              ) : (
                <HoyView
                  user={user}
                  tasks={tasks}
                  userId={user?.uid}
                  userById={userById}
                  users={users}
                  workstreams={workstreams}
                  workstreamById={workstreamById}
                  onOpenTask={openTaskPanel}
                  actorUserId={user?.uid}
                  actorName={actorName}
                  notes={notes}
                  onNavigate={onNavigate}
                />
              )}
            </motion.div>
          ) : view === 'lista' ? (
            <motion.div key="lista" initial={{ opacity: 0, x: dirRef.current * 22 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0 } }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
              {phone ? (
                <PhoneLista workstreams={visibleWorkstreams} tasksByWorkstream={visibleTasksByWorkstream} workstreamById={workstreamById} userById={userById} onOpenTask={openTaskPanel} actorUserId={user?.uid} actorName={actorName} emptyLabel={onlyMine ? 'Personal' : 'General'} sort={sort} groupBy={group} filtersActive={filtersOn} />
              ) : onlyMine ? (
                <PersonalOverview
                  user={user}
                  tasks={tasks}
                  workstreams={workstreams}
                  workstreamById={workstreamById}
                  userById={userById}
                  users={users}
                  onOpenTask={openTaskPanel}
                  actorUserId={user?.uid}
                  actorName={actorName}
                  onToggleOnlyMine={toggleOnlyMine}
                  onGoToHoy={() => changeView('hoy')}
                  onNavigate={onNavigate}
                  onNewProyecto={() => setShowNewProyecto(true)}
                />
              ) : (
                <ListaView
                  onNavigate={onNavigate}
                  workstreams={visibleWorkstreams}
                  tasksByWorkstream={visibleTasksByWorkstream}
                  userById={userById}
                  users={users}
                  onOpenTask={openTaskPanel}
                  actorUserId={user?.uid}
                  actorName={actorName}
                  emptyLabel="General"
                  sort={sort}
                  groupBy={group}
                  filtersActive={filtersOn}
                  selectMode={selectMode}
                  selectedIds={selectedIds}
                  onToggleSelect={toggleSelected}
                />
              )}
            </motion.div>
          ) : view === 'kanban' ? (
            <motion.div key="kanban" initial={{ opacity: 0, x: dirRef.current * 22 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0 } }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
              <KanbanView
                tasks={visibleTasks}
                workstreamById={workstreamById}
                userById={userById}
                onOpenTask={openTaskPanel}
                actorUserId={user?.uid}
                actorName={actorName}
              />
            </motion.div>
          ) : view === 'calendario' ? (
            <motion.div key="calendario" initial={{ opacity: 0, x: dirRef.current * 22 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0 } }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
              {phone ? (
                <PhoneTaskCalendar tasks={visibleTasks} workstreamById={workstreamById} workstreams={workstreams} userById={userById} actorUserId={user?.uid} actorName={actorName} onOpenTask={openTaskPanel} />
              ) : (
                <CalendarView workstreams={workstreams} tasks={visibleTasks} onOpenTask={openTaskPanel} actorUserId={user?.uid} actorName={actorName} />
              )}
            </motion.div>
          ) : (
            <motion.div key="timeline" initial={{ opacity: 0, x: dirRef.current * 22 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0 } }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
              {phone ? (
                <PhoneAgenda tasks={visibleTasks} workstreamById={workstreamById} workstreams={workstreams} userById={userById} actorUserId={user?.uid} actorName={actorName} onOpenTask={openTaskPanel} />
              ) : (
              <TimelineView
                workstreams={visibleWorkstreams}
                tasksByWorkstream={visibleTasksByWorkstream}
                onOpenTask={openTaskPanel}
                actorUserId={user?.uid}
                actorName={actorName}
              />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {openTask && (
          <TaskDetailPanel
            task={openTask}
            workstream={workstreamById[openTask.workstreamId]}
            users={users}
            userById={userById}
            actorUserId={user?.uid}
            actorName={actorName}
            initialSection={panelSection}
            originRect={panelOrigin}
            allTasks={tasks}
            siblings={visibleTasks}
            onSwitch={(id) => {
              setPanelSection(null)
              setOpenTaskId(id)
            }}
            onNavigate={onNavigate}
            onClose={() => setOpenTaskId(null)}
          />
        )}
      </AnimatePresence>

      {selectMode && view === 'lista' && (
        <BulkBar
          tasks={tasks.filter((t) => selectedIds.has(t.id))}
          users={users}
          workstreams={workstreams}
          actorUserId={user?.uid}
          actorName={actorName}
          onClear={endSelection}
        />
      )}

      <AnimatePresence>{showNewProyecto && <NewProyectoModal actorName={actorName} onClose={() => setShowNewProyecto(false)} />}</AnimatePresence>
    </motion.div>
    </TaskIndexContext.Provider>
  )
}
