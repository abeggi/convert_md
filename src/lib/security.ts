// Utilità di sicurezza condivise da anteprima e generatore DOCX.

export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const ALLOWED_EXTENSIONS = ['.md', '.markdown']

const SAFE_LINK_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:'])

/**
 * Restituisce l'URL pulito se è un link sicuro, altrimenti null.
 * Ammessi: http, https, mailto, tel, ancore (#x) e percorsi relativi.
 * Bloccati: javascript:, data:, vbscript:, file: e ogni altro schema.
 */
export function safeLinkUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  // Rimuove caratteri di controllo/spazi che i browser ignorano negli schemi ("java\tscript:")
  // eslint-disable-next-line no-control-regex
  const url = raw.replace(/[\u0000-\u0020\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g, '')
  if (!url) return null
  if (url.startsWith('#')) return url
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*:)/.exec(url)
  if (!m) {
    // Nessuno schema: percorso relativo. Scarta "//host" (protocol-relative).
    return url.startsWith('//') ? null : url
  }
  return SAFE_LINK_SCHEMES.has(m[1].toLowerCase()) ? url : null
}

const DATA_IMAGE_RE = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i

/** Le immagini ammesse sono solo quelle incorporate (data URI raster). */
export function isEmbeddedImage(src: string | null | undefined): boolean {
  return !!src && DATA_IMAGE_RE.test(src.trim())
}

export type FileCheck = { ok: true } | { ok: false; error: string }

export function validateFileMeta(file: { name: string; size: number }): FileCheck {
  const lower = file.name.toLowerCase()
  if (!ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return { ok: false, error: 'Formato non supportato: servono file .md o .markdown.' }
  }
  if (file.size > MAX_FILE_BYTES) {
    const mb = (Math.ceil((file.size / 1024 / 1024) * 10) / 10).toFixed(1).replace('.', ',')
    return { ok: false, error: `Il file pesa ${mb} MB: il limite è 10 MB.` }
  }
  return { ok: true }
}

/** Nome base del file senza estensione e senza caratteri non ammessi nei nomi file. */
export function baseName(fileName: string): string {
  const stripped = fileName.replace(/\.(md|markdown)$/i, '')
  // eslint-disable-next-line no-control-regex
  const clean = stripped.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/^\.+/, '')
  return clean.slice(0, 120) || 'documento'
}
