// Pegado inteligente en campos de texto sencillos.

// Si copiaste una dirección web y pegas sobre texto seleccionado, el texto se convierte en
// enlace con la forma [texto](dirección) — como en Notion o Slack. Devuelve true si lo manejó.
export function pasteLinkOverSelection(e) {
  const el = e.target
  if (!el || typeof el.selectionStart !== 'number' || el.selectionStart === el.selectionEnd) return false
  const pasted = (e.clipboardData?.getData('text/plain') || '').trim()
  if (!/^https?:\/\/[^\s]+$/.test(pasted)) return false
  const selected = el.value.slice(el.selectionStart, el.selectionEnd)
  if (!selected.trim() || /[\[\]]/.test(selected)) return false
  e.preventDefault()
  el.setRangeText(`[${selected}](${pasted})`, el.selectionStart, el.selectionEnd, 'end')
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return true
}

// Imágenes que vienen en el portapapeles (capturas de pantalla, fotos copiadas).
export function imagesFromPaste(e) {
  const files = [...(e.clipboardData?.items || [])]
    .filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
    .map((i) => i.getAsFile())
    .filter(Boolean)
  const stamp = new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }).replace(':', '.')
  return files.map((f, i) => (/^image\.\w+$/i.test(f.name) ? new File([f], `Captura ${stamp}${files.length > 1 ? ` ${i + 1}` : ''}.png`, { type: f.type }) : f))
}
