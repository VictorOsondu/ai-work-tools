/**
 * LinkedIn formatter page — two-pane Markdown → Unicode converter.
 *
 * The output panel renders user-derived text exclusively via
 * textContent/createTextNode (never innerHTML): the converted text is user
 * input. The only innerHTML sinks on this page receive author-written static
 * strings (the collapsibles below).
 */
import { initPage } from '../../shared/page'
import { toLinkedIn, MAX, FOLD_MOBILE, FOLD_DESKTOP } from './linkedin'
import { wireCopyButton } from '../../shared/dom'
import '../../shared/tokens.css'
import '../../shared/base.css'
import './style.css'

initPage({ live: 'https://tools.aitutorium.com/linkedin-formatter/' })

const WARN_AT = 2800

const input = document.querySelector<HTMLTextAreaElement>('#lf-input')!
const output = document.querySelector<HTMLElement>('#lf-output')!
const counter = document.querySelector<HTMLElement>('#lf-count')!
const copyBtn = document.querySelector<HTMLButtonElement>('#lf-copy')!
const copyStatus = document.querySelector<HTMLElement>('#lf-copy-status')!
const countStatus = document.querySelector<HTMLElement>('#lf-count-status')!

function foldMarker(label: string): HTMLElement {
  const el = document.createElement('div')
  el.className = 'lf-fold'
  const text = document.createElement('span')
  text.className = 'lf-fold-label'
  text.textContent = label
  el.append(text)
  return el
}

/**
 * Wrap a run of the converted text so `white-space: pre-wrap` applies to it
 * without leaking onto the fold markers.
 */
function segment(text: string): HTMLElement {
  const el = document.createElement('span')
  el.className = 'lf-segment'
  el.append(document.createTextNode(text))
  return el
}

type CountState = 'ok' | 'warning' | 'error'
let lastState: CountState = 'ok'

const STATE_ANNOUNCEMENTS: Record<CountState, string> = {
  ok: '',
  warning: 'Approaching the 3,000 character limit',
  error: 'Over the 3,000 character limit',
}

function render(): void {
  const converted = toLinkedIn(input.value)
  // Single spread for both the count and the fold splits below.
  // points.length matches charCount semantics (code points, not UTF-16 units).
  const points = [...converted]
  const count = points.length

  // Counter — neutral by default, amber approaching the limit, red over it.
  counter.textContent = `${count.toLocaleString('en-GB')} / ${MAX.toLocaleString('en-GB')}`
  counter.classList.toggle('is-warning', count >= WARN_AT && count <= MAX)
  counter.classList.toggle('is-error', count > MAX)

  // Announce limit-state TRANSITIONS only — updating the live region per
  // keystroke would make screen readers chatter on every character.
  const state: CountState = count > MAX ? 'error' : count >= WARN_AT ? 'warning' : 'ok'
  if (state !== lastState) {
    countStatus.textContent = STATE_ANNOUNCEMENTS[state]
    lastState = state
  }

  output.textContent = ''
  if (count === 0) {
    const placeholder = document.createElement('p')
    placeholder.className = 'lf-placeholder'
    placeholder.textContent = 'Your formatted post appears here.'
    output.append(placeholder)
    return
  }

  // Split at code-point offsets — String.slice counts UTF-16 units and can
  // bisect the surrogate pairs the styled letters use. Note: a code-point
  // split may still fall inside a grapheme cluster (e.g. emoji ZWJ sequences,
  // combining marks) at the marker — that is a display-only artefact; the
  // count semantics (code points, matching charCount) remain correct.
  output.append(segment(points.slice(0, FOLD_MOBILE).join('')))
  if (count > FOLD_MOBILE) {
    output.append(
      foldMarker(`Mobile fold ~${FOLD_MOBILE}`),
      segment(points.slice(FOLD_MOBILE, FOLD_DESKTOP).join('')),
    )
  }
  if (count > FOLD_DESKTOP) {
    output.append(
      foldMarker(`Desktop fold ~${FOLD_DESKTOP}`),
      segment(points.slice(FOLD_DESKTOP).join('')),
    )
  }
}

input.addEventListener('input', render)
render()

wireCopyButton(
  copyBtn,
  copyStatus,
  () => toLinkedIn(input.value),
  'Copy failed — select the preview text and copy it manually',
)

/*
 * The explanatory copy, the collapsibles and the FAQ live in
 * linkedin-formatter/index.html as static HTML — not injected here — so
 * crawlers that never run this module can still read them.
 */
