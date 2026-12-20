import { playSound } from './sounds'
import { registerUndo } from './undo'
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  serverTimestamp,
  Timestamp,
  limitToLast,
  limit,
  increment,
  deleteField,
  runTransaction,
  writeBatch,
  arrayUnion,
  arrayRemove,
  queryEqual,
} from 'firebase/firestore'
import { getAuth } from 'firebase/auth'
import { app, isFirebaseConfigured } from '../firebase'
import { describeTaskChange, advanceByRecurrence, recurrenceMeta, layerWeekSpan, LAYERS } from './workspace'
import { advanceRecurringDate } from './finance'
import { addMonthsISO, amountAt, coverageEnd, todayISO, everyMeta } from './clientStages'
import { haptic } from './haptics'
import { describeKnowledgeChange } from './knowledge'

// Central data model. Every entity references related entities by ID —
// this is the substrate the rest of ADOR OS builds on.
//
//   /users/{userId}                 profile, role, preferences
//   /clients/{clientId}             SPC/SP records — see clientStages.js for
//                                    pipeline stages. Holds its own payment
//                                    (pago1/pago2) and intervention-progress
//                                    fields rather than syncing to separate
//                                    collections — see CLAUDE.md §7/§8 for why.
//     /clients/{clientId}/history/{eventId}    timeline entries
//     /clients/{clientId}/documents/{docId}    uploaded-file metadata
//   /proyectosInternos/{id}          Workspace's internal-work container —
//                                    Intervenciones are NOT stored here or
//                                    anywhere else; they're derived live from
//                                    clients where stage === 'intervencion_activa'
//                                    (see lib/workspace.js header for why)
//   /tasks/{taskId}                 references workstreamId ('client:{id}' or
//                                    'proyecto:{id}', see lib/workspace.js),
//                                    assignedTo (array of userIds)
//   /decisions/{decisionId}         references clientId or proyectoId (optional)
//   /meetings/{meetingId}           references clientId
//   /notifications/{notificationId} references userId
export const COLLECTIONS = {
  users: 'users',
  clients: 'clients',
  tasks: 'tasks',
  decisions: 'decisions',
  meetings: 'meetings',
  notifications: 'notifications',
  expenses: 'expenses',
  incomes: 'incomes',
  settings: 'settings',
  proyectosInternos: 'proyectosInternos',
  objetivos: 'objetivos',
  experimentos: 'experimentos',
  notes: 'notes',
  directoryPeople: 'directoryPeople',
  directoryTeams: 'directoryTeams',
  knowledgeDocs: 'knowledgeDocs',
  knowledgeSections: 'knowledgeSections',
  news: 'news',
  kudos: 'kudos',
  communityPosts: 'communityPosts',
  chatChannels: 'chatChannels',
  chatDms: 'chatDms',
  chatCalls: 'chatCalls',
  chatMentions: 'chatMentions',
  chatSaved: 'chatSaved',
  chatFiles: 'chatFiles',
  chatBlobs: 'chatBlobs',
  chatTyping: 'chatTyping',
  presence: 'presence',
  chatReminders: 'chatReminders',
  chatScheduled: 'chatScheduled',
  errorLogs: 'errorLogs',
}

// A copy of the data is kept on the device (IndexedDB), so ADOR OS opens
// and shows what it already had with no connection, and anything written
// offline (a message, a task) waits there — even if the app is closed —
// and goes out when the connection returns. Falls back to the plain
// in-memory cache where the browser won't allow it (private windows).
function createDb() {
  try {
    return initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })
  } catch {
    return getFirestore(app)
  }
}
export const db = isFirebaseConfigured ? createDb() : null

// Generic live-collection subscription. Returns [] until Firestore is
// configured and the query resolves — no module should assume data exists.
//
// `serverTimestamps: 'estimate'`: a serverTimestamp() this app just wrote
// reads as the local clock's estimate until the server confirms it, instead
// of null. Without it, opening a conversation (which writes
// chatLastRead = serverTimestamp()) briefly made it look never-read, so the
// Inbox count flashed "1" and went away.
// Suscripciones compartidas: varias tarjetas o módulos que piden la MISMA consulta (tareas, clientes,
// personas…) comparten un solo oyente. Cada nuevo suscriptor recibe al instante lo último que se
// sabe (sin el parpadeo de "cargando" al volver a una pantalla), los documentos se procesan una vez
// por cambio en vez de una por cada tarjeta, y el oyente sigue vivo unos segundos tras el último
// que se va, para que cambiar de sección y volver sea inmediato. Cada suscriptor recibe su propia
// copia de la lista (así ordenarla no afecta a los demás).
const SHARED_LINGER_MS = 8000
const sharedSubs = []

export function clearSharedSubscriptions() {
  for (const e of sharedSubs.splice(0)) {
    clearTimeout(e.timer)
    try { e.unsub?.() } catch { /* ya cerrado */ }
  }
}

function subscribeToCollection(collectionName, constraints, onData) {
  if (!db) return () => {}
  const ref = collection(db, collectionName)
  const q = constraints.length ? query(ref, ...constraints) : ref

  let entry = sharedSubs.find((e) => !e.dead && e.name === collectionName && queryEqual(e.q, q))
  if (!entry) {
    entry = { name: collectionName, q, listeners: new Set(), last: null, has: false, dead: false, unsub: null, timer: null }
    const mine = entry
    mine.unsub = onSnapshot(
      q,
      (snapshot) => {
        mine.has = true
        mine.last = snapshot.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }))
        mine.listeners.forEach((fn) => fn(mine.last.slice()))
      },
      (error) => {
        console.error(`Firestore subscription to "${collectionName}" failed:`, error.message)
        // Si la lectura falla, se entrega una lista vacía (los esqueletos terminan en un estado vacío) y la
        // suscripción se marca como caída: la próxima persona que la pida volverá a intentarlo.
        mine.dead = true
        if (!mine.has) { mine.has = true; mine.last = []; mine.listeners.forEach((fn) => fn([])) }
      }
    )
    sharedSubs.push(mine)
  }
  const e = entry
  clearTimeout(e.timer)
  e.listeners.add(onData)
  if (e.has) onData(e.last.slice())
  return () => {
    e.listeners.delete(onData)
    if (e.listeners.size) return
    e.timer = setTimeout(() => {
      if (e.listeners.size) return
      try { e.unsub?.() } catch { /* ya cerrado */ }
      const i = sharedSubs.indexOf(e)
      if (i >= 0) sharedSubs.splice(i, 1)
    }, SHARED_LINGER_MS)
  }
}

export function subscribeClients(onData) {
  return subscribeToCollection(COLLECTIONS.clients, [orderBy('createdAt', 'desc')], onData)
}

// `assignedTo` is an array of userIds (a task can have up to a few
// Asociados on it) — array-contains matches Home's "Tareas Hoy" against it.
export function subscribeTasksForUser(userId, onData) {
  return subscribeToCollection(COLLECTIONS.tasks, [where('assignedTo', 'array-contains', userId)], onData)
}

// Tasks someone else assigned to `userId` that they haven't accepted or
// rejected yet — powers AssignmentConfirmGate.jsx's blocking popup. See
// applyTaskUpdate/createTask for how pendingConfirmations gets populated.
export function subscribeAssignedPending(userId, onData) {
  return subscribeToCollection(COLLECTIONS.tasks, [where('pendingConfirmations', 'array-contains', userId)], onData)
}

// Workspace's shared board — every task across the 3 founders, not just the
// signed-in user's own (that's what subscribeTasksForUser is for, used by
// Home's "Tareas Hoy").
export function subscribeAllTasks(onData) {
  return subscribeToCollection(COLLECTIONS.tasks, [], onData)
}

// `actorUserId` (optional — omitted by any call site that doesn't yet know
// it) is only used to figure out which of `data.assignedTo` are *other*
// people, so they land in `pendingConfirmations` and need to accept before
// the task counts as theirs — see AssignmentConfirmGate.jsx and CLAUDE.md
// §20. Assigning yourself never needs confirmation.
// Push a short notice to specific people (server/push.js kind 'notify').
// Fire-and-forget and lazy-imported (lib/push.js imports this file).
function pushNotify(toUids, note, sender) {
  const to = [...new Set(toUids || [])].filter((u) => u && u !== sender?.uid)
  if (!to.length) return
  import('./push').then((m) => m.sendPush({ kind: 'notify', toUids: to, ...note }, sender)).catch(() => {})
}
// Recordatorio a una persona con cuenta para que complete su foto: push + aviso en la campana (users/{uid}.profileNudge).
export async function nudgeProfile(person, sender) {
  const uid = person?.linkedUserId
  if (!db || !uid) throw new Error('Esta persona aún no tiene cuenta en ADOR OS.')
  await setDoc(doc(db, COLLECTIONS.users, uid), { profileNudge: { at: serverTimestamp(), by: sender.name || '' } }, { merge: true })
  pushNotify([uid], { title: 'Completa tu perfil en ADOR OS', body: `${firstWord(sender.name)} te recuerda añadir tu foto. Te toma un minuto.`, tag: 'profile-nudge', url: '/' }, sender)
}
const firstWord = (name) => (name || 'Alguien').split(' ')[0]
const myUid = () => {
  try {
    return getAuth(app)?.currentUser?.uid || null
  } catch {
    return null
  }
}

// ---- Seguir ----
// "Seguir" una tarea o un cliente: quien la sigue recibe avisos de lo que cambia (aunque no sea
// responsable). Se guarda como `followers: [uid]` en el propio documento.
export function setTaskFollowing(taskId, uid, on) {
  if (!db || !taskId || !uid) return Promise.resolve()
  return updateDoc(doc(db, COLLECTIONS.tasks, taskId), { followers: on ? arrayUnion(uid) : arrayRemove(uid) })
}
export function setClientFollowing(clientId, uid, on) {
  if (!db || !clientId || !uid) return Promise.resolve()
  return updateDoc(doc(db, COLLECTIONS.clients, clientId), { followers: on ? arrayUnion(uid) : arrayRemove(uid) })
}
function notifyClientFollowers(client, title, body, actorName) {
  const me = myUid()
  const to = [...(client.followers || []), client.assignedTo].filter((u) => u && u !== me)
  if (!to.length) return
  pushNotify(to, { title, body: `${client.name}: ${body}`.slice(0, 170), tag: `client:${client.id}`, url: `/?open=clientes&client=${client.id}` }, { uid: me, name: actorName })
}
function notifyTaskFollowers(task, title, body, actorName) {
  const me = myUid()
  const to = [...(task.followers || []), ...(task.assignedTo || []).filter((u) => !(task.pendingConfirmations || []).includes(u))].filter((u) => u && u !== me)
  if (!to.length) return
  pushNotify(to, { title, body: `${task.title || 'Tarea'}: ${body}`.slice(0, 170), tag: `task:${task.id}`, url: `/?open=workspace&task=${task.id}` }, { uid: me, name: actorName })
}

export function createTask(data, actorName, actorUserId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const assignedTo = data.assignedTo || []
  const pendingConfirmations = actorUserId ? assignedTo.filter((uid) => uid !== actorUserId) : []
  return addDoc(collection(db, COLLECTIONS.tasks), {
    status: 'por_hacer',
    ...data,
    pendingConfirmations,
    lastAssignedBy: pendingConfirmations.length > 0 ? actorName : null,
    lastAssignedByUid: pendingConfirmations.length > 0 ? actorUserId : null,
    createdBy: actorName,
    createdAt: serverTimestamp(),
  }).then(async (ref) => {
    await addTaskHistoryEvent(ref.id, `Tarea creada por ${actorName}`)
    pushNotify(pendingConfirmations, { title: `📋 ${firstWord(actorName)} te asignó una tarea`, body: data.title || '', tag: `task:${ref.id}`, url: `/?open=workspace&task=${ref.id}` }, { uid: actorUserId, name: actorName })
    return ref
  })
}

export function updateTask(taskId, data) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  // `updatedAt` marca el último movimiento: permite detectar tareas atascadas sin mirar a nadie.
  return updateDoc(doc(db, COLLECTIONS.tasks, taskId), { ...data, updatedAt: serverTimestamp(), updatedBy: myUid() })
}

// Al completar una tarea recurrente se crea la siguiente: misma info, misma
// gente (ya confirmada), fecha límite corrida hasta quedar en hoy o después.
// `recurrenceSpawned` en la completada evita duplicar si se reabre y vuelve a
// completar.
async function spawnRecurringTask(task, actorName) {
  if (!db || !task.recurrence || task.recurrenceSpawned) return
  await updateTask(task.id, { recurrenceSpawned: true })
  try {
    const base = task.dueDate?.toDate?.() || new Date()
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    let next = advanceByRecurrence(base, task.recurrence)
    while (next < today) next = advanceByRecurrence(next, task.recurrence)
    const shiftMs = next.getTime() - base.getTime()
    const start = task.startDate?.toDate?.()
    const ref = await addDoc(collection(db, COLLECTIONS.tasks), {
      title: task.title,
      description: task.description || '',
      workstreamId: task.workstreamId || null,
      priority: task.priority || 'media',
      objetivoId: task.objetivoId || null,
      recurrence: task.recurrence,
      assignedTo: task.assignedTo || [],
      pendingConfirmations: [],
      status: 'por_hacer',
      dueDate: next,
      startDate: start ? new Date(start.getTime() + shiftMs) : null,
      createdBy: actorName,
      createdAt: serverTimestamp(),
    })
    await addTaskHistoryEvent(ref.id, `Tarea recurrente (${recurrenceMeta(task.recurrence).label.toLowerCase()}) creada al completar la anterior`)
  } catch (error) {
    await updateTask(task.id, { recurrenceSpawned: false }).catch(() => {})
    throw error
  }
}

export function toggleTaskComplete(task, actorName) {
  const me = myUid()
  const people = (task.assignedTo || []).filter((u) => !(task.pendingConfirmations || []).includes(u))
  if (people.length >= 2 && me && people.includes(me)) {
    // Tarea compartida: cada persona marca su propia parte.
    const mineDone = !task.doneBy?.[me] && task.status !== 'completado'
    const doneBy = { ...(task.doneBy || {}) }
    if (task.status === 'completado') people.forEach((u) => { doneBy[u] = u !== me })
    else doneBy[me] = mineDone
    const all = people.every((u) => doneBy[u])
    if (mineDone) { haptic('success'); playSound('done') }
    return updateTask(task.id, {
      doneBy,
      status: all ? 'completado' : task.status === 'completado' ? 'en_progreso' : task.status,
      completedAt: all ? serverTimestamp() : null,
    })
      .then(() => {
        if (mineDone && !all) {
          // Doble confirmación: a quien aún no marcó se le dice directamente que falta su parte.
          const waiting = people.filter((u) => u !== me && !doneBy[u])
          const left = waiting.length
          pushNotify(waiting, { title: `⏳ ${firstWord(actorName)} ya marcó su parte — faltas tú`, body: `${task.title || 'Tarea'}: ${left > 1 ? `faltan ${left} personas` : 'con tu confirmación se cierra'}`.slice(0, 170), tag: `task:${task.id}`, url: `/?open=workspace&task=${task.id}` }, { uid: me, name: actorName })
          if (db && waiting.length) {
            const batch = writeBatch(db)
            for (const uid of waiting) batch.set(doc(collection(db, 'taskAlerts')), { toUid: uid, taskId: task.id, taskTitle: task.title || '', fromName: actorName, kind: 'part', text: 'ya marcó su parte', read: false, createdAt: serverTimestamp() })
            batch.commit().catch(() => {})
          }
          const rest = (task.followers || []).filter((u) => u && u !== me && !waiting.includes(u))
          if (rest.length) pushNotify(rest, { title: `✓ ${firstWord(actorName)} terminó su parte de una tarea`, body: task.title || 'Tarea', tag: `task:${task.id}`, url: `/?open=workspace&task=${task.id}` }, { uid: me, name: actorName })
        } else {
          notifyTaskFollowers(task, `${mineDone ? '✓' : '↺'} ${firstWord(actorName)} ${mineDone ? 'cerró la tarea' : 'reabrió su parte de'} ${mineDone ? '(todos confirmaron)' : 'una tarea'}`, mineDone ? 'completada' : 'reabierta', actorName)
        }
        return addTaskHistoryEvent(task.id, `${actorName} ${mineDone ? 'terminó su parte' : 'reabrió su parte'}${all ? ' — todas las partes listas, tarea completada' : ''}`)
      })
      .then(() => { if (all) notifyUnblocked(task, actorName); return all ? spawnRecurringTask(task, actorName) : undefined })
  }
  const completing = task.status !== 'completado'
  if (completing) { haptic('success'); playSound('done') }
  return updateTask(task.id, {
    status: completing ? 'completado' : 'por_hacer',
    completedAt: completing ? serverTimestamp() : null,
  })
    .then(() => {
      notifyTaskFollowers(task, `${completing ? '✓' : '↺'} ${firstWord(actorName)} ${completing ? 'completó' : 'reabrió'} una tarea`, completing ? 'completada' : 'reabierta', actorName)
      return addTaskHistoryEvent(task.id, `${completing ? 'Marcada como completada' : 'Reabierta'} por ${actorName}`)
    })
    .then(() => { if (completing) notifyUnblocked(task, actorName); return completing ? spawnRecurringTask(task, actorName) : undefined })
}

// ---- Comentarios en tareas ----
// tasks/{id}/comments, con `commentCount` en la tarea (mismo lote). Avisa
// por push a quien tiene la tarea asignada y a quien se menciona con @.
// "Leonardo está viendo esta tarea": taskViewing/{taskId} holds
// { [uid]: { name, at } }. A panel open on the task pings every 20 s and
// removes its entry on close; readers ignore entries older than 45 s (a
// closed laptop can't clean up after itself).
export function subscribeTaskViewers(taskId, onData) {
  if (!db || !taskId) return () => {}
  return onSnapshot(doc(db, 'taskViewing', taskId), (snap) => onData(snap.exists() ? snap.data() : {}), () => onData({}))
}

export function pingTaskViewing(taskId, uid, name) {
  if (!db || !taskId || !uid) return Promise.resolve()
  return setDoc(doc(db, 'taskViewing', taskId), { [uid]: { name, at: Date.now() } }, { merge: true })
}

export function clearTaskViewing(taskId, uid) {
  if (!db || !taskId || !uid) return Promise.resolve()
  return updateDoc(doc(db, 'taskViewing', taskId), { [uid]: deleteField() }).catch(() => {})
}

export function subscribeTaskComments(taskId, onData) {
  if (!taskId) return () => {}
  return subscribeToCollection(`${COLLECTIONS.tasks}/${taskId}/comments`, [orderBy('createdAt', 'asc')], onData)
}

export function addTaskComment(task, text, mentions, author, attachments = []) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const batch = writeBatch(db)
  batch.set(doc(collection(db, COLLECTIONS.tasks, task.id, 'comments')), {
    text,
    mentions: mentions || [],
    attachments: attachments || [],
    authorUid: author.uid,
    authorName: author.name,
    createdAt: serverTimestamp(),
  })
  batch.update(doc(db, COLLECTIONS.tasks, task.id), { commentCount: increment(1) })
  // Un aviso por persona para la campana (`taskAlerts`, se limpia al abrir la tarea).
  const mentioned = (mentions || []).map((m) => m.uid)
  const others = [...new Set([...(task.assignedTo || []), ...(task.followers || [])])].filter((u) => !mentioned.includes(u))
  for (const [uid, kind] of [...mentioned.map((u) => [u, 'mention']), ...others.map((u) => [u, 'comment'])]) {
    if (uid === author.uid) continue
    batch.set(doc(collection(db, 'taskAlerts')), { toUid: uid, taskId: task.id, taskTitle: task.title || '', fromName: author.name, kind, text: (text || '📎 archivo adjunto').slice(0, 140), read: false, createdAt: serverTimestamp() })
  }
  return batch.commit().then((r) => {
    const url = `/?open=workspace&task=${task.id}`
    pushNotify(mentioned, { title: `@ ${firstWord(author.name)} te mencionó en una tarea`, body: `${task.title}: ${text || '📎 archivo adjunto'}`.slice(0, 160), tag: `task:${task.id}`, url }, author)
    pushNotify(others, { title: `💬 ${firstWord(author.name)} comentó en una tarea`, body: `${task.title}: ${text || '📎 archivo adjunto'}`.slice(0, 160), tag: `task:${task.id}`, url }, author)
    return r
  })
}

export function subscribeTaskAlerts(uid, onData) {
  if (!uid) return () => {}
  return subscribeToCollection('taskAlerts', [where('toUid', '==', uid), where('read', '==', false)], onData)
}

export function markTaskAlertRead(id) {
  if (!db) return Promise.resolve()
  return updateDoc(doc(db, 'taskAlerts', id), { read: true })
}

// Abrir una tarea limpia sus avisos pendientes de la campana.
export async function clearTaskAlerts(uid, taskId) {
  if (!db || !uid) return
  const snap = await getDocs(query(collection(db, 'taskAlerts'), where('toUid', '==', uid), where('taskId', '==', taskId), where('read', '==', false)))
  if (snap.empty) return
  const batch = writeBatch(db)
  snap.docs.forEach((d) => batch.update(d.ref, { read: true }))
  await batch.commit()
}

// Recordatorio amable: un empujoncito para quien tiene algo pendiente, sin decir quién lo envía
// (ni en la campana ni en la notificación). Una vez al día por persona y tarea, para que nunca se
// sienta como presión. Va a la campana (taskAlerts, kind 'nudge') y al teléfono (categoría Recordatorios).
const NUDGE_COOLDOWN = 20 * 3600e3
const NUDGE_LINES = [
  { title: 'Un detalle pendiente', body: (w) => `«${w}» te espera cuando tengas un momento.` },
  { title: 'Para tener en el radar', body: (w) => `«${w}» sigue en tu lista. ¡Tú puedes con esto!` },
  { title: 'Un recordatorio amable', body: (w) => `No te olvides de «${w}» — cuando puedas, adelante.` },
  { title: 'Casi listo', body: (w) => `«${w}» está esperando tu toque final.` },
  { title: 'Cuando tengas un hueco', body: (w) => `«${w}» podría ser un buen siguiente paso.` },
]
export async function nudgeTask(task, toUids, sub, sender) {
  if (!db) throw new Error('Firestore no configurado')
  const now = Date.now()
  const ok = [...new Set(toUids)].filter((u) => u && u !== sender?.uid && now - (task.nudges?.[`${sub?.id || 'task'}_${u}`] || 0) > NUDGE_COOLDOWN)
  if (!ok.length) throw new Error('Ya le recordaste hace poco — mejor darle un respiro.')
  const what = String(sub?.title || task.title || 'una tarea').slice(0, 70)
  const line = NUDGE_LINES[Math.floor(Math.random() * NUDGE_LINES.length)]
  const body = line.body(what)
  const batch = writeBatch(db)
  const stamps = {}
  for (const uid of ok) {
    batch.set(doc(collection(db, 'taskAlerts')), { toUid: uid, taskId: task.id, taskTitle: task.title || '', fromName: '', kind: 'nudge', text: body, read: false, createdAt: serverTimestamp() })
    stamps[`nudges.${sub?.id || 'task'}_${uid}`] = now
  }
  batch.update(doc(db, COLLECTIONS.tasks, task.id), stamps)
  await batch.commit()
  pushNotify(ok, { title: `🌿 ${line.title}`, body, tag: `remind:nudge:${task.id}`, url: `/?open=workspace&task=${task.id}` }, sender)
  return ok.length
}

// Para «Deshacer»: vuelve a crear un comentario borrado y devuelve el contador.
export function restoreComment(parentCollection, parentId, comment) {
  if (!db || !comment?.id) return Promise.resolve()
  const { id, ...data } = comment
  const batch = writeBatch(db)
  batch.set(doc(db, parentCollection, parentId, 'comments', id), data)
  batch.update(doc(db, parentCollection, parentId), { commentCount: increment(1) })
  return batch.commit()
}

export function deleteTaskComment(taskId, commentId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const batch = writeBatch(db)
  batch.delete(doc(db, COLLECTIONS.tasks, taskId, 'comments', commentId))
  batch.update(doc(db, COLLECTIONS.tasks, taskId), { commentCount: increment(-1) })
  return batch.commit()
}

// Vuelve a crear una tarea borrada (para "Deshacer"): mismo id, mismos datos. El historial y los
// comentarios de la tarea no se recuperan.
export function restoreTask(task) {
  if (!db) return Promise.resolve()
  const { id, ...data } = task
  return setDoc(doc(db, COLLECTIONS.tasks, id), data)
}

export function deleteTask(taskId) {
  if (!db) return Promise.resolve()
  return deleteDoc(doc(db, COLLECTIONS.tasks, taskId))
}

// Read-only activity trail per task — same pattern as Clientes' history
// (see addHistoryEvent above), just without a manual "log an interaction"
// form: every entry here is auto-generated by createTask/toggleTaskComplete/
// applyTaskUpdate, never hand-typed.
export function subscribeTaskHistory(taskId, onData) {
  if (!db) return () => {}
  const ref = collection(db, COLLECTIONS.tasks, taskId, 'history')
  return onSnapshot(
    query(ref, orderBy('createdAt', 'desc')),
    (snapshot) => onData(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => console.error('Firestore subscription to task history failed:', error.message)
  )
}

export function addTaskHistoryEvent(taskId, description) {
  if (!db) return Promise.resolve()
  return addDoc(collection(db, COLLECTIONS.tasks, taskId, 'history'), {
    description,
    createdAt: serverTimestamp(),
  })
}

// Every inline cell edit (Lista's TaskRow, the Task Detail Panel, Kanban's
// drag-and-drop) routes through this instead of calling updateTask directly,
// so every change — no matter which surface it came from — leaves the same
// activity trail.
// `completedAt` rides alongside any status change routed through here
// (Lista's status pill, Task Detail Panel, Kanban drag-and-drop) so
// "tasks completed this week" (see lib/weeklySummary.js) has a real
// timestamp to filter on instead of guessing from `createdAt`.
//
// Takes the full `task` (not just its id) because assigning a *new* person
// needs to diff against the task's current `assignedTo` to know who's
// actually new — only newly-added people (never the actor themselves) go
// into `pendingConfirmations`, existing assignees already confirmed stay
// confirmed. See createTask's pendingConfirmations comment / CLAUDE.md §20.
// ---- Aviso de cambio de fecha ----
// Cuando alguien cambia el vencimiento, el inicio o el fin de una tarea, todas
// las personas de esa tarea (menos quien lo cambió) reciben un aviso en la
// campana (`taskAlerts`, kind 'date') y un push con el antes → después.
const DATE_FIELDS = { dueDate: 'la fecha límite', startDate: 'el inicio', endDate: 'el fin' }
const dayKey = (v) => {
  if (!v) return ''
  const d = v.toDate ? v.toDate() : v instanceof Date ? v : null
  if (d) return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return String(v).slice(0, 10)
}
const dayLabel = (v) => {
  const k = dayKey(v)
  if (!k) return 'sin fecha'
  return new Date(`${k}T12:00:00`).toLocaleDateString('es', { day: 'numeric', month: 'short' }).replace('.', '')
}
function taskDateChanges(task, data) {
  return Object.keys(DATE_FIELDS)
    .filter((f) => f in data && dayKey(data[f]) !== dayKey(task[f]))
    .map((f) => ({ field: f, label: DATE_FIELDS[f], from: dayLabel(task[f]), to: dayLabel(data[f]) }))
}
function notifyDateChanges(task, data, changes, actorUserId, actorName) {
  if (!changes.length || !db) return
  const people = [...new Set([...(task.assignedTo || []), ...('assignedTo' in data ? data.assignedTo : [])])].filter((u) => u && u !== actorUserId)
  if (!people.length) return
  const summary = changes.map((c) => `${c.label}: ${c.from} → ${c.to}`).join(' · ')
  const batch = writeBatch(db)
  for (const uid of people) {
    batch.set(doc(collection(db, 'taskAlerts')), { toUid: uid, taskId: task.id, taskTitle: task.title || '', fromName: actorName, kind: 'date', text: summary, read: false, createdAt: serverTimestamp() })
  }
  batch.commit().catch(() => {})
  pushNotify(people, { title: `📅 ${firstWord(actorName)} cambió ${changes.length > 1 ? 'las fechas' : changes[0].label} de una tarea`, body: `${task.title}: ${summary}`.slice(0, 170), tag: `task:${task.id}`, url: `/?open=workspace&task=${task.id}` }, { uid: actorUserId, name: actorName })
}

// Al completar una tarea, quien tenía otra esperándola (`blockedBy`) se entera de que ya puede seguir.
function notifyUnblocked(task, actorName) {
  if (!db || !task?.id) return
  const me = myUid()
  getDocs(query(collection(db, COLLECTIONS.tasks), where('blockedBy', 'array-contains', task.id)))
    .then((snap) => {
      snap.docs.forEach((d) => {
        const t = { id: d.id, ...d.data() }
        if (t.status === 'completado') return
        const to = (t.assignedTo || []).filter((u) => u && u !== me && !(t.pendingConfirmations || []).includes(u))
        if (!to.length) return
        pushNotify(to, { title: `🔓 ${firstWord(actorName)} terminó “${(task.title || 'una tarea').slice(0, 50)}”`, body: `Ya puedes seguir con “${t.title || 'tu tarea'}”`.slice(0, 160), tag: `task:${t.id}`, url: `/?open=workspace&task=${t.id}` }, { uid: me, name: actorName })
        const batch = writeBatch(db)
        for (const uid of to) batch.set(doc(collection(db, 'taskAlerts')), { toUid: uid, taskId: t.id, taskTitle: t.title || '', fromName: actorName, kind: 'unblocked', text: `terminó “${task.title || 'una tarea'}”, de la que dependía`, read: false, createdAt: serverTimestamp() })
        batch.commit().catch(() => {})
      })
    })
    .catch(() => {})
}

// Subtareas: avisa a los demás responsables cuando alguien marca una como hecha, y a quien recibe una
// subtarea nueva. Aviso en la campana (`taskAlerts`, kind 'subtask'), push, y línea en el historial.
// Nunca se avisa a quien hizo el cambio. Si la subtarea tiene responsable, ese es el destinatario junto
// con los demás de la tarea; si no, los demás de la tarea.
export function notifySubtaskChanges(task, nextSubs, actorUserId, actorName) {
  if (!db || !task?.id) return
  const prev = new Map((task.subtasks || []).map((x) => [x.id, x]))
  const team = (task.assignedTo || []).filter((u) => !(task.pendingConfirmations || []).includes(u))
  const events = []
  for (const sub of nextSubs || []) {
    const old = prev.get(sub.id)
    if (sub.done && !old?.done) events.push({ kind: 'done', sub, people: [...team, sub.assignee] })
    else if (sub.assignee && sub.assignee !== old?.assignee && !sub.done) events.push({ kind: 'assigned', sub, people: [sub.assignee] })
  }
  for (const ev of events) {
    const people = [...new Set(ev.people)].filter((u) => u && u !== actorUserId)
    const text = ev.kind === 'done' ? `completó la subtarea “${ev.sub.title}”` : `te asignó la subtarea “${ev.sub.title}”`
    addTaskHistoryEvent(task.id, `Subtarea ${ev.kind === 'done' ? 'completada' : 'asignada'}: ${ev.sub.title} — ${actorName}`).catch(() => {})
    if (!people.length) continue
    const batch = writeBatch(db)
    for (const uid of people) batch.set(doc(collection(db, 'taskAlerts')), { toUid: uid, taskId: task.id, taskTitle: task.title || '', fromName: actorName, kind: 'subtask', text, read: false, createdAt: serverTimestamp() })
    batch.commit().catch(() => {})
    pushNotify(people, { title: ev.kind === 'done' ? `✅ ${firstWord(actorName)} ${text}` : `📋 ${firstWord(actorName)} ${text}`, body: task.title || '', tag: `task:${task.id}`, url: `/?open=workspace&task=${task.id}` }, { uid: actorUserId, name: actorName })
  }
}

// Deshacer para cambios de campos simples de una tarea (estado, prioridad, fechas, asignación, proyecto…).
// Las ediciones de texto (título, descripción, subtareas) no se registran: son demasiado frecuentes.
const UNDO_LABELS = { status: 'Estado cambiado', priority: 'Prioridad cambiada', dueDate: 'Fecha límite cambiada', startDate: 'Fechas cambiadas', endDate: 'Fechas cambiadas', assignedTo: 'Asignación cambiada', workstreamId: 'Tarea movida', estimateHours: 'Estimación cambiada', remindAt: 'Recordatorio cambiado', recurrence: 'Repetición cambiada', objetivoId: 'Objetivo cambiado' }
let undoBatch = null
export function beginUndoBatch() { undoBatch = [] }
export function endUndoBatch(label) {
  const list = undoBatch
  undoBatch = null
  if (list?.length) registerUndo(label, () => Promise.all(list.map((f) => f())))
}

export function applyTaskUpdate(task, data, actorUserId, actorName, opts = {}) {
  const keys = Object.keys(data)
  const undoable = !opts.silent && keys.length > 0 && keys.every((k) => k in UNDO_LABELS)
  if (undoable) {
    const prev = {}
    keys.forEach((k) => { prev[k] = task[k] === undefined ? null : task[k] })
    const revert = () => applyTaskUpdate({ ...task, ...data }, prev, actorUserId, actorName, { silent: true })
    const label = keys.length === 1 || new Set(keys.map((k) => UNDO_LABELS[k])).size === 1 ? UNDO_LABELS[keys[0]] : 'Tarea actualizada'
    const arm = () => (undoBatch ? undoBatch.push(revert) : registerUndo(label, revert))
    return applyTaskUpdateCore(task, data, actorUserId, actorName).then((r) => { arm(); return r })
  }
  return applyTaskUpdateCore(task, data, actorUserId, actorName)
}

function applyTaskUpdateCore(task, data, actorUserId, actorName) {
  const patch = { ...data }
  if (data.status === 'completado' && task.status !== 'completado') { haptic('success'); playSound('done') }
  if ('status' in data) patch.completedAt = data.status === 'completado' ? serverTimestamp() : null
  if ('assignedTo' in data) {
    const prevAssigned = task.assignedTo || []
    const prevPending = task.pendingConfirmations || []
    const newlyAdded = data.assignedTo.filter((uid) => !prevAssigned.includes(uid) && uid !== actorUserId)
    patch.pendingConfirmations = Array.from(new Set([...prevPending.filter((uid) => data.assignedTo.includes(uid)), ...newlyAdded]))
    if (newlyAdded.length > 0) {
      patch.lastAssignedBy = actorName
      patch.lastAssignedByUid = actorUserId || null
    }
  }
  const newlyAssigned = 'assignedTo' in data ? data.assignedTo.filter((uid) => !(task.assignedTo || []).includes(uid) && uid !== actorUserId) : []
  const dateChanges = taskDateChanges(task, data)
  // Cada vez que la fecha límite se corre hacia adelante se cuenta: una tarea pospuesta varias veces suele estar mal planteada.
  if ('dueDate' in data && data.dueDate && task.dueDate) {
    const toMs = (v) => (v?.toDate ? v.toDate().getTime() : new Date(v).getTime())
    if (toMs(data.dueDate) > toMs(task.dueDate) + 3600000) patch.postponeCount = (task.postponeCount || 0) + 1
  }
  return updateTask(task.id, patch).then(() => {
    notifyDateChanges(task, data, dateChanges, actorUserId, actorName)
    if ('subtasks' in data) notifySubtaskChanges(task, data.subtasks, actorUserId, actorName)
    if (data.status === 'completado' && task.status !== 'completado') notifyUnblocked(task, actorName)
    if ('status' in data && data.status !== task.status) notifyTaskFollowers(task, `${firstWord(actorName)} cambió una tarea`, describeTaskChange({ status: data.status }), actorName)
    pushNotify(newlyAssigned, { title: `📋 ${firstWord(actorName)} te asignó una tarea`, body: task.title || '', tag: `task:${task.id}`, url: `/?open=workspace&task=${task.id}` }, { uid: actorUserId, name: actorName })
    const done = addTaskHistoryEvent(task.id, `${describeTaskChange(data)} — ${actorName}`)
    return data.status === 'completado' && task.status !== 'completado' ? done.then(() => spawnRecurringTask(task, actorName)) : done
  })
}

// The Accept/Reject response to AssignmentConfirmGate.jsx's blocking popup.
// Accepting only clears `userId` out of pendingConfirmations — they stay in
// `assignedTo`. Rejecting removes them from both, so the task goes back to
// reading as "not theirs" everywhere (Hoy, Personal, the team board's
// avatar stack) without deleting the task itself.
export function respondToAssignment(task, userId, accept, actorName) {
  const pendingConfirmations = (task.pendingConfirmations || []).filter((uid) => uid !== userId)
  const patch = accept
    ? { pendingConfirmations }
    : { pendingConfirmations, assignedTo: (task.assignedTo || []).filter((uid) => uid !== userId) }
  return updateTask(task.id, patch).then(() =>
    addTaskHistoryEvent(task.id, accept ? `${actorName} confirmó la asignación` : `${actorName} rechazó la asignación`)
  )
}

// ---- Workspace: Proyectos Internos ----
// Intervenciones deliberately have no equivalent create/update/delete here —
// they're derived from Clientes, never authored directly in Workspace.

export function subscribeProyectosInternos(onData) {
  return subscribeToCollection(COLLECTIONS.proyectosInternos, [orderBy('createdAt', 'desc')], onData)
}

export function createProyectoInterno(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.proyectosInternos), {
    ...data,
    createdBy: actorName,
    createdAt: serverTimestamp(),
  })
}

export function renameProyectoInterno(id, name) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.proyectosInternos, id), { name: String(name).trim() })
}

// Eliminar un Proyecto Interno: sus tareas no se pierden, pasan al proyecto
// «General». El propio «General» no se puede eliminar.
export async function deleteProyectoInterno(id, name, actorName) {
  if (!db) throw new Error('Firestore no configurado')
  if ((name || '').trim().toLowerCase() === 'general') throw new Error('«General» no se puede eliminar.')
  const generalId = await findOrCreateGeneralProyecto(actorName)
  if (generalId === id) throw new Error('«General» no se puede eliminar.')
  const snap = await getDocs(query(collection(db, COLLECTIONS.tasks), where('workstreamId', '==', `proyecto:${id}`)))
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = writeBatch(db)
    snap.docs.slice(i, i + 400).forEach((d) => batch.update(d.ref, { workstreamId: `proyecto:${generalId}` }))
    await batch.commit()
  }
  await deleteDoc(doc(db, COLLECTIONS.proyectosInternos, id))
  return snap.size
}

export function createDecision(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.decisions), {
    ...data,
    registeredBy: actorName,
    decidedAt: serverTimestamp(),
  })
}

export function subscribeDecisions(onData) {
  return subscribeToCollection(COLLECTIONS.decisions, [], onData)
}

export function subscribeMeetings(onData) {
  return subscribeToCollection(COLLECTIONS.meetings, [], onData)
}

export function subscribeNotificationsForUser(userId, onData) {
  return subscribeToCollection(
    COLLECTIONS.notifications,
    [where('userId', '==', userId)],
    onData
  )
}

// Profile fields that live outside Firebase Auth (which only holds
// displayName/photoURL) — e.g. birthday, last-used Clientes view. Stored at
// users/{uid}, merged so partial updates never clobber other fields.
export async function getUserProfile(userId) {
  if (!db || !userId) return null
  const snap = await getDoc(doc(db, COLLECTIONS.users, userId))
  return snap.exists() ? snap.data() : null
}

// Which Google accounts may be connected (Calendario + one-click calls).
// `settings/google.allowedDomains` — e.g. ["ador.pe"] — is edited by hand
// in the Firestore console, same as allowedEmails; with no domains set, the
// only acceptable Google account is the same email you log into ADOR OS with.
export async function getGoogleAccountPolicy() {
  if (!db) return { allowedDomains: [] }
  const snap = await getDoc(doc(db, COLLECTIONS.settings, 'google'))
  return { allowedDomains: (snap.exists() && snap.data().allowedDomains) || [] }
}

// The company's shared Drive folder ("ADOR"), chosen once by an admin in
// Configuración: uploads from ADOR OS land in it, backups in a "Respaldos"
// subfolder. `settings/google.driveFolder = {fileId, name, url}`.
export async function getDriveFolder() {
  if (!db) return null
  const snap = await getDoc(doc(db, COLLECTIONS.settings, 'google'))
  return (snap.exists() && snap.data().driveFolder) || null
}

export function subscribeDriveFolder(onData) {
  if (!db) return () => {}
  return onSnapshot(
    doc(db, COLLECTIONS.settings, 'google'),
    (snap) => onData((snap.exists() && snap.data().driveFolder) || null),
    (error) => console.error('Firestore subscription to settings/google failed:', error.message)
  )
}

export function setDriveFolder(folder) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return setDoc(doc(db, COLLECTIONS.settings, 'google'), { driveFolder: folder }, { merge: true })
}

// ---- Ambiente de temporada (lib/seasons.js) ----
// settings/seasons = { off: bool } — company-wide; only admins can change it.
// Ritmo del equipo (horario núcleo para reuniones y pausa de almuerzo): settings/team.
export function subscribeTeamRhythm(onData) {
  if (!db) return () => {}
  return onSnapshot(doc(db, COLLECTIONS.settings, 'team'), (snap) => onData(snap.exists() ? snap.data() : {}), () => onData({}))
}
export function saveTeamRhythm(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return setDoc(doc(db, COLLECTIONS.settings, 'team'), { ...data, updatedBy: actorName, updatedAt: serverTimestamp() }, { merge: true })
}

export function subscribeSeasonSettings(onData) {
  if (!db) return () => {}
  return onSnapshot(
    doc(db, COLLECTIONS.settings, 'seasons'),
    (snap) => onData(snap.exists() ? snap.data() : {}),
    (error) => console.error('Firestore subscription to settings/seasons failed:', error.message)
  )
}

export function setSeasonsOff(off) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return setDoc(doc(db, COLLECTIONS.settings, 'seasons'), { off }, { merge: true })
}

// ---- Administración: acceso y roles (lib/access.js) ----
export function subscribeAccessSettings(onData) {
  if (!db) return () => {}
  return onSnapshot(
    doc(db, COLLECTIONS.settings, 'access'),
    (snap) => onData(snap.exists() ? snap.data() : {}),
    (error) => console.error('Firestore subscription to settings/access failed:', error.message)
  )
}

export function setMemberModules(memberModules) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return setDoc(doc(db, COLLECTIONS.settings, 'access'), { memberModules }, { merge: true })
}

export function subscribeAllowedEmails(onData) {
  return subscribeToCollection('allowedEmails', [], onData)
}

// allowedEmails/{email} is what actually lets someone in (Firestore rules).
// `role` is remembered there too, so someone whose Auth account already
// existed still gets the right role on their first login (App.jsx).
export function allowEmail(email, data) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return setDoc(doc(db, 'allowedEmails', email.toLowerCase()), { active: true, ...data, updatedAt: serverTimestamp() }, { merge: true })
}

export function revokeEmail(email) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, 'allowedEmails', email.toLowerCase()))
}

export async function getAllowedEmail(email) {
  if (!db || !email) return null
  const snap = await getDoc(doc(db, 'allowedEmails', email.toLowerCase()))
  return snap.exists() ? snap.data() : null
}

export function setUserRole(uid, isAdminRole) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return setDoc(doc(db, COLLECTIONS.users, uid), { isAdmin: isAdminRole }, { merge: true })
}

export function setCommunityOrganizer(uid, allowed) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return setDoc(doc(db, COLLECTIONS.users, uid), { communityOrganizer: allowed }, { merge: true })
}

export function saveUserProfile(userId, data) {
  if (!db || !userId) return Promise.resolve()
  return setDoc(doc(db, COLLECTIONS.users, userId), data, { merge: true })
}

// Enciende o apaga un tipo de aviso push (ver lib/notifyPrefs.js).
export function setNotifyPref(userId, category, on) {
  if (!db || !userId) return Promise.resolve()
  return setDoc(doc(db, COLLECTIONS.users, userId), { notifyPrefs: { [category]: on } }, { merge: true })
}

// Reemplaza un campo completo del perfil (updateDoc). saveUserProfile mezcla los
// mapas y no permitiría quitar una clave (p. ej. restaurar un aviso archivado).
export function replaceUserField(userId, field, value) {
  if (!db || !userId) return Promise.resolve()
  return updateDoc(doc(db, COLLECTIONS.users, userId), { [field]: value })
}

// Gates the "Conoce ADOR OS" first-login walkthrough — stored on the same
// profile doc (not localStorage) so it's per-account, not per-device: once
// seen on one machine, a new session on another doesn't show it again.
// Re-running it from Configuración just re-opens the overlay locally and
// writes this again on close, which is harmless (idempotent).
export function markOnboardingSeen(userId) {
  return saveUserProfile(userId, { onboardingSeenAt: serverTimestamp() })
}

// There's no Firebase Admin SDK wired in (no backend), so we can't list
// every Auth user from the client. Instead each founder's own session
// self-registers a lightweight directory entry on login (see App.jsx) —
// enough to populate "Asociado responsable" pickers for a 3-person team.
// Only people who still have access: a profile whose email is no longer in
// allowedEmails (removed, or an email that was corrected) stays in `users`
// forever, and would keep showing up in every picker, Workspace and the chat.
export function subscribeUsersRaw(onData) {
  return subscribeToCollection(COLLECTIONS.users, [], onData)
}

// Administración → "Perfiles sin acceso": borra el perfil de una cuenta que
// ya no está en allowedEmails (no toca la cuenta de Firebase Auth).
export function deleteUserProfile(userId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.users, userId))
}

// Quita a personas sin acceso de las tareas donde siguen asignadas.
// `updates`: [{id, assignedTo, pendingConfirmations}] ya calculados.
export async function unassignFromTasks(updates) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  for (let i = 0; i < updates.length; i += 400) {
    const batch = writeBatch(db)
    for (const u of updates.slice(i, i + 400)) {
      batch.update(doc(db, COLLECTIONS.tasks, u.id), { assignedTo: u.assignedTo, pendingConfirmations: u.pendingConfirmations })
    }
    await batch.commit()
  }
}

export function subscribeUsers(onData) {
  let users = null
  let allowed = null
  const emit = () => {
    if (!users || !allowed) return
    const ok = new Set(allowed.map((a) => a.id.toLowerCase()))
    // Sin correo no hay forma de saber si tiene acceso: se trata como resto.
    onData(users.filter((u) => u.email && ok.has(u.email.toLowerCase())))
  }
  const offUsers = subscribeToCollection(COLLECTIONS.users, [], (d) => { users = d; emit() })
  const offAllowed = subscribeToCollection('allowedEmails', [], (d) => { allowed = d; emit() })
  return () => { offUsers(); offAllowed() }
}

export function subscribeUserProfile(userId, onData) {
  if (!db || !userId) return () => {}
  return onSnapshot(
    doc(db, COLLECTIONS.users, userId),
    // 'estimate': see subscribeToCollection — keeps chatLastRead from
    // reading as null for a moment right after a conversation is opened.
    (snap) => onData(snap.exists() ? snap.data({ serverTimestamps: 'estimate' }) : null),
    (error) => console.error('Firestore subscription to user profile failed:', error.message)
  )
}

// ---- Clientes (SPC/SP) ----

// Human-readable sequential ID (e.g. "ADR-0007"), separate from the
// Firestore doc id (a long random string, never shown in the UI). Uses a
// transaction on a single shared counter doc — settings/counters — same
// "one shared doc" pattern as settings/finanzas (CLAUDE.md §9), rather than
// deriving a code from the doc id, so codes stay short and strictly
// sequential even under concurrent creates. The prefix is "ADR" (the firm),
// not "SPC", since the code is assigned once at creation and must stay
// valid after a client converts from SPC to SP.
async function getNextClientCode() {
  const counterRef = doc(db, COLLECTIONS.settings, 'counters')
  const next = await runTransaction(db, async (tx) => {
    const snap = await tx.get(counterRef)
    const current = snap.exists() ? snap.data().clientSeq || 0 : 0
    const value = current + 1
    tx.set(counterRef, { clientSeq: value }, { merge: true })
    return value
  })
  return `ADR-${String(next).padStart(4, '0')}`
}

export async function createClient(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const code = await getNextClientCode()
  return addDoc(collection(db, COLLECTIONS.clients), {
    ...data,
    code,
    stageEnteredAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  }).then(async (ref) => {
    await addHistoryEvent(ref.id, {
      type: 'created',
      description: `SPC creado por ${actorName}`,
    })
    if (data.stage === 'intervencion_activa') applyInterventionTemplate(ref.id, actorName).catch(() => {})
    return ref.id
  })
}

export function updateClient(clientId, data) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.clients, clientId), data)
}

export async function deleteClient(clientId) {
  if (!db) return
  for (const sub of ['history', 'documents']) {
    const snap = await getDocs(collection(db, COLLECTIONS.clients, clientId, sub))
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)))
  }
  await deleteDoc(doc(db, COLLECTIONS.clients, clientId))
}

// Moves a client to a new stage, stamps stageEnteredAt for the "days in
// stage" indicator, and logs the transition (including the SPC→SP moment
// when a client first reaches Intervención Activa).
// ---- Plantilla de Intervención ----
// settings/interventionTemplate: { layers: { '1': [{id,title,priority}], … '7': […] } }
// (an object keyed by layer number — Firestore can't nest arrays). Edited by
// admins in Administración → Plantilla; applied automatically the moment a
// client reaches Intervención Activa (moveClientStage / createClient), and by
// hand from a Workspace Intervención that never got it.
export function subscribeInterventionTemplate(onData) {
  if (!db) return () => {}
  return onSnapshot(doc(db, 'settings', 'interventionTemplate'), (snap) => onData(snap.exists() ? snap.data() : null), () => onData(null))
}

export function saveInterventionTemplate(layers, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return setDoc(doc(db, 'settings', 'interventionTemplate'), { layers, updatedBy: actorName, updatedAt: serverTimestamp() })
}

// Creates one task per template entry inside the client's Intervención, spread
// over its weeks (layer n → its weeks, timeline start→end, due = end).
// Idempotent: `templateAppliedAt` on the client is claimed first, so a double
// click or two devices can't create the set twice. Tasks go to the client's
// responsible associate with no accept/reject step (they already own the SP).
export async function applyInterventionTemplate(clientId, actorName) {
  if (!db) return { applied: 0 }
  const [clientSnap, tplSnap] = await Promise.all([getDoc(doc(db, COLLECTIONS.clients, clientId)), getDoc(doc(db, 'settings', 'interventionTemplate'))])
  if (!clientSnap.exists() || clientSnap.data().templateAppliedAt) return { applied: 0, reason: 'already' }
  const client = clientSnap.data()
  const layers = tplSnap.exists() ? tplSnap.data().layers || {} : {}
  const entries = LAYERS.flatMap((_, i) => (layers[String(i + 1)] || []).filter((t) => t.title?.trim()).map((t) => ({ ...t, layer: i + 1 })))
  if (!entries.length) return { applied: 0, reason: 'empty' }

  await updateDoc(doc(db, COLLECTIONS.clients, clientId), { templateAppliedAt: serverTimestamp() })
  const total = client.interventionTotalWeeks || 8
  const base = new Date()
  base.setHours(0, 0, 0, 0)
  const day = (n) => new Date(base.getTime() + n * 86400000)
  const batch = writeBatch(db)
  for (const t of entries) {
    const span = layerWeekSpan(t.layer, total)
    const start = span ? day((span.startWeek - 1) * 7) : null
    const end = span ? day(span.endWeek * 7 - 1) : null
    batch.set(doc(collection(db, COLLECTIONS.tasks)), {
      title: t.title.trim(),
      description: `Capa ${t.layer} · ${LAYERS[t.layer - 1]}`,
      workstreamId: `client:${clientId}`,
      priority: t.priority || 'media',
      status: 'por_hacer',
      assignedTo: client.assignedTo ? [client.assignedTo] : [],
      pendingConfirmations: [],
      startDate: start,
      endDate: end,
      dueDate: end,
      templateLayer: t.layer,
      createdBy: `${actorName} (plantilla)`,
      createdAt: serverTimestamp(),
    })
  }
  await batch.commit()
  return { applied: entries.length }
}

export async function moveClientStage(client, newStageId, actorName, opts = {}) {
  const wasSP = client.stage === 'intervencion_activa'
  const becomesSP = newStageId === 'intervencion_activa'
  await updateClient(client.id, { stage: newStageId, stageEnteredAt: serverTimestamp() })
  if (!wasSP && becomesSP) {
    await addHistoryEvent(client.id, {
      type: 'converted',
      description: `${client.name} pasó de SPC a SP — Intervención Activa iniciada por ${actorName}`,
    })
    // La Intervención nace con las tareas de la metodología (si hay plantilla).
    applyInterventionTemplate(client.id, actorName)
      .then((r) => r.applied && addHistoryEvent(client.id, { type: 'template', description: `Plantilla de metodología aplicada: ${r.applied} tareas creadas` }))
      .catch(() => {})
  } else {
    await addHistoryEvent(client.id, {
      type: 'stage_change',
      description: `Etapa cambiada por ${actorName}`,
      meta: { from: client.stage, to: newStageId },
    })
  }
  notifyClientFollowers(client, `${firstWord(actorName)} movió un cliente`, becomesSP && !wasSP ? 'pasó a SP — Intervención Activa' : 'cambió de etapa', actorName)
  // Deshacer, salvo al convertirse en SP (crea la Intervención y sus tareas, no se revierte con un clic).
  if (!opts.silent && !becomesSP) registerUndo('Cliente movido de etapa', () => moveClientStage({ ...client, stage: newStageId }, client.stage, actorName, { silent: true }))
}

// Lost is a flag on top of whatever stage the client froze at, not a STAGES
// entry — see lib/clientStages.js for why. The client keeps its `stage` so
// restoring it (a real correction, e.g. "se marcó por error") drops it back
// exactly where the pipeline left off, no data lost.
export async function markClientLost(client, reason, actorName) {
  await updateClient(client.id, { lost: true, lostReason: reason, lostAt: serverTimestamp() })
  await addHistoryEvent(client.id, {
    type: 'lost',
    description: `Marcado como perdido por ${actorName} — ${reason}`,
  })
  registerUndo(`${client.name} marcado como perdido`, () => restoreClient(client, actorName))
}

export async function restoreClient(client, actorName) {
  await updateClient(client.id, { lost: false, lostReason: null, lostAt: null })
  await addHistoryEvent(client.id, {
    type: 'restored',
    description: `Restaurado al pipeline por ${actorName}`,
  })
}

// Completado: the work is done, the relationship isn't over. The client keeps
// its stage (like `lost`), history and payments; it leaves the active
// pipeline/Workspace views and shows in "Completados".
export async function markClientCompleted(client, note, actorName) {
  await updateClient(client.id, { completed: true, completedAt: serverTimestamp(), completedNote: note || null })
  await addHistoryEvent(client.id, {
    type: 'completed',
    description: `Servicio completado — marcado por ${actorName}${note ? ` · ${note}` : ''}`,
  })
  registerUndo(`${client.name} marcado como completado`, () => updateClient(client.id, { completed: false, completedAt: null, completedNote: null }))
}

// Nuevo servicio: closes the finished cycle into `serviceHistory` (its
// payments are archived there, still counted by Finanzas via allPayments())
// and puts the client back in the pipeline at `stage` with fresh payments.
export async function startNewService(client, { serviceType, amount, stage, billing }, actorName) {
  const cycle = {
    id: Math.random().toString(36).slice(2, 10),
    type: client.serviceType || 'intervencion',
    amount: client.montoAcordado || 0,
    completedAt: client.completedAt?.toMillis?.() || Date.now(),
    note: client.completedNote || '',
    pagos: { pago1: client.pago1 || null, pago2: client.pago2 || null },
    cobros: client.cobros || [],
    billing: client.billing || null,
  }
  await updateClient(client.id, {
    serviceHistory: [...(client.serviceHistory || []), cycle],
    completed: false,
    completedAt: null,
    completedNote: null,
    lost: false,
    serviceType,
    montoAcordado: billing ? billing.amount || null : amount || null,
    stage,
    stageEnteredAt: serverTimestamp(),
    pago1: { status: 'Pendiente' },
    pago2: { status: 'Pendiente' },
    cobros: [],
    billing: billing ? { ...billing, nextDue: billing.startDate, active: true } : null,
    templateAppliedAt: null,
  })
  await addHistoryEvent(client.id, {
    type: 'new_service',
    description: `Nuevo servicio abierto por ${actorName} — ${serviceType}`,
    meta: { from: client.stage, to: stage },
  })
  // The Intervención template belongs to fixed projects only.
  if (stage === 'intervencion_activa' && !billing) applyInterventionTemplate(client.id, actorName).catch(() => {})
  if (billing) materializeClientCobros(client.id).catch(() => {})
}

// Sets (or changes) the service type and billing of an active client: a
// contract, a subscription or a one-off payment. Fixed projects pass
// `billing: null` and keep the 60/40 payments.
export async function configureClientService(client, { serviceType, billing }, actorName) {
  await updateClient(client.id, {
    serviceType,
    montoAcordado: billing ? billing.amount || null : client.montoAcordado || null,
    billing: billing ? { ...billing, nextDue: billing.nextDue || billing.startDate, active: true } : null,
  })
  await addHistoryEvent(client.id, {
    type: 'service_config',
    description: `Servicio y cobro definidos por ${actorName} — ${serviceType}${billing ? ` · ${billing.modality}` : ''}`,
  })
  if (billing) materializeClientCobros(client.id).catch(() => {})
}

// Generates the cobros (charges) whose date has arrived for a contract,
// subscription or one-off payment. A transaction per client re-reads the
// cursor (`billing.nextDue`), so two devices can't create the same one.
// A contract stops at the end of its coverage (base term + exercised options).
export async function materializeClientCobros(clientId) {
  if (!db) return 0
  const ref = doc(db, COLLECTIONS.clients, clientId)
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) return 0
    const c = snap.data()
    const b = c.billing
    if (!b || !b.active || !b.nextDue || c.completed || c.lost) return 0
    const today = todayISO()
    const end = b.modality === 'contrato' ? coverageEnd(b) : null
    const step = everyMeta(b.every).months
    const anchor = Number((b.startDate || b.nextDue).slice(8, 10))
    const existing = c.cobros || []
    const add = []
    let next = b.nextDue
    while (next && next <= today && (!end || next < end) && add.length < 24) {
      const n = existing.length + add.length + 1
      add.push({
        id: Math.random().toString(36).slice(2, 10),
        date: next,
        amount: amountAt(b, next),
        status: 'Pendiente',
        label: b.modality === 'unico' ? 'Pago único' : b.modality === 'suscripcion' ? `Suscripción ${n}` : `Cobro ${everyMeta(b.every).label.toLowerCase()} ${n}`,
      })
      next = b.modality === 'unico' ? null : addMonthsISO(next, step, anchor)
    }
    if (!add.length) return 0
    tx.update(ref, { cobros: [...existing, ...add], 'billing.nextDue': next, 'billing.active': next !== null })
    return add.length
  })
}

export async function markCobroReceived(client, cobroId, date, actorName) {
  const prevCobros = client.cobros || []
  registerUndo('Cobro marcado como recibido', () => updateClient(client.id, { cobros: prevCobros }))
  const cobros = (client.cobros || []).map((c) => (c.id === cobroId ? { ...c, status: 'Recibido', receivedAt: date || todayISO() } : c))
  await updateClient(client.id, { cobros })
  const c = cobros.find((x) => x.id === cobroId)
  await addHistoryEvent(client.id, {
    type: 'payment',
    description: `${c?.label || 'Cobro'} recibido — registrado por ${actorName}`,
  })
  notifyClientFollowers(client, `💰 ${firstWord(actorName)} registró un cobro`, `${c?.label || 'Cobro'} recibido`, actorName)
}

// Renewal options of a contract: the client decides each one. Exercising it
// extends the coverage (and so the cobros that will be generated).
async function setContractOption(client, optionId, status, actorName) {
  const options = (client.billing?.options || []).map((o) => (o.id === optionId ? { ...o, status } : o))
  await updateClient(client.id, { 'billing.options': options })
  const o = options.find((x) => x.id === optionId)
  await addHistoryEvent(client.id, {
    type: 'contract',
    description: `${o?.label || 'Opción'} ${status === 'ejercida' ? 'ejercida' : 'no renovada'} — registrado por ${actorName}`,
  })
  if (status === 'ejercida') {
    // Coverage grew: the cursor may have been waiting at the old end.
    setTimeout(() => materializeClientCobros(client.id).catch(() => {}), 600)
  }
}
export const exerciseContractOption = (client, optionId, actorName) => setContractOption(client, optionId, 'ejercida', actorName)
export const declineContractOption = (client, optionId, actorName) => setContractOption(client, optionId, 'no_renovada', actorName)

// settings/clientServices: { types: [{ id, label }] } — edited by admins.
export function subscribeClientServices(onData) {
  if (!db) {
    onData(null)
    return () => {}
  }
  return onSnapshot(doc(db, 'settings', 'clientServices'), (snap) => onData(snap.exists() ? snap.data().types || null : null), () => onData(null))
}

export function saveClientServices(types, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return setDoc(doc(db, 'settings', 'clientServices'), { types, updatedBy: actorName, updatedAt: serverTimestamp() })
}

export function subscribeClientHistory(clientId, onData) {
  if (!db) return () => {}
  const ref = collection(db, COLLECTIONS.clients, clientId, 'history')
  return onSnapshot(
    query(ref, orderBy('createdAt', 'desc')),
    (snapshot) => onData(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => console.error('Firestore subscription to client history failed:', error.message)
  )
}

export function addHistoryEvent(clientId, event) {
  if (!db) return Promise.resolve()
  return addDoc(collection(db, COLLECTIONS.clients, clientId, 'history'), {
    ...event,
    createdAt: serverTimestamp(),
  })
}

export function subscribeClientDocuments(clientId, onData) {
  if (!db) return () => {}
  const ref = collection(db, COLLECTIONS.clients, clientId, 'documents')
  return onSnapshot(
    query(ref, orderBy('uploadedAt', 'desc')),
    (snapshot) => onData(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => console.error('Firestore subscription to client documents failed:', error.message)
  )
}

export function addDocumentMeta(clientId, meta, actorName) {
  if (!db) return Promise.resolve()
  return addDoc(collection(db, COLLECTIONS.clients, clientId, 'documents'), {
    ...meta,
    uploadedAt: serverTimestamp(),
  }).then(() =>
    addHistoryEvent(clientId, {
      type: 'document',
      description: `${meta.name} subido por ${actorName}`,
    })
  )
}

// Payment dates are plain 'YYYY-MM-DD' strings (not Firestore Timestamps) so
// they stay simple to bind to a <input type="date"> and to edit manually —
// these are calendar dates the team enters, not exact server-clock events.
export async function registerPayment(client, key, amount, actorName) {
  const prevPay = client[key] ?? null
  registerUndo('Pago marcado como recibido', () => updateClient(client.id, { [key]: prevPay }))
  const other = key === 'pago1' ? 'pago2' : 'pago1'
  await updateClient(client.id, {
    [key]: {
      ...client[key],
      amount,
      status: 'Recibido',
      date: client[key]?.date || new Date().toISOString().slice(0, 10),
    },
  })
  await addHistoryEvent(client.id, {
    type: 'payment',
    description: `${key === 'pago1' ? 'Pago 1 (60%)' : 'Pago 2 (40%)'} recibido — registrado por ${actorName}`,
  })
  notifyClientFollowers(client, `💰 ${firstWord(actorName)} registró un pago`, `${key === 'pago1' ? 'Pago 1 (60%)' : 'Pago 2 (40%)'} recibido`, actorName)
  const otherReceived = client[other]?.status === 'Recibido'
  if (otherReceived) {
    await addHistoryEvent(client.id, {
      type: 'payment_complete',
      description: 'Intervención Pagada — ambos pagos recibidos',
    })
  }
}

// ---- Finanzas ----
// Automatic income (SP payments marked Recibido) is derived from `clients`
// directly — see useFinanceData.js — so `incomes` here only holds manual
// entries (income not tied to a client payment record).

export function subscribeExpenses(onData) {
  return subscribeToCollection(COLLECTIONS.expenses, [orderBy('date', 'desc')], onData)
}

// ---- Recurrentes (plantillas) ----
export function subscribeFinanceRecurring(onData) {
  return subscribeToCollection('financeRecurring', [], onData)
}

export function createFinanceRecurring(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, 'financeRecurring'), { ...data, active: true, registeredBy: actorName, createdAt: serverTimestamp() })
}

export function updateFinanceRecurring(id, patch) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, 'financeRecurring', id), patch)
}

export function deleteFinanceRecurring(id) {
  if (!db) return Promise.resolve()
  return deleteDoc(doc(db, 'financeRecurring', id))
}

// Creates the entries that have come due (nextDate <= today), one transaction
// per occurrence: it re-reads the template and only writes if `nextDate` is
// still what this app saw, so two devices opening Finanzas at once can't both
// create the same month. Catches up at most 12 occurrences per template per
// run (a long-unused app doesn't flood the ledger in one go).
export async function materializeFinanceRecurring() {
  if (!db) return 0
  const snap = await getDocs(query(collection(db, 'financeRecurring'), where('active', '==', true)))
  const today = new Date().toISOString().slice(0, 10)
  let created = 0
  for (const docSnap of snap.docs) {
    for (let i = 0; i < 12; i++) {
      const ref = docSnap.ref
      const made = await runTransaction(db, async (tx) => {
        const cur = await tx.get(ref)
        const t = cur.data()
        if (!t || !t.active || !t.nextDate || t.nextDate > today) return false
        const entry = {
          description: t.description,
          amount: t.amount,
          date: t.nextDate,
          notes: 'Recurrente',
          recurringId: docSnap.id,
          registeredBy: `${t.registeredBy || 'Sistema'} (recurrente)`,
          createdAt: serverTimestamp(),
          ...(t.kind === 'gasto' ? { category: t.category, receipt: null } : { clientId: null, clientName: null }),
        }
        tx.set(doc(collection(db, t.kind === 'gasto' ? COLLECTIONS.expenses : COLLECTIONS.incomes)), entry)
        tx.update(ref, { nextDate: advanceRecurringDate(t.nextDate, t.frequency, t.anchorDay) })
        return true
      })
      if (!made) break
      created++
    }
  }
  return created
}

export function addExpense(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.expenses), {
    ...data,
    registeredBy: actorName,
    createdAt: serverTimestamp(),
  })
}

export function subscribeManualIncomes(onData) {
  return subscribeToCollection(COLLECTIONS.incomes, [orderBy('date', 'desc')], onData)
}

export function addManualIncome(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.incomes), {
    ...data,
    registeredBy: actorName,
    createdAt: serverTimestamp(),
  })
}

// Renewal notices for contracts (push, with ADOR OS closed on the receiving
// side). No server: whoever has ADOR OS open and sees Clientes checks every
// contract; one notice goes out per threshold (90, 60, 30 and 7 days before
// the coverage ends, and once when it has already ended). A transaction on the
// client doc claims each threshold so two devices never send it twice, and
// exercising an option moves the end date, which starts the cycle again.
export const RENEWAL_NOTICE_STEPS = [90, 60, 30, 7, 0]

export async function claimRenewalNotice(clientId, end, days) {
  if (!db) return null
  const step = RENEWAL_NOTICE_STEPS.slice().reverse().find((t) => days <= t)
  if (step === undefined) return null
  const ref = doc(db, COLLECTIONS.clients, clientId)
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) return null
    const c = snap.data()
    const sent = c.renewalNoticeFor === end ? c.renewalNotices || [] : []
    if (sent.includes(step)) return null
    tx.update(ref, { renewalNoticeFor: end, renewalNotices: [...sent, step] })
    return step
  })
}

export function sendRenewalPush(client, status, recipients, sender) {
  const name = client.name || 'Cliente'
  const d = status.days
  const when = d <= 0 ? 'ya terminó su cobertura' : d === 1 ? 'vence mañana' : `vence en ${d} días`
  const option = status.nextOption ? `Opción pendiente: ${status.nextOption.label || 'renovación'}.` : 'Sin opciones de renovación pendientes.'
  pushNotify(recipients, { title: `⏳ El contrato de ${name} ${when}`, body: `Cubierto hasta ${status.end}. ${option}`.slice(0, 170), tag: `renewal:${client.id}`, url: `/?open=clientes&client=${client.id}` }, sender)
}

// Edit / delete a manual movement (an expense or a manual income). Income that
// comes from a client's payment is edited in Clientes → Pagos, not here.
export function updateExpense(id, data) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.expenses, id), data)
}
export function deleteExpense(id) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.expenses, id))
}
export function updateManualIncome(id, data) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.incomes, id), data)
}
export function deleteManualIncome(id) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.incomes, id))
}

// Single shared doc rather than a collection — one quarterly target at a
// time, editable inline from the Finanzas dashboard.
export function subscribeFinanceSettings(onData) {
  if (!db) return () => {}
  return onSnapshot(
    doc(db, COLLECTIONS.settings, 'finanzas'),
    (snap) => onData(snap.exists() ? snap.data() : {}),
    (error) => console.error('Firestore subscription to finance settings failed:', error.message)
  )
}

export function setQuarterlyTarget(amount) {
  if (!db) return Promise.resolve()
  return setDoc(doc(db, COLLECTIONS.settings, 'finanzas'), { quarterlyTarget: amount }, { merge: true })
}

export function setAnnualTarget(amount) {
  if (!db) return Promise.resolve()
  return setDoc(doc(db, COLLECTIONS.settings, 'finanzas'), { annualTarget: amount }, { merge: true })
}

// Manually entered starting point for the runway projection (RunwayCard) —
// there's no bank-balance integration, so this is the one figure a founder
// has to type in themselves, same "one shared doc, edited inline" pattern
// as quarterlyTarget.
export function setCashBalance(amount) {
  if (!db) return Promise.resolve()
  return setDoc(doc(db, COLLECTIONS.settings, 'finanzas'), { cashBalance: amount }, { merge: true })
}

// ---- Objetivos ----
// One flat collection, no per-quarter subcollections — the module filters
// client-side by `quarter` (a quarterKey string, see lib/finance.js), same
// "just filter the small live subscription" approach used everywhere else
// in this app rather than adding server-side query constraints for a
// 3-founder-scale dataset.

export function subscribeObjetivos(onData) {
  return subscribeToCollection(COLLECTIONS.objetivos, [], onData)
}

export function createObjetivo(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.objetivos), {
    ...data,
    completed: false,
    createdBy: actorName,
    createdAt: serverTimestamp(),
  })
}

export function updateObjetivo(id, data) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.objetivos, id), data)
}

export function deleteObjetivo(id) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.objetivos, id))
}

// Only one objetivo can be the North Star at a time — a batch flips the
// previous holder off (if any) and the new one on atomically, so the UI
// never briefly shows two (or zero) starred objetivos mid-write.
export function setNorthStar(objetivoId, previousNorthStarId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const batch = writeBatch(db)
  if (previousNorthStarId && previousNorthStarId !== objetivoId) {
    batch.update(doc(db, COLLECTIONS.objetivos, previousNorthStarId), { isNorthStar: false })
  }
  batch.update(doc(db, COLLECTIONS.objetivos, objetivoId), { isNorthStar: true })
  return batch.commit()
}

// The Friday 3-minute sync — deliberately just the *latest* state on the
// objetivo doc, no history subcollection yet (same "one target at a time"
// precedent as Finanzas' quarterlyTarget — add real history if it's ever
// needed). `progressValue` only applies to type:'kpi' objetivos with
// metric:'custom' (the only manually-tracked number in this module).
export function submitCheckin(objetivoId, { confidence, blocker, progressValue }, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const patch = {
    confidence,
    blocker: blocker || null,
    lastCheckinAt: serverTimestamp(),
    lastCheckinBy: actorName,
  }
  if (progressValue !== undefined) patch.currentValue = progressValue
  return updateDoc(doc(db, COLLECTIONS.objetivos, objetivoId), patch)
}

// ---- Experimentos (validation log) ----
// A separate flat collection, not a subcollection of objetivos — an
// experiment's `objetivoId` link is optional (some bets aren't tied to a
// specific KR yet), so nesting it under one objetivo doc wouldn't fit every
// case. Same "small live subscription, filter client-side" approach as
// objetivos itself.

export function subscribeExperimentos(onData) {
  return subscribeToCollection(COLLECTIONS.experimentos, [], onData)
}

export function createExperimento(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.experimentos), {
    ...data,
    status: 'pendiente',
    result: null,
    createdBy: actorName,
    createdAt: serverTimestamp(),
  })
}

export function updateExperimento(id, data) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.experimentos, id), data)
}

export function deleteExperimento(id) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.experimentos, id))
}

// ---- Conocimiento: quick-capture notes ----
// The "cuaderno digital" — a fast, always-reachable capture point (global
// "+" button, see GlobalCapture.jsx) so a fleeting thought never has to wait
// for the right module to be open. Every note is saved immediately with a
// locally-guessed `category` (lib/notes.js's suggestCategory — keyword
// rules, no LLM call, see the 2026-09-16 conversation on why); the note
// itself is the source of truth until someone actually confirms turning it
// into a real task/etc., which is a deliberate v1 scope cut — see
// ConocimientoModule.jsx for which conversions are actually wired up.
export function subscribeNotes(onData) {
  return subscribeToCollection(COLLECTIONS.notes, [orderBy('createdAt', 'desc')], onData)
}

export function createNote(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.notes), {
    ...data,
    status: 'pendiente',
    createdBy: actorName,
    createdAt: serverTimestamp(),
  })
}

export function updateNote(noteId, data) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.notes, noteId), data)
}

// Vuelve a crear un documento borrado con sus mismos datos (para «Deshacer»).
export function restoreDocById(collectionName, item) {
  if (!db || !item?.id) return Promise.resolve()
  const { id, ...data } = item
  return setDoc(doc(db, collectionName, id), data)
}

export function deleteNote(noteId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.notes, noteId))
}

// Same find-or-create "General" Proyecto Interno pattern Workspace's
// InlineAddTask uses (ListaView.jsx) for its synthetic fallback workstream —
// done here as an explicit lookup since Conocimiento doesn't already have
// the live proyectosInternos list in hand the way Workspace does.
export async function findOrCreateGeneralProyecto(actorName) {
  if (!db) throw new Error('Firestore no configurado')
  const snap = await getDocs(query(collection(db, COLLECTIONS.proyectosInternos), where('name', '==', 'General')))
  if (!snap.empty) return snap.docs[0].id
  const ref = await createProyectoInterno({ name: 'General' }, actorName)
  return ref.id
}

// ---- Directorio: people & teams ----
// Deliberately decoupled from /users/{uid} — that collection is one row per
// real Firebase Auth account (self-registered on login, see App.jsx), while
// a Directorio entry is an informational profile for anyone at ADOR,
// including people who may never get their own ADOR OS login. Photos reuse
// the same resizeImageToDataUrl → photoDataUrl base64 pattern ProfileModal
// already established (lib/image.js) — no Firebase Storage dependency.
export function subscribeDirectoryPeople(onData) {
  return subscribeToCollection(COLLECTIONS.directoryPeople, [orderBy('createdAt', 'asc')], onData)
}

export function createDirectoryPerson(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.directoryPeople), {
    ...data,
    createdBy: actorName,
    createdAt: serverTimestamp(),
  })
}

export function updateDirectoryPerson(personId, data) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.directoryPeople, personId), data)
}

export function deleteDirectoryPerson(personId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.directoryPeople, personId))
}

export function subscribeDirectoryTeams(onData) {
  return subscribeToCollection(COLLECTIONS.directoryTeams, [orderBy('createdAt', 'asc')], onData)
}

export function createDirectoryTeam(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.directoryTeams), {
    ...data,
    createdBy: actorName,
    createdAt: serverTimestamp(),
  })
}

export function updateDirectoryTeam(teamId, data) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.directoryTeams, teamId), data)
}

export function deleteDirectoryTeam(teamId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.directoryTeams, teamId))
}

// ---- Conocimiento: wiki documents ----
// Flat per-category documents (no nesting) — see lib/knowledge.js for the
// fixed category list and the hand-rolled Markdown renderer. Admin-gated
// writes, same isAdmin() check as Directorio (lib/permissions.js).
export function subscribeKnowledgeDocs(onData) {
  return subscribeToCollection(COLLECTIONS.knowledgeDocs, [orderBy('updatedAt', 'desc')], onData)
}

export function createKnowledgeDoc(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.knowledgeDocs), {
    ...data,
    createdBy: actorName,
    createdAt: serverTimestamp(),
    updatedBy: actorName,
    updatedAt: serverTimestamp(),
  }).then((ref) => addKnowledgeHistoryEvent(ref.id, `Documento creado por ${actorName}`).then(() => ref))
}

// `previous` (the doc before this edit) is only used to describe what
// changed for the Historial entry — DocEditor always saves
// title/subcategory/content together (no per-field inline editing like
// Lista's cells), so there's no patch-shape to read the change from the
// way describeTaskChange does; see describeKnowledgeChange.
export function updateKnowledgeDoc(docId, data, actorName, previous) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.knowledgeDocs, docId), {
    ...data,
    updatedBy: actorName,
    updatedAt: serverTimestamp(),
  }).then(() => addKnowledgeHistoryEvent(docId, `${describeKnowledgeChange(previous, data)} — ${actorName}`))
}

// Fijar un documento arriba de Conocimiento (solo el marcador, sin tocar quién lo
// editó por última vez ni el historial).
export function setKnowledgePinned(docId, pinned) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.knowledgeDocs, docId), { pinned: Boolean(pinned) })
}

export function deleteKnowledgeDoc(docId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.knowledgeDocs, docId))
}

// Read-only activity trail per document — same pattern as Clientes'/Tasks'
// history (see addHistoryEvent/addTaskHistoryEvent above): every entry is
// auto-generated by createKnowledgeDoc/updateKnowledgeDoc, never hand-typed.
export function subscribeKnowledgeDocHistory(docId, onData) {
  if (!db) return () => {}
  const ref = collection(db, COLLECTIONS.knowledgeDocs, docId, 'history')
  return onSnapshot(
    query(ref, orderBy('createdAt', 'desc')),
    (snapshot) => onData(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => console.error('Firestore subscription to knowledge doc history failed:', error.message)
  )
}

export function addKnowledgeHistoryEvent(docId, description) {
  if (!db) return Promise.resolve()
  return addDoc(collection(db, COLLECTIONS.knowledgeDocs, docId, 'history'), {
    description,
    createdAt: serverTimestamp(),
  })
}

// Admin-created subcategories ("secciones") layered on top of the fixed
// 4-category tree — see lib/knowledge.jsx's mergeSections(). categoryId
// references one of the 4 fixed top-level ids ('estrategia', 'marketing',
// 'operaciones', 'compania'), never a Firestore doc id of its own.
export function subscribeKnowledgeSections(onData) {
  return subscribeToCollection(COLLECTIONS.knowledgeSections, [orderBy('createdAt', 'asc')], onData)
}

export function createKnowledgeSection(data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.knowledgeSections), {
    ...data,
    createdBy: actorName,
    createdAt: serverTimestamp(),
  })
}

// ---- News: formal, team-authored announcements ----
// Deliberately not a scraped/external feed (CLAUDE.md's scoping note on
// this module is explicit: newsroom-style posts the team writes, not a
// news-API integration) and deliberately not Comunidad's informal-post
// concept — a headline + a Markdown body, reusing lib/knowledge.jsx's
// renderer rather than building a second one. `pinned` posts sort first
// (a manual editorial call, not derived) so a founder can keep an
// important announcement at the top past newer ones. Admin-gated writes,
// same isAdmin() check as Directorio/Conocimiento.
// "Gracias": un reconocimiento de una persona a otra, visible para el equipo.
export function subscribeKudos(onData) {
  return subscribeToCollection(COLLECTIONS.kudos, [orderBy('createdAt', 'desc'), limit(30)], onData)
}
export function createKudos({ fromUid, fromName, toUid, toName, text }) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.kudos), { fromUid, fromName, toUid, toName, text: String(text || '').slice(0, 140), createdAt: serverTimestamp() }).then((ref) => {
    pushNotify([toUid], { title: `🙌 ${firstWord(fromName)} te dio las gracias`, body: String(text || '').slice(0, 140), tag: `kudos:${ref.id}`, url: '/' }, { uid: fromUid, name: fromName })
    return ref
  })
}

export function subscribeNews(onData) {
  return subscribeToCollection(COLLECTIONS.news, [orderBy('createdAt', 'desc')], onData)
}

// News posts: `status` 'draft' | 'scheduled' | 'published' (missing =
// published, for posts from before drafts existed); `publishAt` for
// scheduled ones (useNewsPublisher publishes them); `readBy` / `acks`
// [uids] for "Leído por" and "Confirmar lectura" (`requireAck`).
export function createNewsPost(data, actorName, actorUid) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.news), {
    readBy: actorUid ? [actorUid] : [],
    acks: [],
    ...data,
    createdByUid: actorUid || null,
    createdBy: actorName,
    createdAt: serverTimestamp(),
    updatedBy: actorName,
    updatedAt: serverTimestamp(),
  })
}

export function updateNewsPost(postId, data, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.news, postId), {
    ...data,
    updatedBy: actorName,
    updatedAt: serverTimestamp(),
  })
}

export function markNewsRead(postId, uid) {
  if (!db || !uid) return Promise.resolve()
  return updateDoc(doc(db, COLLECTIONS.news, postId), { readBy: arrayUnion(uid) })
}

export function ackNewsPost(postId, uid) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.news, postId), { acks: arrayUnion(uid), readBy: arrayUnion(uid) })
}

// A scheduled post whose time has come: whichever admin's app sees it first
// publishes it (transaction, so it only happens — and notifies — once).
export async function claimScheduledNews(postId) {
  if (!db) return null
  return runTransaction(db, async (tx) => {
    const ref = doc(db, COLLECTIONS.news, postId)
    const snap = await tx.get(ref)
    if (!snap.exists() || snap.data().status !== 'scheduled') return null
    const data = snap.data()
    tx.update(ref, { status: 'published', createdAt: data.publishAt || serverTimestamp(), publishedAt: serverTimestamp() })
    return { id: postId, ...data }
  })
}

export function deleteNewsPost(postId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.news, postId))
}

// ---- Comunidad: informal team-pulse posts ----
// Lives in the same module/nav slot as News now (one "Anuncios"/"Comunidad"
// tab switcher — direct user request to merge them, since the only real
// difference was tone, not audience), but is a deliberately different
// collection and write model: anyone with app access can post and react
// here (no isAdmin gate) — that's the whole point of "informal," unlike
// News/Conocimiento's admin-only writes. `reactions` is a map of emoji to
// an array of uids (not just a count) so toggling is idempotent per user
// and the UI can show "you reacted" state.
export function subscribeCommunityPosts(onData) {
  return subscribeToCollection(COLLECTIONS.communityPosts, [orderBy('createdAt', 'desc')], onData)
}

// `payload` is {text, title?, type?, images?} — a bare string still works
// (posts from before types/titles/photos existed). `type` is one of
// COMMUNITY_TYPES in components/news/CommunityFeed.jsx; `images` are small
// data URLs (≤3, compressed on the device — no Storage needed).
// @mentions in Comunidad (posts and comments): a bell alert per person
// (`communityAlerts`, cleared when they open Comunidad) plus a push.
function notifyCommunityMentions({ postId, postTitle, text, mentions, author }) {
  const targets = (mentions || []).filter((m) => m.uid && m.uid !== author.uid)
  if (!targets.length || !db) return
  const batch = writeBatch(db)
  for (const m of targets) {
    batch.set(doc(collection(db, 'communityAlerts')), { toUid: m.uid, postId, postTitle: postTitle || '', fromName: author.name, text: (text || '').slice(0, 140), read: false, createdAt: serverTimestamp() })
  }
  batch.commit().catch(() => {})
  pushNotify(targets.map((m) => m.uid), { title: `@ ${firstWord(author.name)} te mencionó en Comunidad`, body: (text || postTitle || '').slice(0, 140), tag: `community:${postId}`, url: '/?open=news&tab=community' }, author)
}

// Un plan nuevo en Comunidad es para toda la empresa: aviso en la campana y push a todos los
// que tienen acceso (menos quien lo creó). Va por mensajes de chat si es de un canal; esto es solo Comunidad.
function notifyNewCommunityPlan({ postId, title, author }) {
  if (!db) return
  let off = () => {}
  let done = false
  off = subscribeUsers((users) => {
    if (done) return
    done = true
    queueMicrotask(() => off())
    const targets = users.map((u) => u.id).filter((id) => id && id !== author.uid)
    if (!targets.length) return
    const batch = writeBatch(db)
    for (const uid of targets) {
      batch.set(doc(collection(db, 'communityAlerts')), { toUid: uid, kind: 'plan', postId, postTitle: title || 'Plan', fromName: author.name, text: '', read: false, createdAt: serverTimestamp() })
    }
    batch.commit().catch(() => {})
    pushNotify(targets, { title: `📅 ${firstWord(author.name)} propuso un plan`, body: title || 'Entra a Comunidad para votar.', tag: `community:${postId}`, url: '/?open=news&tab=community' }, author)
  })
}

export function subscribeCommunityAlerts(uid, onData) {
  if (!uid) return () => {}
  return subscribeToCollection('communityAlerts', [where('toUid', '==', uid), where('read', '==', false)], onData)
}

export function markCommunityAlertRead(id) {
  if (!db) return Promise.resolve()
  return updateDoc(doc(db, 'communityAlerts', id), { read: true })
}

export async function clearCommunityAlerts(uid) {
  if (!db || !uid) return
  const snap = await getDocs(query(collection(db, 'communityAlerts'), where('toUid', '==', uid), where('read', '==', false)))
  if (snap.empty) return
  const batch = writeBatch(db)
  snap.docs.forEach((d) => batch.update(d.ref, { read: true }))
  await batch.commit()
}

export function communityPostRef(postId) {
  return doc(db, COLLECTIONS.communityPosts, postId)
}

export function createCommunityPost(payload, actorUid, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const p = typeof payload === 'string' ? { text: payload } : payload
  return addDoc(collection(db, COLLECTIONS.communityPosts), {
    text: p.text || '',
    title: p.title || '',
    type: p.type || 'actualizacion',
    images: p.images || [],
    // Type-specific extras (only the one matching `type` is set):
    //   event {date 'YYYY-MM-DD', time 'HH:MM', place, link} + rsvp {going,maybe,no: [uids]}
    //   honorees [{uid, name}] (Logro) · resource {url, name, kind:'drive'|'link', iconUrl?}
    //   votes [uids] + ideaStatus (Idea) · acceptedCommentId (Pregunta)
    ...(p.event ? { event: p.event, rsvp: { going: [actorUid], maybe: [], no: [] } } : {}),
    ...(p.plan ? { plan: p.plan, planVotes: {} } : {}),
    ...(p.honorees?.length ? { honorees: p.honorees } : {}),
    ...(p.resource ? { resource: p.resource } : {}),
    ...(p.type === 'idea' ? { votes: [], ideaStatus: 'nueva' } : {}),
    mentions: p.mentions || [],
    authorUid: actorUid,
    authorName: actorName,
    reactions: {},
    commentCount: 0,
    createdAt: serverTimestamp(),
  }).then((ref) => {
    notifyCommunityMentions({ postId: ref.id, postTitle: p.title || p.text?.slice(0, 40), text: p.text, mentions: p.mentions, author: { uid: actorUid, name: actorName } })
    if (p.plan) notifyNewCommunityPlan({ postId: ref.id, title: p.plan.title || p.title, author: { uid: actorUid, name: actorName } })
    return ref
  })
}

// Solo mis publicaciones (campana): evita bajar todo el feed con sus fotos.
export function subscribeMyCommunityPosts(uid, onData) {
  if (!uid) return () => {}
  return subscribeToCollection(COLLECTIONS.communityPosts, [where('authorUid', '==', uid)], onData)
}

// Asistiré / Tal vez / No puedo — one answer per person.
export function setCommunityRsvp(postId, uid, status, name, post) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const updates = {}
  if (status === 'going' && name) updates.lastActivity = { kind: 'rsvp', uid, name, at: serverTimestamp() }
  for (const s of ['going', 'maybe', 'no']) updates[`rsvp.${s}`] = s === status ? arrayUnion(uid) : arrayRemove(uid)
  return updateDoc(doc(db, COLLECTIONS.communityPosts, postId), updates).then((r) => {
    if (status === 'going' && name && post?.authorUid) pushNotify([post.authorUid], { title: `👥 ${firstWord(name)} asistirá a tu evento`, body: post.title || post.text?.slice(0, 100) || '', tag: `community:${postId}`, url: '/?open=news&tab=community' }, { uid, name })
    return r
  })
}

// Add/remove the person in an array field (Idea "Me sumo" votes).
export function toggleCommunityVote(postId, uid, on) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.communityPosts, postId), { votes: on ? arrayUnion(uid) : arrayRemove(uid) })
}

// Small plain updates: pinned, ideaStatus, acceptedCommentId.
export function updateCommunityPost(postId, patch) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.communityPosts, postId), patch)
}

// Comments on a Comunidad post: a subcollection, plus a commentCount on the
// post (same batch) so the feed shows "💬 6" without loading comments.
export function subscribeCommunityComments(postId, onData) {
  if (!postId) return () => {}
  return subscribeToCollection(`${COLLECTIONS.communityPosts}/${postId}/comments`, [orderBy('createdAt', 'asc')], onData)
}

export function addCommunityComment(postId, text, uid, name, post, mentions = []) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const batch = writeBatch(db)
  batch.set(doc(collection(db, COLLECTIONS.communityPosts, postId, 'comments')), { text, mentions, authorUid: uid, authorName: name, createdAt: serverTimestamp() })
  // lastActivity alimenta la campana de quien escribió la publicación.
  batch.update(doc(db, COLLECTIONS.communityPosts, postId), { commentCount: increment(1), lastActivity: { kind: 'comment', uid, name, at: serverTimestamp() } })
  return batch.commit().then((r) => {
    notifyCommunityMentions({ postId, postTitle: post?.title || post?.text?.slice(0, 40), text, mentions, author: { uid, name } })
    // If the author is also @mentioned they already got the mention push.
    if (post?.authorUid && !mentions.some((m) => m.uid === post.authorUid)) pushNotify([post.authorUid], { title: `💬 ${firstWord(name)} comentó en tu publicación`, body: text.slice(0, 140), tag: `community:${postId}`, url: '/?open=news&tab=community' }, { uid, name })
    return r
  })
}

export function deleteCommunityComment(postId, commentId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const batch = writeBatch(db)
  batch.delete(doc(db, COLLECTIONS.communityPosts, postId, 'comments', commentId))
  batch.update(doc(db, COLLECTIONS.communityPosts, postId), { commentCount: increment(-1) })
  return batch.commit()
}

// "Guardar" — a per-person bookmark map on the profile.
export function setCommunitySaved(uid, postId, saved) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.users, uid), { [`communitySaved.${postId}`]: saved ? true : deleteField() })
}

// LinkedIn-style single-reaction-per-person: picking a new reaction clears
// whatever the user had before (a person can be "🎉" on a post, never
// "🎉" AND "❤️" at once). `previousEmoji` is read off the client's already-
// subscribed post data, so this never needs a read-then-write round trip.
// Clicking the same emoji already active un-reacts (removes it, adds
// nothing) — same as LinkedIn's toggle-off-by-clicking-Like-again.
export function setCommunityReaction(postId, emoji, uid, previousEmoji) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const updates = {}
  if (previousEmoji && previousEmoji !== emoji) updates[`reactions.${previousEmoji}`] = arrayRemove(uid)
  updates[`reactions.${emoji}`] = emoji === previousEmoji ? arrayRemove(uid) : arrayUnion(uid)
  return updateDoc(doc(db, COLLECTIONS.communityPosts, postId), updates)
}

export function deleteCommunityPost(postId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.communityPosts, postId))
}

// ---- Chat (Comunicación): DMs, canales, grupos ----
// Real-time messaging reusing the exact same onSnapshot pattern as every
// other live list in this app — no chat SDK/library. Three kinds of
// conversation (see lib/chat.js and CLAUDE.md §34 for the architecture):
//   - DMs: `chatDms/{dmIdFor(a,b)}` — private between exactly two people.
//   - Canales: `chatChannels/{id}` with kind 'channel' — a permanent space
//     for an area/function. `visibility: 'public'` (everyone in ADOR,
//     implicitly a member) or 'private' (`memberUids`, invitation only).
//   - Grupos: `chatChannels/{id}` with kind 'group' — an ad-hoc private
//     conversation between a few people, not a permanent area. Can be
//     promoted to a channel (convertGroupToChannel) once it turns recurring.
// Channels and groups share one collection on purpose: same messages
// subcollection, same unread tracking, same composer — they differ only
// in how they're listed and who can see them.
// Two queries merged — public channels, and the private channels/groups
// you're a member of — instead of "every channel": with the stricter
// Firestore rules (firestore.rules) a query may only ask for documents the
// person is allowed to read, so private ones you're not in are never even
// sent to your browser. Channels from before `visibility` existed are given
// it by backfillChannelVisibility() (run by an admin).
export function subscribeChatChannels(uid, onData) {
  if (!db || !uid || uid === 'preview') {
    onData([])
    return () => {}
  }
  const results = { pub: [], mine: [] }
  const emit = () => {
    const byId = new Map()
    for (const c of [...results.pub, ...results.mine]) byId.set(c.id, c)
    onData([...byId.values()].sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0)))
  }
  const listen = (key, q) =>
    onSnapshot(
      q,
      (snap) => {
        results[key] = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }))
        emit()
      },
      (error) => console.error('Firestore subscription to chat channels failed:', error.message)
    )
  const col = collection(db, COLLECTIONS.chatChannels)
  const a = listen('pub', query(col, where('visibility', '==', 'public')))
  const b = listen('mine', query(col, where('memberUids', 'array-contains', uid)))
  return () => {
    a()
    b()
  }
}

// One-time fix-up for channels created before `kind`/`visibility` existed
// (they were all public): gives them the fields the split query above and
// the rules need. Safe to run repeatedly — only touches docs missing them.
export async function backfillChannelVisibility() {
  if (!db) return 0
  const snap = await getDocs(collection(db, COLLECTIONS.chatChannels))
  const batch = writeBatch(db)
  let n = 0
  snap.docs.forEach((d) => {
    const c = d.data()
    if (c.visibility) return
    batch.update(d.ref, { visibility: c.kind === 'group' ? 'private' : 'public', kind: c.kind || 'channel' })
    n++
  })
  if (n) await batch.commit()
  return n
}

export function createChatChannel({ name, description = '', kind = 'channel', visibility = 'public', memberUids = [], parentId = null, workstreamId = null }, actorUid, actorName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const members = Array.from(new Set([actorUid, ...memberUids]))
  return addDoc(collection(db, COLLECTIONS.chatChannels), {
    name,
    description,
    kind,
    visibility: kind === 'group' ? 'private' : visibility,
    // Public channels don't track members — everyone in ADOR is in them
    // automatically. Stored anyway (as the creator) so flipping a channel
    // to private later never leaves it with zero members.
    memberUids: members,
    // Subcanal: cuelga de un canal (un nivel) y puede ligarse a un Proyecto Interno / Intervención de Workspace.
    ...(parentId ? { parentId } : {}),
    ...(workstreamId ? { workstreamId } : {}),
    createdBy: actorName,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  })
}

export function updateChatChannel(channelId, patch) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.chatChannels, channelId), patch)
}

export function addChannelMembers(channelId, uids) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.chatChannels, channelId), { memberUids: arrayUnion(...uids) })
}

export function removeChannelMember(channelId, uid) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.chatChannels, channelId), { memberUids: arrayRemove(uid) })
}

export function convertGroupToChannel(channelId, name, visibility) {
  return updateChatChannel(channelId, { kind: 'channel', name, visibility })
}

// A message is `{text, attachment?, call?}`:
//   attachment: {kind:'image', dataUrl, name} — a *conversation* file,
//     compressed into the message doc itself (no Storage). Official
//     documents are never uploaded here: they live in Google Drive and are
//     shared as a Drive link, which the UI renders as its own card.
//   call: {type:'audio'|'video', url} — a Google Meet invitation.
//   replyTo / forwarded — see below.
// Accepts a bare string too, for callers that only ever send text.
function messageFields(payload) {
  const p = typeof payload === 'string' ? { text: payload } : payload
  const fields = { text: p.text || '' }
  if (p.attachment) fields.attachment = p.attachment
  if (p.call) fields.call = p.call
  // replyTo: {id, authorUid, authorName, text} — "Responder citando".
  // forwarded: {authorUid, authorName, from} — "Reenviar" (from = where the
  // original was, e.g. "#general").
  if (p.replyTo) fields.replyTo = p.replyTo
  if (p.forwarded) fields.forwarded = p.forwarded
  // poll: see lib/chat.js pollResults(). important: asks every recipient to
  // confirm they read it ("Confirmado por 2 de 3") — `acks: [uids]`.
  if (p.poll) {
    fields.poll = { ...p.poll, closed: false }
    fields.pollVotes = {}
  }
  if (p.plan) {
    fields.plan = p.plan
    fields.planVotes = {}
  }
  if (p.important) {
    fields.important = true
    fields.acks = []
  }
  if (p.mentions?.length) {
    fields.mentions = p.mentions
    fields.mentionUids = p.mentions.map((m) => m.uid)
  }
  return fields
}

// One-line preview stored on the conversation doc itself (`lastMessage`),
// so Inbox and the bell can show "Leonardo: Ya terminé el análisis…"
// without opening every conversation's message history.
function previewOf(payload, authorUid, authorName) {
  const p = typeof payload === 'string' ? { text: payload } : payload
  let text = (p.text || '').slice(0, 140)
  if (!text && p.call) text = p.call.type === 'video' ? '📞 Videollamada' : '📞 Llamada'
  if (!text && p.attachment?.kind === 'image') text = '📷 Imagen'
  if (!text && p.attachment?.kind === 'voice') text = `🎤 Mensaje de voz${p.attachment.duration ? ` (${Math.floor(p.attachment.duration / 60)}:${String(Math.round(p.attachment.duration % 60)).padStart(2, '0')})` : ''}`
  if (!text && p.attachment?.kind === 'drive') text = `📎 ${p.attachment.name}`
  if (!text && p.attachment?.kind === 'entity') text = `🔗 ${p.attachment.title}`
  if (!text && p.attachment?.kind === 'gif') text = '🖼️ GIF'
  if (!text && p.plan) text = `🗓️ Plan: ${p.plan.title}`
  if (!text && p.poll) text = `📊 Encuesta: ${p.poll.question}`.slice(0, 140)
  if (p.important) text = `❗ ${text}`
  return { text, authorUid, authorName }
}

// Messages live at chatChannels/{id}/messages (channels + groups) or
// chatDms/{id}/messages (DMs). `convType` is 'conv' or 'dm' everywhere in
// the newer chat code so one set of functions serves both.
//
// A thread's replies live one level deeper, at .../messages/{parentId}/replies
// — a subcollection rather than a `threadId` field on messages, because
// filtering replies out of the main timeline would need `where` + `orderBy`
// on two fields, i.e. a composite index created by hand in the console.
function messagesCol(convType, convId, parentId) {
  const base = collection(db, convType === 'dm' ? COLLECTIONS.chatDms : COLLECTIONS.chatChannels, convId, 'messages')
  return parentId ? collection(base, parentId, 'replies') : base
}

// Only the most recent `count` messages are listened to — a long-running
// channel would otherwise stream its whole history (images included) every
// time it's opened. "Cargar anteriores" in the thread just raises `count`.
export function subscribeMessages(convType, convId, count, onData, parentId) {
  if (!db) return () => {}
  return onSnapshot(
    query(messagesCol(convType, convId, parentId), orderBy('createdAt', 'asc'), limitToLast(count)),
    (snapshot) => onData(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => console.error('Firestore subscription to chat messages failed:', error.message)
  )
}

// One-off read (no listener) of a conversation's most recent messages,
// newest first — what the cross-conversation search scans.
export async function fetchRecentMessages(convType, convId, count) {
  if (!db) return []
  const snap = await getDocs(query(messagesCol(convType, convId), orderBy('createdAt', 'desc'), limit(count)))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

// Encuestas: one vote = one small update. Single-choice polls move your
// vote (added to the chosen option, removed from the rest, atomically);
// clicking your current choice again removes it. Multi-choice toggles.
export function votePoll(convType, convId, message, optionId, uid, parentId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const has = (message.pollVotes?.[optionId] || []).includes(uid)
  const patch = { [`pollVotes.${optionId}`]: has ? arrayRemove(uid) : arrayUnion(uid) }
  if (!message.poll.multi && !has) {
    for (const o of message.poll.options) if (o.id !== optionId) patch[`pollVotes.${o.id}`] = arrayRemove(uid)
  }
  return updateDoc(doc(messagesCol(convType, convId, parentId), message.id), patch)
}

// Planes (lib/plans.js): una sola función para todo lo que se hace sobre un plan, dentro de una
// transacción para que dos votos a la vez no se pisen. `ref` es el documento del mensaje o de la
// publicación de Comunidad. Acciones: vote {qid, optionId}, add {qid, option}, confirm {chosen},
// reopen, cancel.
export function applyPlanAction(ref, action, uid) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) return
    const data = snap.data()
    const plan = JSON.parse(JSON.stringify(data.plan || {}))
    const votes = { ...(data.planVotes || {}) }
    const q = (plan.questions || []).find((x) => x.id === action.qid)
    if (action.type === 'vote' && q && plan.status === 'votando') {
      const has = (votes[action.optionId] || []).includes(uid)
      if (!q.multi && !has) for (const o of q.options) votes[o.id] = (votes[o.id] || []).filter((u) => u !== uid)
      votes[action.optionId] = has ? (votes[action.optionId] || []).filter((u) => u !== uid) : [...(votes[action.optionId] || []), uid]
    } else if (action.type === 'add' && q && plan.status === 'votando' && q.options.length < 8) {
      q.options.push({ ...action.option, byUid: uid })
    } else if (action.type === 'confirm') {
      plan.status = 'confirmado'
      plan.chosen = action.chosen
      plan.confirmedAt = Date.now()
    } else if (action.type === 'reopen') {
      plan.status = 'votando'
      plan.chosen = {}
    } else if (action.type === 'cancel') {
      plan.status = 'cancelado'
    } else return
    tx.update(ref, { plan, planVotes: votes })
  })
}

export function planMessageRef(convType, convId, messageId, parentId) {
  return doc(messagesCol(convType, convId, parentId), messageId)
}

export function closePoll(convType, convId, messageId, closed, parentId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(messagesCol(convType, convId, parentId), messageId), { 'poll.closed': closed })
}

// "Confirmar lectura" on a message marked Importante.
export function ackImportantMessage(convType, convId, messageId, uid, parentId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(messagesCol(convType, convId, parentId), messageId), { acks: arrayUnion(uid) })
}

// Same emoji → [uids] map shape as Comunidad's reactions, but multiple
// reactions per person are allowed here (Slack-style), so each emoji
// toggles independently.
export function toggleMessageReaction(convType, convId, messageId, emoji, uid, alreadyReacted, parentId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(messagesCol(convType, convId, parentId), messageId), { [`reactions.${emoji}`]: alreadyReacted ? arrayRemove(uid) : arrayUnion(uid) })
}

export function subscribeChannelMessages(channelId, onData) {
  if (!db) return () => {}
  const ref = collection(db, COLLECTIONS.chatChannels, channelId, 'messages')
  return onSnapshot(
    query(ref, orderBy('createdAt', 'asc')),
    (snapshot) => onData(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => console.error('Firestore subscription to channel messages failed:', error.message)
  )
}

// Also bumps the channel doc's own `lastMessageAt` (separate from the
// message's own `createdAt`) so the sidebar can show an unread indicator
// without subscribing to every channel's full message history just to
// check "is there anything newer than what I've read" — see
// markChatRead()/`chatLastRead` below.
export function sendChannelMessage(channelId, payload, uid, name) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  // Un solo lote: el mensaje aparece en pantalla al instante (Firestore lo aplica en local)
  // y viaja al servidor en un único viaje, junto con la vista previa de la conversación.
  const ref = doc(collection(db, COLLECTIONS.chatChannels, channelId, 'messages'))
  const batch = writeBatch(db)
  batch.set(ref, { ...messageFields(payload), authorUid: uid, authorName: name, createdAt: serverTimestamp() })
  batch.update(doc(db, COLLECTIONS.chatChannels, channelId), { lastMessageAt: serverTimestamp(), lastMessage: previewOf(payload, uid, name), messageCount: increment(1) })
  return batch.commit().then(() => ref)
}

export function updateChannelMessage(channelId, messageId, text) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.chatChannels, channelId, 'messages', messageId), { text, editedAt: serverTimestamp() })
}

export function deleteChannelMessage(channelId, messageId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.chatChannels, channelId, 'messages', messageId))
}

// A DM's id is the two participants' uids, sorted and joined — deterministic
// on purpose, so opening a conversation with someone never needs a query to
// find "does a DM already exist between us," just a direct doc lookup/write.
export function dmIdFor(uidA, uidB) {
  return [uidA, uidB].sort().join('_')
}

// One doc per DM pair, keyed by dmIdFor() — lets `subscribeMyDms` list only
// conversations you're actually part of (`array-contains`), instead of
// rendering every teammate as a fake "conversation" whether you've
// messaged them or not. Written (merge: true) lazily on first message,
// not eagerly when the DM screen is first opened.
export function subscribeMyDms(uid, onData) {
  return subscribeToCollection(COLLECTIONS.chatDms, [where('participantUids', 'array-contains', uid)], onData)
}

export function subscribeDmMessages(dmId, onData) {
  if (!db) return () => {}
  const ref = collection(db, COLLECTIONS.chatDms, dmId, 'messages')
  return onSnapshot(
    query(ref, orderBy('createdAt', 'asc')),
    (snapshot) => onData(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => console.error('Firestore subscription to DM messages failed:', error.message)
  )
}

// `updatedAt` here doubles as the DM's "lastMessageAt" signal for unread
// tracking — same idea as channels' own lastMessageAt, just already
// present on this doc from the original merge-on-first-message write.
export function sendDmMessage(dmId, participants, payload, uid, name) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  // Antes era "primero la ficha del DM, y SOLO cuando el servidor la confirmaba, el mensaje":
  // con conexión lenta el mensaje ni aparecía. Ahora es un solo lote atómico, visible al instante.
  const ref = doc(collection(db, COLLECTIONS.chatDms, dmId, 'messages'))
  const batch = writeBatch(db)
  batch.set(
    doc(db, COLLECTIONS.chatDms, dmId),
    {
      participantUids: participants.map((p) => p.uid),
      participantNames: Object.fromEntries(participants.map((p) => [p.uid, p.name])),
      updatedAt: serverTimestamp(),
      lastMessage: previewOf(payload, uid, name),
      messageCount: increment(1),
    },
    { merge: true }
  )
  batch.set(ref, { ...messageFields(payload), authorUid: uid, authorName: name, createdAt: serverTimestamp() })
  return batch.commit().then(() => ref)
}

export function updateDmMessage(dmId, messageId, text) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.chatDms, dmId, 'messages', messageId), { text, editedAt: serverTimestamp() })
}

export function deleteDmMessage(dmId, messageId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.chatDms, dmId, 'messages', messageId))
}

// Live copy of one message (a thread's parent), so the thread panel shows
// its current text, reactions and reply count.
export function subscribeMessage(convType, convId, messageId, onData) {
  if (!db) return () => {}
  return onSnapshot(
    doc(messagesCol(convType, convId), messageId),
    (snap) => onData(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    (error) => console.error('Firestore subscription to chat message failed:', error.message)
  )
}

// ---- Hilos (threads), Slack's model ----
// A reply goes into the parent's `replies` subcollection, and the parent
// gets a small summary (`replyCount`, `lastReplyAt`, `replyUids` = who's
// taking part) so the main timeline can show "3 respuestas · hace 5 min"
// with avatars without loading any replies.
export function sendThreadReply(convType, convId, parentId, payload, uid, name) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const replyRef = doc(messagesCol(convType, convId, parentId))
  const batch = writeBatch(db)
  batch.set(replyRef, { ...messageFields(payload), authorUid: uid, authorName: name, createdAt: serverTimestamp() })
  batch.update(doc(messagesCol(convType, convId), parentId), { replyCount: increment(1), lastReplyAt: serverTimestamp(), replyUids: arrayUnion(uid) })
  return batch.commit().then(() => replyRef)
}

export function updateThreadReply(convType, convId, parentId, replyId, text) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(messagesCol(convType, convId, parentId), replyId), { text, editedAt: serverTimestamp() })
}

export function deleteThreadReply(convType, convId, parentId, replyId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const batch = writeBatch(db)
  batch.delete(doc(messagesCol(convType, convId, parentId), replyId))
  batch.update(doc(messagesCol(convType, convId), parentId), { replyCount: increment(-1) })
  return batch.commit()
}

// ---- Escribiendo… ----
// One tiny doc per conversation (or thread), `{[uid]: {name, at}}`. The
// composer writes at most once every few seconds while someone types and
// clears its own entry on send, so this costs almost nothing.
export function setTyping(typingKey, uid, name, typing) {
  if (!db) return Promise.resolve()
  return setDoc(doc(db, COLLECTIONS.chatTyping, typingKey), { [uid]: typing ? { name, at: serverTimestamp() } : deleteField() }, { merge: true })
}

export function subscribeTyping(typingKey, onData) {
  if (!db || !typingKey) return () => {}
  return onSnapshot(
    doc(db, COLLECTIONS.chatTyping, typingKey),
    (snap) => onData(snap.exists() ? snap.data() : {}),
    () => {}
  )
}

// ---- Presencia (conectado / ausente) ----
// Heartbeat model: each open ADOR OS tab writes `presence/{uid}` when it
// opens, once a minute while visible, and on hide/close. Someone counts as
// "en línea" if their last heartbeat is recent — see lib/chat.js
// presenceOf(). ~60 writes/hour per person, far inside the free tier.
export function writePresence(uid, state) {
  if (!db || !uid) return Promise.resolve()
  return setDoc(doc(db, COLLECTIONS.presence, uid), { state, lastActiveAt: serverTimestamp() }, { merge: true })
}

// Manual "No molestar" until a given time (null = available again). Lives on
// the same presence doc so everyone's sidebar dot picks it up instantly.
export function setDoNotDisturb(uid, until) {
  if (!db || !uid) return Promise.resolve()
  return setDoc(doc(db, COLLECTIONS.presence, uid), { dnd: until ? { until: Timestamp.fromDate(until) } : null }, { merge: true })
}

// Estado manual: 'available' | 'focus' | 'dnd' | 'ooo'. Un solo estado a la vez; el horario es independiente.
export function setStatusMode(uid, kind, until) {
  if (!db || !uid) return Promise.resolve()
  const t = until ? Timestamp.fromDate(until) : null
  const patch = {
    dnd: kind === 'dnd' && t ? { until: t } : null,
    mode: (kind === 'focus' || kind === 'ooo') && t ? { kind, until: t } : null,
  }
  return setDoc(doc(db, COLLECTIONS.presence, uid), patch, { merge: true })
}

// Horario de No molestar (p. ej. 20:00–08:00). Vive en la presencia para que también lo lea el servidor de avisos.
export function setDndSchedule(uid, schedule) {
  if (!db || !uid) return Promise.resolve()
  return setDoc(doc(db, COLLECTIONS.presence, uid), { schedule: schedule ? { ...schedule, tz: new Date().getTimezoneOffset() } : null }, { merge: true })
}

// Written by the person's own ADOR OS from their Google Calendar (see
// usePresenceHeartbeat): only "busy until HH:MM" and whether it's a
// meeting — never the event's title or guests.
export function setCalendarBusy(uid, busy) {
  if (!db || !uid) return Promise.resolve()
  return setDoc(doc(db, COLLECTIONS.presence, uid), { calendar: busy ? { until: Timestamp.fromDate(busy.until), meeting: busy.meeting } : null }, { merge: true })
}

export function subscribeMyPresence(uid, onData) {
  if (!db || !uid) return () => {}
  return onSnapshot(
    doc(db, COLLECTIONS.presence, uid),
    (snap) => onData(snap.exists() ? snap.data() : null),
    () => {}
  )
}

export function subscribePresence(onData) {
  if (!db) return () => {}
  return onSnapshot(
    collection(db, COLLECTIONS.presence),
    (snapshot) => onData(Object.fromEntries(snapshot.docs.map((d) => [d.id, d.data()]))),
    () => {}
  )
}

// ---- Fijados, tarea desde mensaje, recordatorios ----

// Pinned messages live on the conversation doc as a map keyed by message
// id (`pinned.{id}`), so pin/unpin are single field writes and the pinned
// bar needs no extra query. A text snapshot rides along so the bar reads
// without loading the message.
export function setMessagePinned(convType, convId, message, pinned, uid, name) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const ref = doc(db, convType === 'dm' ? COLLECTIONS.chatDms : COLLECTIONS.chatChannels, convId)
  return updateDoc(ref, {
    [`pinned.${message.id}`]: pinned
      ? { text: (message.text || (message.attachment ? '📎 Archivo' : '')).slice(0, 200), authorName: message.authorName || '', pinnedBy: name, pinnedByUid: uid, pinnedAt: serverTimestamp() }
      : deleteField(),
  })
}

// Marks a message with the task created from it, so the message shows a
// "Tarea creada" chip and can't be turned into a duplicate by accident.
export function linkTaskToMessage(convType, convId, messageId, task, parentId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(messagesCol(convType, convId, parentId), messageId), { task })
}

// Mensaje → evento: se anota en el mensaje el evento creado (como la tarea), para mostrar el chip
// "📅 Evento" y evitar crearlo dos veces.
export function linkEventToMessage(convType, convId, messageId, event, parentId) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(messagesCol(convType, convId, parentId), messageId), { event })
}

// "Recuérdamelo": one doc per reminder, only its owner reads it. Delivery
// is client-side — ReminderGate (mounted app-wide) fires a card + OS
// notification when `remindAt` passes while ADOR OS is open, and the bell
// keeps it until it's handled; if ADOR OS was closed, it shows up the
// moment it's opened again.
export function createChatReminder(uid, remindAt, message, meta) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.chatReminders), {
    uid,
    remindAt: Timestamp.fromDate(remindAt),
    messageId: message.id,
    text: (message.text || (message.attachment ? '📎 Archivo' : '')).slice(0, 200),
    authorName: message.authorName || '',
    done: false,
    ...meta,
    createdAt: serverTimestamp(),
  })
}

export function subscribeMyReminders(uid, onData) {
  if (!uid) return () => {}
  return subscribeToCollection(COLLECTIONS.chatReminders, [where('uid', '==', uid)], onData)
}

export function updateChatReminder(id, patch) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.chatReminders, id), patch)
}

export function deleteChatReminder(id) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.chatReminders, id))
}

// ---- Menciones, guardados, archivos ----
// All three are small top-level index collections instead of
// collection-group queries over every conversation's `messages`: a
// collection-group query needs its own index created by hand in the
// Firebase console, and scanning every message ever sent is exactly the
// "carga demasiado" the user asked to avoid. Each doc is a tiny pointer
// back to the real message.

// One doc per person mentioned. "Unread" is never stored: a mention is new
// when it's newer than users/{uid}.chatLastRead[conversationKey] — the same
// timestamp that already drives the sidebar's unread dots, so opening the
// conversation clears both at once with no extra writes.
export function createMentions(mentions, meta, fromUid, fromName) {
  if (!db || !mentions.length) return Promise.resolve()
  const batch = writeBatch(db)
  for (const m of mentions) {
    if (m.uid === fromUid) continue
    batch.set(doc(collection(db, COLLECTIONS.chatMentions)), { toUid: m.uid, fromUid, fromName, ...meta, createdAt: serverTimestamp() })
  }
  return batch.commit()
}

export function subscribeMyMentions(uid, onData) {
  if (!uid) return () => {}
  return subscribeToCollection(COLLECTIONS.chatMentions, [where('toUid', '==', uid)], onData)
}

// Saved message = a snapshot of its text at save time (so the list reads
// without loading the conversation) + a pointer back to it. Doc id is
// `${uid}_${messageId}` so saving is idempotent and unsaving is a direct
// delete, no query.
export function toggleSavedMessage(uid, message, meta, saved) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const ref = doc(db, COLLECTIONS.chatSaved, `${uid}_${message.id}`)
  if (saved) return deleteDoc(ref)
  return setDoc(ref, {
    uid,
    messageId: message.id,
    text: message.text || '',
    authorName: message.authorName || '',
    authorUid: message.authorUid || null,
    messageCreatedAt: message.createdAt || null,
    ...meta,
    savedAt: serverTimestamp(),
  })
}

export function subscribeMySaved(uid, onData) {
  if (!uid) return () => {}
  return subscribeToCollection(COLLECTIONS.chatSaved, [where('uid', '==', uid)], onData)
}

// Every file shared in chat gets a pointer here (images, voice notes,
// Drive documents). Which ones you can see is decided client-side against
// the conversations you're currently a member of, so leaving a private
// channel also hides its files.
export function indexChatFile(entry) {
  if (!db) return Promise.resolve()
  return addDoc(collection(db, COLLECTIONS.chatFiles), { ...entry, createdAt: serverTimestamp() })
}

export function subscribeChatFiles(onData) {
  return subscribeToCollection(COLLECTIONS.chatFiles, [orderBy('createdAt', 'desc')], onData)
}

// Heavy payloads (full-size image, voice recording) live in their own doc
// and are only fetched when someone opens/plays them — the message itself
// carries just a small thumbnail/duration, so opening a thread stays light.
export function createChatBlob(dataUrl, kind) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.chatBlobs), { dataUrl, kind, createdAt: serverTimestamp() })
}

export async function getChatBlob(blobId) {
  if (!db) throw new Error('Firestore no configurado')
  const snap = await getDoc(doc(db, COLLECTIONS.chatBlobs, blobId))
  return snap.exists() ? snap.data().dataUrl : null
}

// When a message is deleted, its pointers go with it — otherwise Menciones,
// Guardados and Archivos would list a message that no longer exists.
// Best effort: under the stricter rules a Miembro can't list other people's
// pointers — those are left for an admin's cleanup, never an error.
export async function cleanupMessageIndexes(messageId) {
  if (!db) return
  const batch = writeBatch(db)
  let n = 0
  for (const name of [COLLECTIONS.chatFiles, COLLECTIONS.chatMentions, COLLECTIONS.chatSaved]) {
    try {
      const snap = await getDocs(query(collection(db, name), where('messageId', '==', messageId)))
      snap.forEach((d) => {
        batch.delete(d.ref)
        n++
      })
    } catch {
      // not allowed to list this index — skip
    }
  }
  if (n) await batch.commit().catch(() => {})
}

// ---- Registro de errores (lib/errorLog.js) ----
export function writeErrorLog(entry) {
  if (!db) return Promise.resolve()
  return addDoc(collection(db, COLLECTIONS.errorLogs), { ...entry, resolved: false, createdAt: serverTimestamp() })
}

export function subscribeErrorLogs(onData) {
  return subscribeToCollection(COLLECTIONS.errorLogs, [orderBy('createdAt', 'desc'), limit(100)], onData)
}

export function resolveErrorLog(id) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.errorLogs, id))
}

// ---- Retención (limpieza diaria, gratis, sin servidor) ----
// See lib/chatRetention.js for the policy and hooks/useChatRetention.js for
// when it runs. These are the raw operations.

// Claims today's cleanup so only one open ADOR OS runs it: a transaction on
// settings/maintenance that succeeds only if the last run was > 20 h ago.
export async function claimDailyCleanup() {
  if (!db) return false
  const ref = doc(db, COLLECTIONS.settings, 'maintenance')
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    const last = snap.exists() ? snap.data().chatCleanupAt?.toMillis?.() || 0 : 0
    if (Date.now() - last < 20 * 3600 * 1000) return false
    tx.set(ref, { chatCleanupAt: serverTimestamp() }, { merge: true })
    return true
  })
}

// "Exportar todo": remembered on settings/maintenance so Configuración
// can say when the last backup was made, by whom, and link to it.
export function recordBackup({ by, link, documentCount }) {
  if (!db) return Promise.resolve()
  return setDoc(doc(db, COLLECTIONS.settings, 'maintenance'), { lastBackup: { at: serverTimestamp(), by, link: link || null, documentCount } }, { merge: true })
}

export function subscribeMaintenance(onData) {
  if (!db) return () => {}
  return onSnapshot(
    doc(db, COLLECTIONS.settings, 'maintenance'),
    (snap) => onData(snap.exists() ? snap.data({ serverTimestamps: 'estimate' }) : {}),
    (error) => console.error('Firestore subscription to settings/maintenance failed:', error.message)
  )
}

export async function queryOlderThan(collectionName, field, cutoff, max) {
  if (!db) return []
  const snap = await getDocs(query(collection(db, collectionName), where(field, '<', Timestamp.fromDate(cutoff)), limit(max)))
  return snap.docs.map((d) => ({ id: d.id, ref: d.ref, ...d.data() }))
}

export async function queryDoneReminders(max) {
  if (!db) return []
  const snap = await getDocs(query(collection(db, COLLECTIONS.chatReminders), where('done', '==', true), limit(max)))
  return snap.docs.map((d) => ({ id: d.id, ref: d.ref, ...d.data() }))
}

// Expires one conversation file: the full image / voice recording is
// deleted, and its message keeps only a small "expirado" stub — no
// thumbnail, no blob — so the conversation still reads correctly.
export async function expireChatFile(entry) {
  if (!db) return
  const batch = writeBatch(db)
  if (entry.blobId) batch.delete(doc(db, COLLECTIONS.chatBlobs, entry.blobId))
  if (entry.messageId && entry.convId) {
    batch.update(doc(messagesCol(entry.convType, entry.convId, entry.threadParentId || null), entry.messageId), {
      attachment: { kind: entry.kind, name: entry.name || '', expired: true, ...(entry.duration ? { duration: entry.duration } : {}) },
    })
  }
  batch.delete(doc(db, COLLECTIONS.chatFiles, entry.id))
  return batch.commit()
}

export function deleteRefs(refs) {
  if (!db || !refs.length) return Promise.resolve()
  const batch = writeBatch(db)
  refs.forEach((r) => batch.delete(r))
  return batch.commit()
}

// ---- Llamadas entrantes ----
// One `chatCalls/{id}` doc per started call, separate from the call card
// posted in the conversation: the card is the permanent record, this doc is
// the short-lived "ring" signal IncomingCallGate listens for, app-wide.
// `toUids` = everyone who should ring (never the caller). Each recipient's
// answer goes in `responses.{uid}` ('joined' | 'declined') so it stops
// ringing for them without affecting anyone else in a group call.
//
// Teams-style call state lives on the same doc, so the call card in the
// thread, the caller's "Llamando…" banner and the callee's ringing screen
// all read one source: `joinedUids` (who clicked Unirse — the caller is in
// from the start), `responses` (per-person 'joined'/'declined'), and
// `status` ('ringing' → 'cancelled' by the caller, or 'ended' via
// Finalizar). Everything else (missed, en curso, duration) is derived in
// lib/chat.js callState().
export function createChatCall({ type, url, toUids, conversationLabel, conversationKey, convType, convId, participantUids }, fromUid, fromName) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.chatCalls), {
    type,
    url,
    toUids,
    conversationLabel,
    conversationKey,
    convType: convType || null,
    convId: convId || null,
    participantUids: participantUids || null,
    fromUid,
    fromName,
    responses: {},
    joinedUids: [fromUid],
    status: 'ringing',
    createdAt: serverTimestamp(),
  })
}

export function subscribeChatCall(callId, onData) {
  if (!db || !callId) return () => {}
  return onSnapshot(
    doc(db, COLLECTIONS.chatCalls, callId),
    (snap) => onData(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    () => {}
  )
}

// Calls I started — powers the caller's "Llamando a…" banner.
export function subscribeOutgoingCalls(uid, onData) {
  if (!uid) return () => {}
  return subscribeToCollection(COLLECTIONS.chatCalls, [where('fromUid', '==', uid)], onData)
}

export function setChatCallStatus(callId, status, uid) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.chatCalls, callId), { status, statusBy: uid, statusAt: serverTimestamp() })
}

// No orderBy on purpose: array-contains alone needs no composite index.
export function subscribeIncomingCalls(uid, onData) {
  if (!uid) return () => {}
  return subscribeToCollection(COLLECTIONS.chatCalls, [where('toUids', 'array-contains', uid)], onData)
}

export function respondToChatCall(callId, uid, response) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  const patch = { [`responses.${uid}`]: response }
  if (response === 'joined') patch.joinedUids = arrayUnion(uid)
  return updateDoc(doc(db, COLLECTIONS.chatCalls, callId), patch)
}

// Per-user mute, same one-map-field-on-the-profile shape as chatLastRead:
// a muted conversation still receives messages, it just never shows an
// unread dot/bold label in the sidebar.
export function setChatMuted(uid, conversationId, muted) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.users, uid), { [`chatMuted.${conversationId}`]: muted })
}

// Avisos por conversación (lib/chat.js notifyLevel): 'all' | 'mentions' |
// 'none'. chatMuted is kept in step so everything that already reads it
// (unread dots, the badge, the bell) treats "Nada" as muted.
export function setChatNotify(uid, conversationId, level) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return updateDoc(doc(db, COLLECTIONS.users, uid), { [`chatNotify.${conversationId}`]: level, [`chatMuted.${conversationId}`]: level === 'none' })
}

// ---- Enviar más tarde ----
// One chatScheduled doc per scheduled message. No server: whichever ADOR OS
// is open when it's due sends it (hooks/useScheduledSender.js) — the
// author's, or any person the message is for, so it lands on time for
// anyone who's looking. Only those people's apps listen for it:
// `audienceUids` (DM participants / group or private-channel members), or
// `isPublic` for a public channel. A transaction claims it first so two
// open apps never send it twice.
export function createScheduledMessage(data) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return addDoc(collection(db, COLLECTIONS.chatScheduled), { ...data, sendAt: Timestamp.fromDate(data.sendAt), status: 'pending', createdAt: serverTimestamp() })
}

export function subscribeScheduledFor(uid, onData) {
  if (!db || !uid) return () => {}
  const results = { mine: [], public: [] }
  const emit = () => {
    const byId = new Map()
    for (const x of [...results.mine, ...results.public]) byId.set(x.id, x)
    onData([...byId.values()])
  }
  const listen = (key, q) =>
    onSnapshot(
      q,
      (snap) => {
        results[key] = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        emit()
      },
      (error) => console.error('Firestore subscription to scheduled messages failed:', error.message)
    )
  const col = collection(db, COLLECTIONS.chatScheduled)
  const a = listen('mine', query(col, where('audienceUids', 'array-contains', uid)))
  const b = listen('public', query(col, where('isPublic', '==', true)))
  return () => {
    a()
    b()
  }
}

export function deleteScheduledMessage(id) {
  if (!db) return Promise.reject(new Error('Firestore no configurado'))
  return deleteDoc(doc(db, COLLECTIONS.chatScheduled, id))
}

// Editing a scheduled message only works while nobody has started sending
// it — otherwise the edit would silently be lost. Returns false then.
export async function updateScheduledMessage(id, patch) {
  if (!db) return false
  const ref = doc(db, COLLECTIONS.chatScheduled, id)
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists() || snap.data().status !== 'pending') return false
    tx.update(ref, { ...patch, ...(patch.sendAt instanceof Date ? { sendAt: Timestamp.fromDate(patch.sendAt) } : {}) })
    return true
  })
}

// Returns the doc's data if this app won the right to send it, else null.
// A claim older than 5 minutes (the app that took it closed mid-send) can
// be taken over.
export async function claimScheduledMessage(id) {
  if (!db) return null
  const ref = doc(db, COLLECTIONS.chatScheduled, id)
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) return null
    const data = snap.data()
    const stale = data.status === 'sending' && Date.now() - (data.claimedAt?.toMillis?.() || 0) > 5 * 60 * 1000
    if (data.status !== 'pending' && !stale) return null
    tx.update(ref, { status: 'sending', claimedAt: Timestamp.now() })
    return { id: snap.id, ...data }
  })
}

// Read tracking for the sidebar's unread dots — one map field on the
// user's own profile doc (`chatLastRead: {conversationId: timestamp}`)
// rather than a new collection, since it's tiny per-user state, same
// spirit as `users/{uid}.weeklyGoal`/`birthday`. Written via a dotted
// field path (updateDoc, not a merged setDoc) so marking one conversation
// read never touches any other conversation's stored timestamp.
//
// `messageCount` (a running counter on each channel/DM doc, bumped on every
// send) is copied into `chatReadCount` alongside, so Inbox can say "3 sin
// leer" like an email client does — unread = messageCount - chatReadCount.
// Conversations from before the counter existed just show a dot.
export function markChatRead(uid, conversationId, messageCount) {
  if (!db) return Promise.resolve()
  const patch = { [`chatLastRead.${conversationId}`]: serverTimestamp() }
  if (typeof messageCount === 'number') patch[`chatReadCount.${conversationId}`] = messageCount
  return updateDoc(doc(db, COLLECTIONS.users, uid), patch)
}

// Email's "Marcar como no leído": move the read marker to just before the
// last message, so it's unread again everywhere (sidebar, Inbox, bell).
export function markChatUnread(uid, conversationId, lastMessageAt, messageCount) {
  if (!db || !lastMessageAt?.toMillis) return Promise.resolve()
  const patch = { [`chatLastRead.${conversationId}`]: Timestamp.fromMillis(lastMessageAt.toMillis() - 1) }
  if (typeof messageCount === 'number') patch[`chatReadCount.${conversationId}`] = Math.max(0, messageCount - 1)
  return updateDoc(doc(db, COLLECTIONS.users, uid), patch)
}

// "Marcar todo como leído" — one write for the whole list.
export function markManyChatRead(uid, entries) {
  if (!db || !entries.length) return Promise.resolve()
  const patch = {}
  for (const { key, count } of entries) {
    patch[`chatLastRead.${key}`] = serverTimestamp()
    if (typeof count === 'number') patch[`chatReadCount.${key}`] = count
  }
  return updateDoc(doc(db, COLLECTIONS.users, uid), patch)
}

// One-tap "contacté hoy": logs the interaction and moves the last-contact date.
export async function registerContact(client, actorName, kind = 'Contacto') {
  const prevContact = client.lastContactAt ?? null
  registerUndo('Contacto registrado', () => updateClient(client.id, { lastContactAt: prevContact }))
  await addHistoryEvent(client.id, { type: 'interaction', description: `${kind} registrado por ${actorName}` })
  await updateClient(client.id, { lastContactAt: new Date().toISOString().slice(0, 10) })
}
