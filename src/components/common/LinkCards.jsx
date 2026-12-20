import { splitLinks, driveDocType } from '../../lib/chat'

// Enlaces dentro de un texto: se pueden tocar y, si son de Google (Docs, Hojas, Presentaciones,
// Drive), se muestran como una tarjeta limpia en vez de la dirección larga.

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
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="mt-1.5 flex w-full max-w-[380px] items-center gap-3 rounded-2xl bg-white/[0.06] px-3.5 py-3 transition-colors hover:bg-white/[0.1] active:bg-white/[0.12]">
      <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-[#2C2C2E] text-[20px]" aria-hidden="true">{k.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-[#F5F5F5]">{k.name}</span>
        <span className="block truncate text-[12px] text-[#8E8E93]">{google ? 'Toca para abrirlo' : url.replace(/^https?:\/\/(www\.)?/, '')}</span>
      </span>
      <span className="flex-shrink-0 text-[#8E8E93]">↗</span>
    </a>
  )
}

// Texto con enlaces tocables (en línea) y, debajo, una tarjeta por cada enlace de Google.
// `renderText(str)` pinta los trozos de texto normal (por ejemplo, con @menciones resaltadas).
export function TextWithLinks({ text, renderText = (t) => t, cards = true }) {
  const parts = splitLinks(text || '')
  const links = parts.filter((p) => p.type === 'link').map((p) => trimUrl(p.value))
  const onlyLink = parts.every((p) => p.type === 'link' || !p.value.trim())
  const cardUrls = cards ? links.filter(isGoogleDoc) : []
  return (
    <>
      {!(onlyLink && cardUrls.length === links.length && links.length > 0) && parts.map((p, i) => {
        if (p.type === 'text') return <span key={i}>{renderText(p.value)}</span>
        const url = trimUrl(p.value)
        const tail = p.value.slice(url.length)
        if (cardUrls.includes(url)) return null
        return <span key={i}><a href={url} target="_blank" rel="noopener noreferrer" className="text-[#F4EEE2] underline decoration-white/30 underline-offset-2 hover:decoration-white/70">{hostOf(url)}</a>{tail}</span>
      })}
      {cardUrls.map((u, i) => <LinkCard key={`${u}${i}`} url={u} />)}
    </>
  )
}

// Todas las direcciones de un texto como tarjetas tocables (para campos que se editan, como la descripción).
export function LinkCardsOf({ text }) {
  const urls = [...new Set(splitLinks(text || '').filter((p) => p.type === 'link').map((p) => trimUrl(p.value)))]
  if (!urls.length) return null
  return <div className="mt-2 flex flex-col">{urls.map((u) => <LinkCard key={u} url={u} />)}</div>
}
