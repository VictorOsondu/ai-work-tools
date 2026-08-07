/**
 * Image metadata page — trust reveal, then lossless removal.
 *
 * Flow: pick/drop one file → validate by MAGIC BYTES (never extension or
 * MIME) → show what the metadata reveals (exifr for JPEG/PNG; chunk presence
 * for WebP, which exifr cannot parse) → strip on demand via the shared
 * dispatcher → offer the cleaned bytes as a download.
 *
 * Everything rendered from the file goes through textContent — file-derived
 * values are untrusted.
 */
import exifr from 'exifr'
import { initPage } from '../../shared/page'
import { el, wireFileDrop } from '../../shared/dom'
import { detectFormat, stripImage, type ImageFormat } from './strip/index'
import { webpChunkTypes } from './strip/webp'
import '../../shared/tokens.css'
import '../../shared/base.css'
import './style.css'

initPage({ live: 'https://tools.aitutorium.com/image-metadata/' })

const dropZone = document.querySelector<HTMLElement>('#im-drop')!
const pickBtn = document.querySelector<HTMLButtonElement>('#im-pick')!
const fileInput = document.querySelector<HTMLInputElement>('#im-file')!
const errorLine = document.querySelector<HTMLElement>('#im-error')!
const revealSection = document.querySelector<HTMLElement>('#im-reveal-section')!
const cards = document.querySelector<HTMLElement>('#im-cards')!
const actionsSection = document.querySelector<HTMLElement>('#im-actions-section')!
const stripKeepBtn = document.querySelector<HTMLButtonElement>('#im-strip-keep')!
const stripAllBtn = document.querySelector<HTMLButtonElement>('#im-strip-all')!
const resultSection = document.querySelector<HTMLElement>('#im-result-section')!
const resultTitle = document.querySelector<HTMLElement>('#im-result-title')!
const resultPanel = document.querySelector<HTMLElement>('#im-result')!
const status = document.querySelector<HTMLElement>('#im-status')!

/* ---- State ---------------------------------------------------------------- */

interface Loaded {
  name: string
  bytes: Uint8Array
  format: ImageFormat
}

let loaded: Loaded | null = null
let objectUrl: string | null = null
let loadSeq = 0 // guards against a slow async load finishing after a newer one

const EXT: Record<ImageFormat, string> = { jpeg: 'jpg', png: 'png', webp: 'webp' }
const MIME: Record<ImageFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

/* ---- Reveal helpers -------------------------------------------------------- */

/** Render a metadata value as display text; null when there is nothing to show. */
function displayValue(v: unknown): string | null {
  if (v === null || v === undefined) return null
  if (v instanceof Date) {
    return Number.isNaN(v.getTime())
      ? null
      : v.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
  }
  if (Array.isArray(v)) {
    const parts = v.map((x) => displayValue(x)).filter((s): s is string => s !== null)
    return parts.length ? parts.join(', ') : null
  }
  if (typeof v === 'object') return null // nested structures aren't worth rendering
  const s = String(v).trim()
  return s || null
}

interface Row {
  label: string
  value: string
  link?: { href: string; text: string }
}

/** One reveal card; returns null when the group has no rows (hidden). */
function revealCard(heading: string, rows: Row[]): HTMLElement | null {
  if (rows.length === 0) return null
  const card = el('div', 'card card-static im-reveal-card')
  card.append(el('h3', 'im-card-title', heading))
  const dl = el('dl', 'im-card-rows')
  for (const row of rows) {
    dl.append(el('dt', 'im-card-label', row.label))
    const dd = el('dd', 'im-card-value', row.value)
    if (row.link) {
      const a = el('a', 'im-map-link', row.link.text)
      a.href = row.link.href
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      dd.append(' ', a)
    }
    dl.append(dd)
  }
  card.append(dl)
  return card
}

function pushRow(rows: Row[], label: string, value: unknown): void {
  const text = displayValue(value)
  if (text !== null) rows.push({ label, value: text })
}

/** Reveal cards for formats exifr can parse (JPEG, PNG). */
async function revealWithExifr(file: File): Promise<HTMLElement[]> {
  let meta: Record<string, unknown> = {}
  try {
    meta =
      ((await exifr.parse(file, { gps: true, tiff: true, xmp: true, iptc: true, icc: false })) as
        | Record<string, unknown>
        | undefined) ?? {}
  } catch {
    meta = {} // unparseable metadata — fall through to "nothing found"
  }

  const out: HTMLElement[] = []

  const location: Row[] = []
  if (typeof meta.latitude === 'number' && typeof meta.longitude === 'number') {
    const lat = meta.latitude.toFixed(4)
    const lon = meta.longitude.toFixed(4)
    location.push({
      label: 'GPS position',
      value: `${lat}, ${lon}`,
      link: { href: `https://www.google.com/maps?q=${lat},${lon}`, text: 'View on map' },
    })
  }

  const device: Row[] = []
  pushRow(device, 'Make', meta.Make)
  pushRow(device, 'Model', meta.Model)
  pushRow(device, 'Lens', meta.LensModel)
  pushRow(device, 'Software', meta.Software)

  const times: Row[] = []
  pushRow(times, 'Taken', meta.DateTimeOriginal)
  pushRow(times, 'Created', meta.CreateDate)
  pushRow(times, 'Modified', meta.ModifyDate)

  const other: Row[] = []
  pushRow(other, 'Artist', meta.Artist)
  pushRow(other, 'Copyright', meta.Copyright)
  pushRow(other, 'Description', meta.ImageDescription)
  pushRow(other, 'Creator (XMP)', meta.creator)

  for (const card of [
    revealCard('📍 Location', location),
    revealCard('📷 Device', device),
    revealCard('🕐 Timestamps', times),
    revealCard('Other', other),
  ]) {
    if (card) out.push(card)
  }
  return out
}

/** Chunk fourccs that are image data/structure, not metadata. */
const WEBP_STRUCTURAL = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF'])

/**
 * Reveal for WebP: exifr cannot parse WebP containers, so report chunk
 * PRESENCE instead, by walking the container with the strip lib's
 * webpChunkTypes(). The reveal must not understate: EXIF/XMP/ICCP, any
 * vendor chunk AND trailer bytes beyond the declared RIFF size all surface.
 */
function revealWebpChunks(bytes: Uint8Array): HTMLElement[] {
  let types: string[] = []
  try {
    types = webpChunkTypes(bytes)
  } catch {
    return [] // corrupt container — the strip buttons will surface the error
  }

  const labels: string[] = []
  const seen = new Set<string>()
  for (const t of types) {
    if (WEBP_STRUCTURAL.has(t) || seen.has(t)) continue
    seen.add(t)
    if (t === 'EXIF') labels.push('EXIF')
    else if (t === 'XMP ') labels.push('XMP')
    else if (t === 'ICCP') labels.push('colour profile (ICCP)')
    else labels.push(`${t.trim()} (vendor data)`)
  }

  // Trailer: bytes appended beyond the declared RIFF size (e.g. an embedded
  // Motion-Photo-style video) never appear as chunks — check the header.
  const riffSize = (bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24)) >>> 0
  const hasTrailer = 8 + riffSize < bytes.length

  if (labels.length === 0 && !hasTrailer) return []
  const card = el('div', 'card card-static im-reveal-card')
  card.append(el('h3', 'im-card-title', 'Metadata chunks'))
  if (labels.length > 0) {
    const listText =
      labels.length === 1
        ? labels[0]
        : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
    card.append(
      el(
        'p',
        'im-card-note',
        `This WebP contains ${listText} metadata chunks. Their contents can't be previewed here, but they are removed the same way.`,
      ),
    )
  }
  if (hasTrailer) {
    card.append(
      el(
        'p',
        'im-card-note',
        'Extra data after the image (e.g. an embedded video) — will be removed.',
      ),
    )
  }
  return [card]
}

/* ---- File handling --------------------------------------------------------- */

function resetOutput(): void {
  errorLine.hidden = true
  errorLine.textContent = ''
  revealSection.hidden = true
  cards.textContent = ''
  actionsSection.hidden = true
  resultSection.hidden = true
  resultPanel.textContent = ''
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl)
    objectUrl = null
  }
}

function showError(message: string, announcement: string): void {
  errorLine.textContent = message
  errorLine.hidden = false
  status.textContent = announcement
}

const UNSUPPORTED_MESSAGE =
  "HEIC and other formats aren't supported yet — JPEG, PNG and WebP only. Nothing was uploaded — the check happened on your device."

async function handleFile(file: File): Promise<void> {
  const seq = ++loadSeq
  resetOutput()
  loaded = null

  try {
    // Cheap magic-byte pre-check on the first 16 bytes, so an oversized
    // non-image (a video, say) is rejected without reading the whole file.
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
    if (seq !== loadSeq) return // a newer file superseded this load
    if (!detectFormat(head)) {
      showError(UNSUPPORTED_MESSAGE, 'File not supported')
      return
    }

    const bytes = new Uint8Array(await file.arrayBuffer())
    if (seq !== loadSeq) return
    const format = detectFormat(bytes)
    if (!format) {
      // The file changed between the two reads — treat as unsupported.
      showError(UNSUPPORTED_MESSAGE, 'File not supported')
      return
    }

    const revealCards =
      format === 'webp' ? revealWebpChunks(bytes) : await revealWithExifr(file)
    if (seq !== loadSeq) return

    loaded = { name: file.name, bytes, format }

    if (revealCards.length === 0) {
      cards.append(
        el(
          'p',
          'im-none-found',
          'No obvious metadata found — some may still hide in vendor chunks; Remove anyway to be certain.',
        ),
      )
    } else {
      cards.append(...revealCards)
    }

    revealSection.hidden = false
    actionsSection.hidden = false
    status.textContent = `Image loaded: ${file.name}`
  } catch {
    if (seq !== loadSeq) return
    showError(
      "This file couldn't be read — it may have moved or changed since you selected it. Nothing was uploaded. Please try again.",
      'File could not be read',
    )
  }
}

/* ---- Strip + result -------------------------------------------------------- */

function stripAndShow(keepDisplay: boolean): void {
  if (!loaded) return
  resultPanel.textContent = ''
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl)
    objectUrl = null
  }

  let result
  try {
    result = stripImage(loaded.bytes, { keepDisplay })
  } catch {
    resultPanel.append(
      el(
        'p',
        'im-result-error',
        "This file couldn't be processed — it may be corrupt or truncated. Nothing was changed and nothing was uploaded.",
      ),
    )
    resultSection.hidden = false
    resultTitle.focus()
    status.textContent = 'File could not be processed'
    return
  }

  const removedText = result.removed.length
    ? result.removed.join(', ')
    : 'nothing — no metadata was found'
  const keptText = result.kept.length
    ? result.kept.join(', ')
    : 'nothing beyond the image itself'

  const removedLine = el('p', 'im-result-line')
  removedLine.append(el('strong', undefined, 'Removed:'), ` ${removedText}`)
  const keptLine = el('p', 'im-result-line')
  keptLine.append(el('strong', undefined, 'Kept:'), ` ${keptText}`)
  resultPanel.append(removedLine, keptLine)

  if (loaded.format !== 'jpeg') {
    resultPanel.append(
      el(
        'p',
        'im-result-note',
        'For PNG and WebP, any orientation metadata is dropped along with the EXIF that carries it — most images bake rotation into the pixels, so this rarely changes anything.',
      ),
    )
  }

  const blob = new Blob([result.bytes], { type: MIME[result.format] })
  objectUrl = URL.createObjectURL(blob)
  const basename = loaded.name.replace(/\.[^.]+$/, '') || 'image'
  const link = el('a', 'btn-primary im-download', 'Download cleaned image')
  link.href = objectUrl
  link.download = `${basename}-clean.${EXT[result.format]}`
  resultPanel.append(link)

  resultSection.hidden = false
  resultTitle.focus() // move keyboard/AT users to the freshly written report
  status.textContent = 'Metadata removed — download ready'
}

/* ---- Wiring ----------------------------------------------------------------- */

pickBtn.addEventListener('click', () => fileInput.click())

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  if (file) void handleFile(file)
  fileInput.value = '' // re-selecting the same file must fire change again
})

wireFileDrop(dropZone, (file) => void handleFile(file))

stripKeepBtn.addEventListener('click', () => stripAndShow(true))
stripAllBtn.addEventListener('click', () => stripAndShow(false))

/* ---- Collapsibles: static, author-written HTML only ------------------------ */

/*
 * The explanatory copy, the collapsibles and the FAQ live in
 * image-metadata/index.html as static HTML — not injected here — so crawlers
 * that never run this module can still read them. Nothing to render.
 */
