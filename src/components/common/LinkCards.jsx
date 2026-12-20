import { useEffect, useState } from 'react'
import { driveDocType } from '../../lib/chat'
import { driveFileTitle } from '../../lib/googleDrive'
import { fetchLinkPreview } from '../../lib/linkPreview'
import { auth } from '../../firebase'

// Enlaces dentro de un texto: se pueden tocar y, si son de Google (Docs, Hojas, Presentaciones,
// Drive), se muestran como una tarjeta limpia en vez de la dirección larga.

// Texto → trozos: texto normal, [etiqueta](dirección) y direcciones sueltas.
export function splitRich(text = '') {
  const parts = []
  const re = /\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)|https?:\/\/[^\s]+/g
  let last = 0
  let m
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push({ type: 'text', value: text.slice(last, m.index) })
    if (m[2]) parts.push({ type: 'link', value: m[2], label: m[1] })
    else parts.push({ type: 'link', value: m[0] })
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push({ type: 'text', value: text.slice(last) })
  return parts
}

export const trimUrl = (u) => u.replace(/[).,;:!?]+$/, '')
export const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }
const isGoogleDoc = (url) => /(docs|drive|sheets|slides)\.google\.com/.test(url)

const KIND = {
  Documento: { icon: '📄', name: 'Documento de Google' },
  'Hoja de cálculo': { icon: '📊', name: 'Hoja de cálculo de Google' },
  Presentación: { icon: '📽️', name: 'Presentación de Google' },
  Carpeta: { icon: '📁', name: 'Carpeta de Google Drive' },
  Archivo: { icon: '📎', name: 'Archivo de Google Drive' },
}

export function LinkCard({ url }) {
  const google = isGoogleDoc(url)
  const k = google ? KIND[driveDocType(url)] : { icon: '🔗', name: hostOf(url) }
  const [title, setTitle] = useState(null)
  useEffect(() => {
    let alive = true
    if (google) driveFileTitle(auth?.currentUser?.uid, url).then((t) => alive && t && setTitle(t))
    return () => { alive = false }
  }, [url, google])
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="mt-1.5 flex w-full max-w-[380px] items-center gap-3 rounded-2xl bg-white/[0.06] px-3.5 py-3 transition-colors hover:bg-white/[0.1] active:bg-white/[0.12]">
      <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-[#2C2C2E] text-[20px]" aria-hidden="true">{k.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-[#F5F5F5]">{title || k.name}</span>
        <span className="block truncate text-[12px] text-[#8E8E93]">{google ? (title ? `${k.name} · toca para abrirlo` : 'Toca para abrirlo') : url.replace(/^https?:\/\/(www\.)?/, '')}</span>
      </span>
      <span className="flex-shrink-0 text-[#8E8E93]">↗</span>
    </a>
  )
}

// Vista previa (título, descripción, imagen) de un enlace que no es de Google.
// No pinta nada hasta que el servidor responde; sin respuesta queda solo el enlace en el texto.
export function PreviewCard({ url }) {
  const [p, setP] = useState(null)
  useEffect(() => {
    let alive = true
    fetchLinkPreview(url).then((d) => alive && setP(d))
    return () => { alive = false }
  }, [url])
  if (!p || (!p.title && !p.image)) return null
  return (
    <a href={p.url || url} target="_blank" rel="noopener noreferrer" className="mt-1.5 flex w-full max-w-[380px] overflow-hidden rounded-2xl bg-white/[0.06] text-left transition-colors hover:bg-white/[0.1]">
      {p.image && <img decoding="async" src={p.image} alt="" loading="lazy" className="h-[76px] w-[76px] flex-shrink-0 object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} />}
      <span className="min-w-0 px-3 py-2.5">
        <span className="block truncate text-[11.5px] text-[#8E8E93]">{p.site || p.host}</span>
        {p.title && <span className="line-clamp-2 text-[13.5px] font-medium leading-snug text-[#F0F0F0]">{p.title}</span>}
        {p.description && <span className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-[#9A9A9A]">{p.description}</span>}
      </span>
    </a>
  )
}

// Texto con enlaces tocables (en línea) y, debajo, una tarjeta por cada enlace de Google.
// `renderText(str)` pinta los trozos de texto normal (por ejemplo, con @menciones resaltadas).
export function TextWithLinks({ text, renderText = (t) => t, cards = true }) {
  const parts = splitRich(text || '')
  const links = parts.filter((p) => p.type === 'link').map((p) => trimUrl(p.value))
  const onlyLink = parts.every((p) => p.type === 'link' || !p.value.trim())
  const cardUrls = cards ? links.filter(isGoogleDoc) : []
  const previewUrl = cards ? links.find((u) => !isGoogleDoc(u)) : null
  return (
    <>
      {!(onlyLink && cardUrls.length === links.length && links.length > 0) && parts.map((p, i) => {
        if (p.type === 'text') return <span key={i}>{renderText(p.value)}</span>
        const url = trimUrl(p.value)
        const tail = p.value.slice(url.length)
        if (cardUrls.includes(url)) return null
        return <span key={i}><a href={url} target="_blank" rel="noopener noreferrer" className="text-[#F4EEE2] underline decoration-white/30 underline-offset-2 hover:decoration-white/70">{p.label || hostOf(url)}</a>{tail}</span>
      })}
      {cardUrls.map((u, i) => <LinkCard key={`${u}${i}`} url={u} />)}
      {previewUrl && <PreviewCard url={previewUrl} />}
    </>
  )
}

// Todas las direcciones de un texto como tarjetas tocables (para campos que se editan, como la descripción).
export function LinkCardsOf({ text }) {
  const urls = [...new Set(splitRich(text || '').filter((p) => p.type === 'link').map((p) => trimUrl(p.value)))]
  if (!urls.length) return null
  return <div className="mt-2 flex flex-col">{urls.map((u) => <LinkCard key={u} url={u} />)}</div>
}
