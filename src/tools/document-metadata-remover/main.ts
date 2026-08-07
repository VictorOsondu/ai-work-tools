/**
 * Document metadata page — reveal what an Office file says about its author,
 * then repack it without those parts.
 *
 * Everything derived from the file reaches the DOM via textContent: field
 * values are somebody else's data and are never trusted as markup.
 */
import { initPage } from '../../shared/page'
import { el, wireFileDrop } from '../../shared/dom'
import { inspectOffice, stripOffice, type OfficeInspection } from './strip/office'
import '../../shared/tokens.css'
import '../../shared/base.css'
import './style.css'

initPage({ live: 'https://tools.aitutorium.com/document-metadata/' })

const dropZone = document.querySelector<HTMLElement>('#dm-drop')!
const pickBtn = document.querySelector<HTMLButtonElement>('#dm-pick')!
const fileInput = document.querySelector<HTMLInputElement>('#dm-file')!
const errorLine = document.querySelector<HTMLElement>('#dm-error')!
const revealSection = document.querySelector<HTMLElement>('#dm-reveal-section')!
const fieldsPanel = document.querySelector<HTMLElement>('#dm-fields')!
const actionsSection = document.querySelector<HTMLElement>('#dm-actions-section')!
const stripBtn = document.querySelector<HTMLButtonElement>('#dm-strip')!
const resultSection = document.querySelector<HTMLElement>('#dm-result-section')!
const resultTitle = document.querySelector<HTMLElement>('#dm-result-title')!
const resultPanel = document.querySelector<HTMLElement>('#dm-result')!
const status = document.querySelector<HTMLElement>('#dm-status')!

const MAX_BYTES = 25 * 1024 * 1024

const MIME: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

interface Loaded {
  name: string
  bytes: Uint8Array
  inspection: OfficeInspection
}

let loaded: Loaded | undefined
let objectUrl: string | undefined

function fail(message: string): void {
  errorLine.textContent = message
  errorLine.hidden = false
  revealSection.hidden = true
  actionsSection.hidden = true
  resultSection.hidden = true
  loaded = undefined
}

function clearError(): void {
  errorLine.hidden = true
  errorLine.textContent = ''
}

function renderFields(inspection: OfficeInspection, name: string): void {
  fieldsPanel.textContent = ''

  const summary = el('p', 'dm-summary')
  summary.textContent =
    inspection.fields.length === 0
      ? `${name} carries no document properties — there is nothing here to remove.`
      : `${name} carries ${inspection.fields.length} propert${inspection.fields.length === 1 ? 'y' : 'ies'}.`
  fieldsPanel.append(summary)

  if (inspection.fields.length === 0) return

  const list = el('dl', 'dm-field-list')
  for (const field of inspection.fields) {
    const term = el('dt', 'dm-field-label', field.label)
    const value = el('dd', 'dm-field-value')
    // File-derived: text only, never markup.
    value.textContent = field.value
    list.append(term, value)
  }
  fieldsPanel.append(list)
}

async function load(file: File): Promise<void> {
  clearError()
  resultSection.hidden = true

  if (file.size > MAX_BYTES) {
    fail('That file is larger than 25 MB. This runs in a browser tab, so very large files are out of scope.')
    return
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  let inspection: OfficeInspection
  try {
    inspection = inspectOffice(bytes)
  } catch {
    fail(
      'That does not look like a Word, Excel or PowerPoint file. Older .doc and .xls files use a different format — save as .docx first.',
    )
    return
  }

  loaded = { name: file.name, bytes, inspection }
  renderFields(inspection, file.name)
  revealSection.hidden = false
  actionsSection.hidden = inspection.parts.length === 0
  status.textContent =
    inspection.fields.length === 0
      ? 'No document properties found.'
      : `${inspection.fields.length} properties found.`
}

function strip(): void {
  if (!loaded) return

  const { bytes, removed } = stripOffice(loaded.bytes)
  const extension = loaded.name.split('.').pop()?.toLowerCase() ?? 'docx'
  const basename = loaded.name.replace(/\.[^.]+$/, '')

  if (objectUrl) URL.revokeObjectURL(objectUrl)
  const blob = new Blob([bytes as BlobPart], { type: MIME[extension] ?? 'application/zip' })
  objectUrl = URL.createObjectURL(blob)

  resultPanel.textContent = ''

  const line = el('p', 'dm-result-line')
  line.textContent =
    removed.length === 0
      ? 'Nothing to remove — this file had no document properties.'
      : `Removed ${removed.length} metadata part${removed.length === 1 ? '' : 's'}: ${removed.join(', ')}.`

  const kept = el('p', 'dm-result-kept')
  kept.textContent =
    'Everything else is repacked untouched. Tracked changes, comments and names written into the text are content, not metadata, and are still there.'

  const link = el('a', 'btn-primary dm-download', 'Download cleaned document')
  link.href = objectUrl
  link.download = `${basename}-clean.${extension}`

  resultPanel.append(line, kept, link)
  resultSection.hidden = false
  status.textContent = 'Metadata removed — download ready'
  resultTitle.focus()
}

pickBtn.addEventListener('click', () => fileInput.click())
fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  if (file) void load(file)
})
wireFileDrop(dropZone, (file) => void load(file))
stripBtn.addEventListener('click', strip)
