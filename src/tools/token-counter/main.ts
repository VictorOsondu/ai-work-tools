/**
 * Token counter page — exact GPT token counts (gpt-tokenizer), estimated
 * Claude counts, a token-boundary visualiser and dated per-model costs.
 *
 * User text reaches the DOM exclusively via textContent/createTextNode —
 * never innerHTML.
 */
import { initPage } from '../../shared/page'
import {
  gptTokens,
  gptTokenCount,
  claudeEstimate,
  cost,
  loadEncoding,
  encodingReady,
  type Encoding,
} from './tokens'
import pricing from './pricing.json'
import '../../shared/tokens.css'
import '../../shared/base.css'
import './style.css'

initPage({ live: 'https://tools.aitutorium.com/token-counter/' })

interface PricingModel {
  id: string
  label: string
  provider: string
  input_per_mtok: number
  output_per_mtok: number
  exact: boolean
  note?: string
}

const models = pricing.models as PricingModel[]

/** Debounce: tokenising on every keystroke janks on large pastes. */
const DEBOUNCE_MS = 150
/** Above this many characters the visualiser is replaced with a notice. */
const VIS_CAP = 20_000

const ESTIMATE_TITLE =
  "Estimated as GPT count × 1.15. Claude uses its own tokeniser; exact counts require Anthropic's API."

const input = document.querySelector<HTMLTextAreaElement>('#tc-input')!
const encodingSel = document.querySelector<HTMLSelectElement>('#tc-encoding')!
const viz = document.querySelector<HTMLElement>('#tc-viz')!
const cardsHost = document.querySelector<HTMLElement>('#tc-cards')!
const costBody = document.querySelector<HTMLElement>('#tc-cost-body')!
const asofEl = document.querySelector<HTMLElement>('#tc-asof')!

/** USD, en-GB locale; up to 6 fraction digits so tiny per-request costs show. */
const usd = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 6,
})

asofEl.textContent = `Prices as of ${new Date(`${pricing.as_of}T00:00:00Z`).toLocaleDateString(
  'en-GB',
  { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' },
)}`

/* ---- Static structure: one count card + one cost row per model ---------- */

interface ModelRefs {
  model: PricingModel
  countEl: HTMLElement
  inputCostEl: HTMLElement
  outputCostEl: HTMLElement
}

const refs: ModelRefs[] = models.map((model) => {
  const card = document.createElement('div')
  card.className = 'card card-static tc-card'

  const label = document.createElement('p')
  label.className = 'tc-card-label'
  label.textContent = model.label
  if (!model.exact) {
    const badge = document.createElement('span')
    badge.className = 'badge badge-warning tc-estimate'
    badge.textContent = 'Estimate'
    badge.title = ESTIMATE_TITLE
    // Keyboard/AT parity with the mouse-only title tooltip.
    badge.tabIndex = 0
    badge.setAttribute('aria-label', ESTIMATE_TITLE)
    label.append(badge)
  }

  const countEl = document.createElement('p')
  countEl.className = 'tc-card-count'
  countEl.textContent = '0'

  const sub = document.createElement('p')
  sub.className = 'tc-card-sub'
  sub.textContent = 'tokens'

  card.append(label, countEl, sub)
  cardsHost.append(card)

  const row = document.createElement('tr')
  const modelCell = document.createElement('td')
  modelCell.textContent = model.label
  const inputCostEl = document.createElement('td')
  inputCostEl.className = 'tc-cost-value'
  const outputCostEl = document.createElement('td')
  outputCostEl.className = 'tc-cost-value'
  row.append(modelCell, inputCostEl, outputCostEl)
  costBody.append(row)

  if (model.note) {
    const noteRow = document.createElement('tr')
    noteRow.className = 'tc-note-row'
    const noteCell = document.createElement('td')
    noteCell.colSpan = 3
    noteCell.textContent = model.note
    noteRow.append(noteCell)
    costBody.append(noteRow)
  }

  return { model, countEl, inputCostEl, outputCostEl }
})

/* ---- Rendering ---------------------------------------------------------- */

function vizMessage(className: string, text: string): HTMLElement {
  const p = document.createElement('p')
  p.className = className
  p.textContent = text
  return p
}

/**
 * Render, loading the selected vocabulary first if it is not in memory yet.
 *
 * The vocabularies are over a megabyte each, so they are fetched on demand
 * rather than shipped with the page: the tool is visible and typeable
 * immediately, and only the encoding actually chosen is ever downloaded.
 */
async function renderWhenReady(): Promise<void> {
  const encoding = encodingSel.value as Encoding
  // An empty box needs no vocabulary at all, so an idle visit downloads none.
  if (input.value.length === 0 || encodingReady(encoding)) {
    render()
    return
  }

  viz.textContent = ''
  viz.append(vizMessage('tc-viz-placeholder', 'Loading the tokeniser\u2026'))
  try {
    await loadEncoding(encoding)
  } catch {
    viz.textContent = ''
    viz.append(
      vizMessage(
        'tc-viz-notice',
        'The tokeniser could not be loaded. Check your connection and reload the page.',
      ),
    )
    return
  }
  // The visitor may have switched encodings while this was in flight.
  if ((encodingSel.value as Encoding) === encoding) render()
}

function render(): void {
  const text = input.value
  const encoding = encodingSel.value as Encoding
  // Span construction is only paid for when the visualiser will show it;
  // beyond the cap the count-only path keeps very large pastes cheap.
  const showSpans = text.length > 0 && text.length <= VIS_CAP
  const gpt = showSpans ? gptTokens(text, encoding) : null
  // Empty input is zero tokens by definition — no need for a loaded vocabulary.
  const gptCount = text.length === 0 ? 0 : gpt ? gpt.count : gptTokenCount(text, encoding)
  const claudeCount = text.length === 0 ? 0 : claudeEstimate(text).count

  for (const { model, countEl, inputCostEl, outputCostEl } of refs) {
    const count = model.provider === 'anthropic' ? claudeCount : gptCount
    countEl.textContent = count.toLocaleString('en-GB')
    inputCostEl.textContent = usd.format(cost(count, model.input_per_mtok))
    outputCostEl.textContent = usd.format(cost(count, model.output_per_mtok))
  }

  viz.textContent = ''
  if (text.length === 0) {
    viz.append(vizMessage('tc-viz-placeholder', 'Token boundaries appear here as you type.'))
    return
  }
  if (text.length > VIS_CAP) {
    viz.append(
      vizMessage(
        'tc-viz-notice',
        'Visualisation is capped for very large texts; counts remain exact.',
      ),
    )
    return
  }

  const frag = document.createDocumentFragment()
  gpt!.spans.forEach((span, i) => {
    const el = document.createElement('span')
    el.className = `tc-token tc-c${i % 4}`
    el.append(document.createTextNode(span.text))
    frag.append(el)
  })
  viz.append(frag)
}

let debounceTimer: ReturnType<typeof setTimeout> | undefined
input.addEventListener('input', () => {
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(renderWhenReady, DEBOUNCE_MS)
})
encodingSel.addEventListener('change', () => {
  // Cancel any pending debounced render so it can't clobber this immediate one.
  clearTimeout(debounceTimer)
  void renderWhenReady()
})
void renderWhenReady()

/* ---- Pricing source note ------------------------------------------------ */

/*
 * The explanatory copy, the collapsibles and the FAQ are static HTML in
 * token-counter/index.html so they are readable without JavaScript. Only the
 * dated pricing source line is filled in here, from pricing.json.
 */
document.querySelector<HTMLElement>('#tc-source-note')!.textContent = pricing.source_note
