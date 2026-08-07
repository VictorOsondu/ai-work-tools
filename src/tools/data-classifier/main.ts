/**
 * Data classifier page — instrument panel. All six questions on one screen as
 * numbered rows; a sticky verdict panel updates live. The first three
 * questions are hard gates: a yes on any of them decides the level alone,
 * dims every question below it, and puts a ribbon on the verdict.
 *
 * Nothing user-typed exists on this page (answers are booleans); everything
 * dynamic is rendered via textContent.
 *
 * NOTE: Verdict.allowed is `boolean | 'caveat'` and 'caveat' is TRUTHY —
 * presentation switches on `level`, never on `allowed` truthiness.
 */
import { initPage } from '../../shared/page'
import { QUESTIONS, classify, type Answers, type Level } from './classifier'
import { verdictCard } from '../../shared/verdict-card'
import { el, wireCopyButton, SITE_HOST } from '../../shared/dom'
import '../../shared/tokens.css'
import '../../shared/base.css'
import '../../shared/decision.css'
import './style.css'

initPage({ live: 'https://tools.aitutorium.com/data-classifier/' })

const questionsBox = document.querySelector<HTMLElement>('#dc-questions')!
const verdictBox = document.querySelector<HTMLElement>('#dc-verdict')!
const dimNote = document.querySelector<HTMLElement>('#dc-dim-note')!

const LEVEL_WORDS: Record<Level, string> = {
  public: 'Public',
  internal: 'Internal',
  confidential: 'Confidential',
  restricted: 'Restricted',
}

const LEVEL_TONES: Record<Level, string> = {
  public: 'is-good',
  internal: 'is-neutral',
  confidential: 'is-warn',
  restricted: 'is-stop',
}

/** Short row labels for the breakdown, keyed like Answers. */
const SHORT: Record<keyof Answers, string> = {
  credentials: 'credentials',
  specialCategory: 'special category',
  protected: 'NDA / restricted',
  personal: 'personal data',
  clientCommercial: 'client / commercial',
  published: 'published',
}

/* ---- State: null = unanswered ------------------------------------------- */

const given = new Map<keyof Answers, boolean | null>(QUESTIONS.map((q) => [q.id, null]))
const rows: HTMLElement[] = []
const buttons = new Map<string, HTMLButtonElement>()

/** Index of the first gate question answered yes, or -1. */
function trippedGateIndex(): number {
  return QUESTIONS.findIndex((q) => q.gate && given.get(q.id) === true)
}

function collectAnswers(): Answers {
  const answers = {} as Answers
  for (const q of QUESTIONS) answers[q.id] = given.get(q.id) === true
  return answers
}

/* ---- Question rows ------------------------------------------------------- */

for (const q of QUESTIONS) {
  const row = el('div', 'dt-q')
  const body = el('div')

  const title = el('span', 'dt-q-title', q.text)
  if (q.gate) {
    const chip = el('span', 'dt-gate-chip', '■ HARD GATE')
    title.append(chip)
  }
  body.append(title)
  if (q.help) body.append(el('p', 'dt-q-help', q.help))

  const choices = el('div', 'dt-choices')
  choices.setAttribute('role', 'group')
  choices.setAttribute('aria-label', q.text)
  for (const [label, value] of [
    ['Yes', true],
    ['No', false],
  ] as const) {
    const btn = el('button', 'dt-choice')
    btn.type = 'button'
    btn.textContent = label
    btn.setAttribute('aria-pressed', 'false')
    btn.addEventListener('click', () => {
      given.set(q.id, value)
      render()
    })
    choices.append(btn)
    buttons.set(`${q.id}:${label}`, btn)
  }
  body.append(choices)

  row.append(body)
  rows.push(row)
  questionsBox.append(row)
}

/* ---- Verdict panel ------------------------------------------------------- */

function renderWaiting(answered: number): void {
  verdictBox.className = 'dt-verdict is-waiting'
  verdictBox.textContent = ''
  const body = el('div', 'dt-verdict-body')
  body.append(el('div', 'dt-kicker', 'Classification'))
  body.append(el('div', 'dt-word', '—'))
  body.append(
    el('p', 'dt-progress', `${answered} of ${QUESTIONS.length} answered — the verdict appears when they all are, or the moment a hard gate answers yes.`),
  )
  verdictBox.append(body)
}

function renderVerdict(): void {
  const verdict = classify(collectAnswers())

  verdictBox.className = `dt-verdict ${LEVEL_TONES[verdict.level]}`
  verdictBox.textContent = ''

  if (verdict.gate) {
    verdictBox.append(
      el('div', 'dt-ribbon', '⛔ DECIDED BY A HARD GATE — THE OTHER ANSWERS HAD NO SAY'),
    )
  }

  const body = el('div', 'dt-verdict-body')
  body.append(el('div', 'dt-kicker', 'Classification'))
  body.append(el('div', 'dt-word', LEVEL_WORDS[verdict.level]))

  // The headline restates the level; show only its instruction half here.
  const sub = verdict.headline.replace(/^[^—]*—\s*/, '')
  body.append(el('p', 'dt-why', sub.charAt(0).toUpperCase() + sub.slice(1)))
  body.append(el('p', 'dt-why', verdict.reasoning))

  const rowsBox = el('div', 'dt-rows')
  const gateIdx = trippedGateIndex()
  QUESTIONS.forEach((q, i) => {
    const answer = given.get(q.id)
    const line = el('div', 'dt-row')
    const name = el('span', undefined, SHORT[q.id])
    const val = el('span', 'dt-val')
    if (q.gate && answer === true && QUESTIONS[gateIdx]?.id === q.id) {
      val.classList.add('dt-decided')
      val.textContent = 'GATE · restricted'
    } else {
      val.textContent = answer === null ? '–' : answer ? 'yes' : 'no'
      if (gateIdx !== -1 && i > gateIdx) line.classList.add('is-mut')
    }
    line.append(name, val)
    rowsBox.append(line)
  })
  const ruleRow = el('div', 'dt-row')
  ruleRow.append(el('span', undefined, 'mixed-content rule'), el('span', undefined, 'highest level wins'))
  rowsBox.append(ruleRow)
  body.append(rowsBox)

  if (verdict.lower) {
    const route = el('div', 'dt-route')
    route.append(el('b', undefined, 'ROUTE DOWN'), document.createTextNode(verdict.lower))
    body.append(route)
  }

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

  wireCopyButton(
    copyBtn,
    copyStatus,
    () =>
      verdictCard({
        title: 'Can I put this in? — data classification',
        verdict: verdict.headline,
        lines: [
          verdict.reasoning,
          ...(verdict.lower ? [`Route down: ${verdict.lower}`] : []),
          verdict.rule,
        ],
        url: `${SITE_HOST}/data-classifier/`,
      }),
    'Copy failed — select the verdict text and copy it manually',
  )
  restartBtn.addEventListener('click', () => {
    for (const q of QUESTIONS) given.set(q.id, null)
    render()
  })

  verdictBox.append(body)
}

/* ---- One render to rule them all ----------------------------------------- */

function render(): void {
  const gateIdx = trippedGateIndex()

  QUESTIONS.forEach((q, i) => {
    const answer = given.get(q.id)
    buttons.get(`${q.id}:Yes`)!.setAttribute('aria-pressed', String(answer === true))
    buttons.get(`${q.id}:No`)!.setAttribute('aria-pressed', String(answer === false))
    rows[i].classList.toggle('is-dim', gateIdx !== -1 && i > gateIdx)
  })
  dimNote.hidden = gateIdx === -1

  const answered = QUESTIONS.filter((q) => given.get(q.id) !== null).length
  if (gateIdx !== -1 || answered === QUESTIONS.length) renderVerdict()
  else renderWaiting(answered)
}

render()

/*
 * The explanatory copy, the collapsibles and the FAQ live in index.html as
 * static HTML — not injected here — so they read without JavaScript.
 */
