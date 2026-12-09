// Trabajos en segundo plano de ADOR OS: lo que debe pasar aunque nadie tenga la app abierta.
// Un cron de Cloudflare (cada 30 min, ver wrangler.jsonc) los recorre uno por uno con la cuenta de
// servicio (la misma de las fechas límite: FIREBASE_API_KEY, BOT_EMAIL, BOT_PASSWORD). Cada uno es
// idempotente: marca en el propio documento lo que ya avisó, así dos ejecuciones (o la app abierta
// haciendo lo mismo) nunca repiten un aviso. Lo que no se puede hacer aquí está dicho al final.
import { firestore, sendPush, inDnd, categoryOf, wantsCategory } from './push.js'
import { signIn, runDeadlineReminders, limaDay, limaHour } from './deadlines.js'
import { coverageEnd } from '../src/lib/clientStages.js'

const DAY = 86400000
const RENEWAL_STEPS = [90, 60, 30, 7, 0]
const first = (n) => (n || '').trim().split(/\s+/)[0] || ''

// Envía un aviso a una lista de personas (respetando No molestar y sus preferencias). Devuelve cuántos.
async function notifyPeople(ctx, uids, note, cat) {
  const { fs, env, subs, profiles, presence, now } = ctx
  let sent = 0
  for (const uid of new Set(uids)) {
    if (!uid || inDnd(presence[`presence/${uid}`], now)) continue
    if (!wantsCategory(profiles[`users/${uid}`], cat || categoryOf(note))) continue
    for (const s of subs.filter((x) => x.uid === uid && x.endpoint && x.keys?.p256dh && x.keys?.auth)) {
      try {
        const status = await sendPush(s, note, env)
        if (status === 404 || status === 410) await fs.remove(`pushSubscriptions/${s.id}`)
        else if (status < 300) sent++
      } catch {
        // un dispositivo malo no frena a los demás
      }
    }
  }
  return sent
}

// 1) Recordatorio de una tarea ("Recordarme…"): a quien la tiene asignada, a su hora.
async function taskReminders(ctx) {
  const { fs, now } = ctx
  const tasks = await fs.queryRange('tasks', 'remindAt', new Date(now - 2 * DAY).toISOString(), new Date(now).toISOString())
  let n = 0
  for (const t of tasks) {
    const key = `r${t.remindAt}`
    if (t.status === 'completado' || t.remindSent?.[key]) continue
    const people = (t.assignedTo || []).filter((u) => !(t.pendingConfirmations || []).includes(u))
    n += await notifyPeople(ctx, people, { title: `⏰ ${String(t.title || 'Tarea').slice(0, 80)}`, body: 'Tu recordatorio: vuelve a esta tarea.', tag: `remind:${t.id}`, url: `/?open=workspace&task=${t.id}` }, 'recordatorios')
    await fs.markFlag(`tasks/${t.id}`, 'remindSent', key)
  }
  return n
}

// 2) Recordatorios de chat ("Recordármelo") y "Avísame" de los encuentros de Comunidad.
async function chatReminders(ctx) {
  const { fs, now } = ctx
  const list = await fs.queryRange('chatReminders', 'remindAt', new Date(now - 2 * DAY).toISOString(), new Date(now).toISOString())
  let n = 0
  for (const r of list) {
    if (r.done || r.pushed?.['1'] || !r.uid) continue
    let url = '/?open=news&tab=community'
    if (r.kind !== 'event') {
      const p = new URLSearchParams({ open: 'chat', ct: r.convType || 'dm', cid: r.convId || '' })
      if (r.participantUids?.length) p.set('p', r.participantUids.join(','))
      if (r.messageId) p.set('m', r.messageId)
      if (r.threadParentId) p.set('t', r.threadParentId)
      url = `/?${p}`
    }
    const body = `${r.authorName ? `${first(r.authorName)}: ` : ''}${r.text || ''}`.slice(0, 160)
    n += await notifyPeople(ctx, [r.uid], { title: r.kind === 'event' ? '📅 Tu encuentro es pronto' : '⏰ Recordatorio', body, tag: `remind:${r.id}`, url }, 'recordatorios')
    await fs.markFlag(`chatReminders/${r.id}`, 'pushed', '1')
  }
  return n
}

// 3) Contratos por vencer: 90, 60, 30 y 7 días antes y el día que termina (mismos umbrales y misma marca
//    que la app, para que no se repita). Al responsable del cliente y a los administradores.
async function contractRenewals(ctx) {
  const { fs, now, users } = ctx
  const clients = await fs.list('clients')
  const admins = users.filter((u) => u.isAdmin !== false).map((u) => u.id)
  let n = 0
  for (const c of clients) {
    const b = c.billing
    if (!b || b.modality !== 'contrato' || c.completed || c.lost) continue
    const end = coverageEnd(b)
    if (!end) continue
    const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${limaDay(now)}T00:00:00Z`)) / DAY)
    const step = RENEWAL_STEPS.slice().reverse().find((t) => days <= t)
    if (step === undefined) continue
    const sent = c.renewalNoticeFor === end ? c.renewalNotices || [] : []
    if (sent.includes(step)) continue
    const when = days <= 0 ? 'ya terminó su cobertura' : days === 1 ? 'vence mañana' : `vence en ${days} días`
    const option = (b.options || []).find((o) => o.status === 'pendiente')
    n += await notifyPeople(
      ctx,
      [c.assignedTo, ...admins],
      { title: `⏳ El contrato de ${c.name || 'un cliente'} ${when}`, body: `Cubierto hasta ${end}. ${option ? `Opción pendiente: ${option.label || 'renovación'}.` : 'Sin opciones de renovación pendientes.'}`.slice(0, 170), tag: `renewal:${c.id}`, url: `/?open=clientes&client=${c.id}` },
      'clientes'
    )
    await fs.patch(`clients/${c.id}`, { renewalNoticeFor: end, renewalNotices: [...sent, step] })
  }
  return n
}

// 4) Anuncios programados: se publican a su hora y se avisa al equipo (menos a quien lo escribió).
async function scheduledNews(ctx) {
  const { fs, now, subs } = ctx
  const posts = await fs.queryEq('news', 'status', 'scheduled')
  let n = 0
  for (const p of posts) {
    if (!p.publishAt || p.publishAt > now) continue
    await fs.patch(`news/${p.id}`, { status: 'published', createdAt: { __ts: p.publishAt }, publishedAt: { __ts: now } })
    const audience = [...new Set(subs.map((s) => s.uid))].filter((u) => u && u !== p.createdByUid)
    n += await notifyPeople(ctx, audience, { title: p.requireAck ? '📰 Anuncio — confirma que lo leíste' : '📰 Nuevo anuncio en ADOR', body: String(p.title || 'Nuevo anuncio').slice(0, 160), tag: `news:${p.id}`, url: `/?open=news&nid=${encodeURIComponent(p.id)}` }, 'anuncios')
  }
  return n
}

// 5) Resumen de la mañana (~8:30, hora de Lima): lo de hoy en una sola notificación. Una vez al día por
//    persona (users/{uid}.digestSent). Si no hay nada que decir, no se envía.
async function morningDigest(ctx) {
  const { fs, now, subs, users, env } = ctx
  const h = limaHour(now)
  const minute = new Date(now).getUTCMinutes()
  if (!((h === 8 && minute >= 30) || (h >= 9 && h <= 11))) return 0
  const day = limaDay(now)
  const startToday = Date.parse(`${day}T00:00:00Z`) + 5 * 3600000
  const endToday = startToday + DAY - 1
  const dueToday = await fs.queryRange('tasks', 'dueDate', new Date(startToday).toISOString(), new Date(endToday).toISOString())
  const overdue = await fs.queryRange('tasks', 'dueDate', new Date(startToday - 60 * DAY).toISOString(), new Date(startToday - 1).toISOString())
  let n = 0
  for (const uid of new Set(subs.map((s) => s.uid))) {
    const profile = ctx.profiles[`users/${uid}`] || users.find((u) => u.id === uid) || {}
    if (profile.digestSent === day || profile.notifyPrefs?.resumen === false) continue
    const mine = (t) => t.status !== 'completado' && (t.assignedTo || []).includes(uid) && !(t.pendingConfirmations || []).includes(uid)
    const today = dueToday.filter(mine)
    const late = overdue.filter(mine)
    const meeting = await nextMeeting(profile, env, now, startToday, endToday)
    if (!today.length && !late.length && !meeting) {
      await fs.patch(`users/${uid}`, { digestSent: day })
      continue
    }
    const parts = []
    if (today.length) parts.push(`${today.length} ${today.length === 1 ? 'tarea para hoy' : 'tareas para hoy'}`)
    if (late.length) parts.push(`${late.length} ${late.length === 1 ? 'vencida' : 'vencidas'}`)
    const lead = [...late, ...today][0]
    const body = [parts.join(' · '), lead ? `Primero: ${String(lead.title || '').slice(0, 60)}` : '', meeting].filter(Boolean).join('\n')
    const sent = await notifyPeople(ctx, [uid], { title: `Buenos días${first(profile.displayName) ? `, ${first(profile.displayName)}` : ''}`, body: body.slice(0, 200), tag: `digest:${day}`, url: '/?open=workspace' }, 'resumen')
    // Con No molestar no se marca: se vuelve a intentar en la siguiente pasada de la mañana.
    if (sent > 0 || !inDnd(ctx.presence[`presence/${uid}`], now)) await fs.patch(`users/${uid}`, { digestSent: day })
    n += sent
  }
  return n
}

// La próxima reunión del día en el Google Calendar de la persona (si lo conectó). Mejor esfuerzo.
async function nextMeeting(profile, env, now, startToday, endToday) {
  try {
    const refresh = profile.googleCalendar?.refreshToken
    if (!refresh || !env.VITE_GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return ''
    const tok = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env.VITE_GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: refresh, grant_type: 'refresh_token' }),
    })
    if (!tok.ok) return ''
    const { access_token: access } = await tok.json()
    const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=15&timeMin=${new Date(now).toISOString()}&timeMax=${new Date(endToday).toISOString()}`
    const res = await fetch(url, { headers: { Authorization: `Bearer ${access}` } })
    if (!res.ok) return ''
    const ev = ((await res.json()).items || []).find((e) => e.start?.dateTime && e.status !== 'cancelled' && e.transparency !== 'transparent' && !(e.attendees || []).some((a) => a.self && a.responseStatus === 'declined'))
    if (!ev) return ''
    const hhmm = new Date(Date.parse(ev.start.dateTime) - 5 * 3600000).toISOString().slice(11, 16)
    return `Reunión: ${String(ev.summary || 'Sin título').slice(0, 50)} a las ${hhmm}`
  } catch {
    return ''
  }
}

export async function runJobs(env) {
  if (!env.FIREBASE_API_KEY || !env.BOT_EMAIL || !env.BOT_PASSWORD || !env.VAPID_PRIVATE_KEY) return { skipped: true }
  const now = Date.now()
  const fs = firestore(env, await signIn(env))
  const [subs, users] = await Promise.all([fs.list('pushSubscriptions'), fs.list('users')])
  const uids = [...new Set(subs.map((s) => s.uid))].slice(0, 100)
  const docs = await fs.getMany(uids.flatMap((u) => [`users/${u}`, `presence/${u}`]))
  const ctx = { fs, env, now, subs, users, profiles: docs, presence: docs }
  const report = {}
  const jobs = {
    deadlines: () => runDeadlineReminders(env).then((r) => r?.sent || 0),
    taskReminders: () => taskReminders(ctx),
    chatReminders: () => chatReminders(ctx),
    contractRenewals: () => contractRenewals(ctx),
    scheduledNews: () => scheduledNews(ctx),
    morningDigest: () => morningDigest(ctx),
  }
  for (const [name, run] of Object.entries(jobs)) {
    try {
      report[name] = await run()
    } catch (e) {
      report[name] = `error: ${e.message}`
      console.error(name, e.message)
    }
  }
  return report
}
// Lo que NO se hace en segundo plano (sigue pasando al abrir la app): mensajes de chat programados,
// cobros y gastos recurrentes, la limpieza diaria del chat y las copias de seguridad.

// Ejecución manual (Administración → Datos): corre todos los trabajos ahora y devuelve qué hizo cada uno.
export async function jobsRun({ method, headers }, env) {
  if (method !== 'POST') return { status: 405, json: { error: 'Method not allowed' } }
  const auth = headers.authorization || ''
  if (!auth.startsWith('Bearer ') || !env.FIREBASE_PROJECT_ID) return { status: 401, json: { error: 'Falta la sesión.' } }
  try {
    await firestore(env, auth.slice(7)).getMany(['settings/seasons'])
  } catch {
    return { status: 401, json: { error: 'Sesión no válida.' } }
  }
  const missing = ['FIREBASE_API_KEY', 'BOT_EMAIL', 'BOT_PASSWORD', 'VAPID_PRIVATE_KEY'].filter((k) => !env[k])
  if (missing.length) return { status: 200, json: { ok: false, missing } }
  try {
    return { status: 200, json: { ok: true, report: await runJobs(env) } }
  } catch (e) {
    return { status: 200, json: { ok: false, error: e.message } }
  }
}
