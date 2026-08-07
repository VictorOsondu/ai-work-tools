/**
 * AI Task Decision — instrument panel. All five dimensions on one screen as
 * numbered rows of answer chips; a sticky verdict panel updates live.
 *
 * Four answers are hard gates. Selecting one decides the verdict by itself:
 * the panel shows the gate verdict immediately (before the other questions
 * are even answered), a ribbon says the score had no say, and every question
 * below the gated one dims. The full scored card (breakdown + tips) appears
 * once all five answers are in.
 */
import { initPage } from '../../shared/page'
import {
  TRIAGE_QUESTIONS,
  triage,
  GATE_VERDICTS,
  GOOD_AT,
  BAD_AT,
  type Light,
  type ListItem,
  type TriageAnswers,
  type Dimension,
} from './triage'
import { verdictCard } from '../../shared/verdict-card'
import { el, wireCopyButton, SITE_HOST } from '../../shared/dom'
import '../../shared/tokens.css'
import '../../shared/base.css'
import '../../shared/decision.css'
import './style.css'

initPage({ live: 'https://tools.aitutorium.com/ai-triage/' })

const questionsBox = document.querySelector<HTMLElement>('#at-questions')!
const verdictBox = document.querySelector<HTMLElement>('#at-verdict')!
const dimNote = document.querySelector<HTMLElement>('#at-dim-note')!

const LIGHT_TONES: Record<Light, string> = {
  green: 'is-good',
  amber: 'is-warn',
  red: 'is-stop',
}

const LIGHT_WORDS: Record<Light, string> = {
  green: 'Green — go ahead',
  amber: 'Amber — use with care',
  red: 'Red — don’t',
}

/* ---- State --------------------------------------------------------------- */

const given = new Map<Dimension, string | null>(TRIAGE_QUESTIONS.map((q) => [q.id, null]))
const rows: HTMLElement[] = []
const chipButtons = new Map<string, HTMLButtonElement>()

/** Index of the first question whose selected option is a gate, or -1. */
function trippedGateIndex(): number {
  return TRIAGE_QUESTIONS.findIndex((q) => {
    const v = given.get(q.id)
    return v !== null && q.options.find((o) => o.value === v)?.gate
  })
}

function answeredCount(): number {
  return TRIAGE_QUESTIONS.filter((q) => given.get(q.id) !== null).length
}

/* ---- Question rows ------------------------------------------------------- */

for (const q of TRIAGE_QUESTIONS) {
  const row = el('div', 'dt-q')
  const body = el('div')

  const title = el('span', 'dt-q-title', q.text)
  if (q.options.some((o) => o.gate)) {
    title.append(el('span', 'dt-gate-chip', '■ HAS HARD-GATE ANSWERS'))
  }
  body.append(title)
  body.append(el('p', 'dt-q-help', q.help))

  const choices = el('div', 'dt-choices')
  choices.setAttribute('role', 'group')
  choices.setAttribute('aria-label', q.text)
  for (const option of q.options) {
    const btn = el('button', 'dt-choice')
    btn.type = 'button'
    btn.textContent = option.gate ? `⛔ ${option.label}` : option.label
    btn.title = option.note
    btn.setAttribute('aria-pressed', 'false')
    btn.addEventListener('click', () => {
      given.set(q.id, option.value)
      render()
    })
    choices.append(btn)
    chipButtons.set(`${q.id}:${option.value}`, btn)
  }
  body.append(choices)

  // The selected option's full text + note, so short chips stay honest.
  const detail = el('p', 'dt-q-help at-selected-detail')
  detail.hidden = true
  body.append(detail)

  row.append(body)
  rows.push(row)
  questionsBox.append(row)
}

/* ---- Verdict panel ------------------------------------------------------- */

function panelShell(tone: string, ribbon: boolean): HTMLElement {
  verdictBox.className = `dt-verdict ${tone}`
  verdictBox.textContent = ''
  if (ribbon) {
    verdictBox.append(el('div', 'dt-ribbon', '⛔ DECIDED BY A HARD GATE — THE SCORE HAD NO SAY'))
  }
  const body = el('div', 'dt-verdict-body')
  verdictBox.append(body)
  return body
}

function breakdownRows(body: HTMLElement, gateIdx: number): void {
  const rowsBox = el('div', 'dt-rows')
  TRIAGE_QUESTIONS.forEach((q, i) => {
    const v = given.get(q.id)
    const option = v === null ? undefined : q.options.find((o) => o.value === v)
    const line = el('div', 'dt-row')
    const name = el('span', undefined, q.short.toLowerCase())
    const val = el('span', 'dt-val')
    if (option?.gate && i === gateIdx) {
      val.classList.add('dt-decided')
      val.textContent = `GATE · ${option.label.toLowerCase()}`
    } else if (!option) {
      val.textContent = '–'
    } else {
      const sign = option.score > 0 ? `+${option.score}` : String(option.score)
      val.textContent = `${sign} ${option.label.toLowerCase()}`
      if (gateIdx !== -1 && i > gateIdx) line.classList.add('is-mut')
    }
    line.append(name, val)
    rowsBox.append(line)
  })
  body.append(rowsBox)
}

function actionsRow(body: HTMLElement, getCard: () => string): void {
  const actions = el('div', 'dt-actions')
  const copyBtn = el('button', 'dt-primary')
  copyBtn.type = 'button'
  copyBtn.textContent = 'Copy verdict card'
  const restartBtn = el('button')
  restartBtn.type = 'button'
  restartBtn.textContent = 'Start again'
  actions.append(copyBtn, restartBtn)
  body.append(actions)

  const copyStatus = el('span', 'dt-copy-status')
  copyStatus.setAttribute('aria-live', 'polite')
  body.append(copyStatus)

  wireCopyButton(copyBtn, copyStatus, getCard, 'Copy failed — select the verdict text and copy it manually')
  restartBtn.addEventListener('click', () => {
    for (const q of TRIAGE_QUESTIONS) given.set(q.id, null)
    render()
  })
}

function renderWaiting(): void {
  const body = panelShell('is-waiting', false)
  body.append(el('div', 'dt-kicker', 'Verdict'))
  body.append(el('div', 'dt-word', '—'))
  body.append(
    el(
      'p',
      'dt-progress',
      `${answeredCount()} of ${TRIAGE_QUESTIONS.length} answered — the verdict appears when they all are, or the moment a hard-gate answer is chosen.`,
    ),
  )
}

/** A gate option is selected but the form is incomplete: the verdict is already decided. */
function renderGateEarly(gateIdx: number): void {
  const q = TRIAGE_QUESTIONS[gateIdx]
  const option = q.options.find((o) => o.value === given.get(q.id))!
  const gate = GATE_VERDICTS[option.gate!]

  const body = panelShell('is-stop', true)
  body.append(el('div', 'dt-kicker', 'Verdict'))
  body.append(el('div', 'dt-word', 'Red — don’t'))
  body.append(el('p', 'dt-why', gate.headline + '.'))
  body.append(el('p', 'dt-why', gate.reasoning))
  breakdownRows(body, gateIdx)
  actionsRow(body, () =>
    verdictCard({
      title: 'AI Task Decision — should I use AI for this?',
      verdict: `Red — ${gate.headline}`,
      lines: [gate.reasoning],
      url: `${SITE_HOST}/ai-triage/`,
    }),
  )
}

function renderFull(): void {
  const answers = Object.fromEntries(
    TRIAGE_QUESTIONS.map((q) => [q.id, given.get(q.id)!]),
  ) as TriageAnswers
  const verdict = triage(answers)
  const gateIdx = trippedGateIndex()

  const body = panelShell(LIGHT_TONES[verdict.light], Boolean(verdict.gate))
  body.append(
    el('div', 'dt-kicker', verdict.gate ? 'Verdict' : `Verdict · scored ${verdict.score}`),
  )
  body.append(el('div', 'dt-word', LIGHT_WORDS[verdict.light]))
  body.append(el('p', 'dt-why', verdict.headline + (verdict.headline.endsWith('.') ? '' : '.')))
  body.append(el('p', 'dt-why', verdict.reasoning))
  breakdownRows(body, gateIdx)

  if (verdict.tips.length > 0) {
    const route = el('div', 'dt-route')
    route.append(el('b', undefined, verdict.light === 'green' ? 'KEEP IT GREEN' : 'WHAT WOULD CHANGE THE ANSWER'))
    const ul = el('ul', 'dt-tips')
    for (const tip of verdict.tips) ul.append(el('li', undefined, tip))
    route.append(ul)
    body.append(route)
  }

  actionsRow(body, () =>
    verdictCard({
      title: 'AI Task Decision — should I use AI for this?',
      verdict: `${LIGHT_WORDS[verdict.light]}: ${verdict.headline}`,
      lines: [
        verdict.reasoning,
        ...verdict.breakdown.map((r) => {
          const sign = r.score > 0 ? `+${r.score}` : String(r.score)
          return `${r.short}: ${r.label} (${r.gate ? 'hard gate' : sign})`
        }),
        ...verdict.tips.map((t) => `Tip: ${t}`),
      ],
      url: `${SITE_HOST}/ai-triage/`,
    }),
  )
}

/* ---- One render ----------------------------------------------------------- */

function render(): void {
  const gateIdx = trippedGateIndex()

  TRIAGE_QUESTIONS.forEach((q, i) => {
    const selected = given.get(q.id)
    for (const option of q.options) {
      chipButtons
        .get(`${q.id}:${option.value}`)!
        .setAttribute('aria-pressed', String(selected === option.value))
    }
    const detail = rows[i].querySelector<HTMLElement>('.at-selected-detail')!
    const option = q.options.find((o) => o.value === selected)
    detail.hidden = !option
    if (option) detail.textContent = `${option.text} — ${option.note}`
    rows[i].classList.toggle('is-dim', gateIdx !== -1 && i > gateIdx)
  })
  dimNote.hidden = gateIdx === -1

  if (answeredCount() === TRIAGE_QUESTIONS.length) renderFull()
  else if (gateIdx !== -1) renderGateEarly(gateIdx)
  else renderWaiting()
}

render()

/* ---- Good at / bad at lists (static content, rendered once) --------------- */

function listColumn(heading: string, tint: 'success' | 'error', items: ListItem[]): HTMLElement {
  const column = el('div', 'card card-static at-list')
  const head = el('h2', `at-list-head at-list-head-${tint}`)
  head.textContent = heading
  column.append(head)
  const ul = el('ul', 'at-list-items')
  for (const item of items) {
    const li = el('li', 'at-list-item')
    const title = el('strong', 'at-list-item-title')
    title.textContent = item.title
    const note = el('span', 'at-list-item-note')
    note.textContent = item.note
    li.append(title, note)
    ul.append(li)
  }
  column.append(ul)
  return column
}

document
  .querySelector<HTMLElement>('#at-lists')!
  .append(
    listColumn('What AI is good at', 'success', GOOD_AT),
    listColumn('Where it lets you down', 'error', BAD_AT),
  )
