/**
 * Text inspector page — what is hiding in a piece of text, and a cleaned copy.
 *
 * User text reaches the DOM exclusively via textContent — never innerHTML.
 * That matters more here than anywhere else on the site: the input is,
 * by design, text somebody else may have crafted.
 */
import { initPage } from '../../shared/page'
import { el, wireCopyButton } from '../../shared/dom'
import { inspectText, cleanText, type Finding, type Inspection } from './inspect-text'
import '../../shared/tokens.css'
import '../../shared/base.css'
import './style.css'

initPage({ live: 'https://tools.aitutorium.com/text-inspector/' })

const input = document.querySelector<HTMLTextAreaElement>('#ti-input')!
const findingsPanel = document.querySelector<HTMLElement>('#ti-findings')!
const output = document.querySelector<HTMLElement>('#ti-output')!
const smartToggle = document.querySelector<HTMLInputElement>('#ti-smart')!
const copyBtn = document.querySelector<HTMLButtonElement>('#ti-copy')!
const copyStatus = document.querySelector<HTMLElement>('#ti-copy-status')!
const status = document.querySelector<HTMLElement>('#ti-status')!

const DEBOUNCE_MS = 120

/** Codepoint in the conventional U+XXXX form. */
function codepointLabel(code: number): string {
  return `U+${code.toString(16).toUpperCase().padStart(4, '0')}`
}

function placeholder(text: string): HTMLElement {
  return el('p', 'ti-placeholder', text)
}

function findingExamples(findings: Finding[], name: string): string {
  const lines = [
    ...new Set(findings.filter((f) => f.name === name).map((f) => f.line)),
  ].slice(0, 6)
  const suffix = lines.length === 6 ? '…' : ''
  return lines.length === 1 ? `line ${lines[0]}` : `lines ${lines.join(', ')}${suffix}`
}

function renderFindings(inspection: Inspection, hasText: boolean): void {
  findingsPanel.textContent = ''

  if (!hasText) {
    findingsPanel.append(placeholder('Findings appear here as soon as you paste something.'))
    return
  }

  if (inspection.clean) {
    const clean = el('p', 'ti-clean')
    clean.textContent =
      'Nothing found — no invisible characters, and no phrasing that looks aimed at an assistant.'
    const caveat = el('p', 'ti-clean-caveat')
    caveat.textContent =
      'That is not proof the text is safe: it means none of the things this tool looks for are present.'
    findingsPanel.append(clean, caveat)
    return
  }

  const list = el('ul', 'ti-list')
  for (const item of inspection.summary) {
    const row = el('li', `ti-item ti-sev-${item.severity}`)

    const head = el('div', 'ti-item-head')
    const name = el('span', 'ti-item-name', item.name)
    const count = el('span', 'ti-item-count')
    count.textContent = item.count === 1 ? '1 found' : `${item.count} found`
    head.append(name, count)

    const why = el('p', 'ti-item-why', item.why)

    const where = el('p', 'ti-item-where')
    if (item.kind === 'injection-phrase') {
      const matches = [
        ...new Set(
          inspection.findings.filter((f) => f.name === item.name).map((f) => f.text ?? ''),
        ),
      ].slice(0, 3)
      // Matched phrases are somebody else's text: textContent only.
      where.textContent = `${findingExamples(inspection.findings, item.name)} — “${matches.join('”, “')}”`
    } else {
      const codes = [
        ...new Set(
          inspection.findings
            .filter((f) => f.name === item.name && f.codepoint !== undefined)
            .map((f) => codepointLabel(f.codepoint!)),
        ),
      ]
      where.textContent = `${codes.join(', ')} — ${findingExamples(inspection.findings, item.name)}`
    }

    row.append(head, why, where)
    list.append(row)
  }
  findingsPanel.append(list)
}

function render(): void {
  const text = input.value
  const hasText = text.length > 0
  const inspection = inspectText(text)

  renderFindings(inspection, hasText)

  const cleaned = cleanText(text, { smartPunctuation: smartToggle.checked })
  output.textContent = cleaned
  copyBtn.disabled = !hasText

  if (!hasText) {
    status.textContent = ''
    return
  }
  const removed = text.length - cleaned.length
  status.textContent = inspection.clean
    ? 'No findings.'
    : `${inspection.findings.length} finding${inspection.findings.length === 1 ? '' : 's'}, ${removed} character${removed === 1 ? '' : 's'} removed.`
}

let debounceTimer: ReturnType<typeof setTimeout> | undefined
input.addEventListener('input', () => {
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(render, DEBOUNCE_MS)
})
smartToggle.addEventListener('change', () => {
  clearTimeout(debounceTimer)
  render()
})

wireCopyButton(
  copyBtn,
  copyStatus,
  () => cleanText(input.value, { smartPunctuation: smartToggle.checked }),
  'Copy failed — select the cleaned text and copy it manually',
)

render()
