/**
 * Scrub-personal-data page — detect, substitute, and restore the reply.
 *
 * User text reaches the DOM exclusively via textContent — never innerHTML.
 * The placeholder↔value mapping lives in this module only: it is never
 * persisted, never sent anywhere, and dies with the tab.
 */
import { initPage } from '../../shared/page'
import { el, wireCopyButton } from '../../shared/dom'
import { RULES, scrub, restore, type ScrubMode } from './scrub'
import '../../shared/tokens.css'
import '../../shared/base.css'
import './style.css'

initPage({ live: 'https://tools.aitutorium.com/pii-scrubber/' })

const input = document.querySelector<HTMLTextAreaElement>('#ps-input')!
const foundPanel = document.querySelector<HTMLElement>('#ps-found')!
const rulesPanel = document.querySelector<HTMLElement>('#ps-rules')!
const output = document.querySelector<HTMLElement>('#ps-output')!
const copyBtn = document.querySelector<HTMLButtonElement>('#ps-copy')!
const copyStatus = document.querySelector<HTMLElement>('#ps-copy-status')!
const reply = document.querySelector<HTMLTextAreaElement>('#ps-reply')!
const restored = document.querySelector<HTMLElement>('#ps-restored')!
const restoreNote = document.querySelector<HTMLElement>('#ps-restore-note')!
const copyRestoredBtn = document.querySelector<HTMLButtonElement>('#ps-copy-restored')!
const restoreStatus = document.querySelector<HTMLElement>('#ps-restore-status')!
const status = document.querySelector<HTMLElement>('#ps-status')!

const DEBOUNCE_MS = 150

const disabled = new Set<string>()
/** placeholder → original value, for this tab only. */
let mapping = new Map<string, string>()

/* ---- Rule toggles -------------------------------------------------------- */

const CONFIDENCE_LABEL = {
  validated: 'checksum-verified',
  high: 'high confidence',
  medium: 'medium confidence',
} as const

for (const rule of RULES) {
  const row = el('label', 'ps-rule')

  const box = document.createElement('input')
  box.type = 'checkbox'
  box.checked = true
  box.addEventListener('change', () => {
    if (box.checked) disabled.delete(rule.id)
    else disabled.add(rule.id)
    render()
  })

  const body = el('span', 'ps-rule-body')
  const name = el('span', 'ps-rule-name', rule.label)
  const badge = el('span', `ps-rule-badge ps-conf-${rule.confidence}`, CONFIDENCE_LABEL[rule.confidence])
  const description = el('span', 'ps-rule-description', rule.description)

  const head = el('span', 'ps-rule-head')
  head.append(name, badge)
  body.append(head, description)
  row.append(box, body)
  rulesPanel.append(row)
}

/* ---- Rendering ----------------------------------------------------------- */

function currentMode(): ScrubMode {
  const checked = document.querySelector<HTMLInputElement>('input[name="ps-mode"]:checked')
  return checked?.value === 'remove' ? 'remove' : 'placeholder'
}

function renderFound(counts: Record<string, number>, total: number, hasText: boolean): void {
  foundPanel.textContent = ''

  if (!hasText) {
    foundPanel.append(el('p', 'ps-placeholder', 'Findings appear here as soon as you paste something.'))
    return
  }

  if (total === 0) {
    foundPanel.append(
      el('p', 'ps-none', 'Nothing matched.'),
      el(
        'p',
        'ps-none-caveat',
        'That is not proof there is nothing personal left — the rules cannot know that a project code or a job title identifies somebody. Read it through yourself.',
      ),
    )
    return
  }

  const list = el('ul', 'ps-found-list')
  for (const [category, count] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    const item = el('li', 'ps-found-item')
    const label = el('span', 'ps-found-category', category.replaceAll('_', ' ').toLowerCase())
    const number = el('span', 'ps-found-count')
    number.textContent = count === 1 ? '1 distinct value' : `${count} distinct values`
    item.append(label, number)
    list.append(item)
  }
  foundPanel.append(list)

  const note = el('p', 'ps-found-note')
  note.textContent =
    'Values, not occurrences: the same email mentioned five times counts once and gets one placeholder.'
  foundPanel.append(note)
}

function renderRestore(): void {
  const text = reply.value
  restored.textContent = text.length === 0 ? '' : restore(text, mapping)
  copyRestoredBtn.disabled = text.length === 0

  if (mapping.size === 0) {
    restoreNote.textContent =
      'Nothing to restore yet — scrub some text above, using placeholders, and the mapping will be held here while this tab is open.'
    return
  }
  restoreNote.textContent =
    mapping.size === 1
      ? '1 placeholder is held in this page, in memory only. It is gone if you reload.'
      : `${mapping.size} placeholders are held in this page, in memory only. They are gone if you reload.`
}

function render(): void {
  const text = input.value
  const hasText = text.length > 0
  const mode = currentMode()
  const result = scrub(text, mode, [...disabled])

  mapping = result.mapping
  output.textContent = result.text
  copyBtn.disabled = !hasText

  const total = Object.values(result.counts).reduce((sum, n) => sum + n, 0)
  renderFound(result.counts, total, hasText)
  renderRestore()

  status.textContent = hasText
    ? `${total} distinct value${total === 1 ? '' : 's'} replaced.`
    : ''
}

let debounceTimer: ReturnType<typeof setTimeout> | undefined
input.addEventListener('input', () => {
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(render, DEBOUNCE_MS)
})
reply.addEventListener('input', () => {
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(renderRestore, DEBOUNCE_MS)
})
for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="ps-mode"]')) {
  radio.addEventListener('change', () => {
    clearTimeout(debounceTimer)
    render()
  })
}

wireCopyButton(
  copyBtn,
  copyStatus,
  () => scrub(input.value, currentMode(), [...disabled]).text,
  'Copy failed — select the scrubbed text and copy it manually',
)
wireCopyButton(
  copyRestoredBtn,
  restoreStatus,
  () => restore(reply.value, mapping),
  'Copy failed — select the restored text and copy it manually',
)

render()
