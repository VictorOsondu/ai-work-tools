/**
 * Data classifier page — three yes/no questions, one at a time, ending in a
 * classification verdict (Public / Internal / Confidential / Restricted).
 *
 * Nothing user-typed exists on this page (answers are booleans), but the
 * textContent discipline is kept for everything rendered dynamically; the
 * only innerHTML sinks receive author-written static strings (the
 * collapsibles at the bottom).
 *
 * NOTE: Verdict.allowed is `boolean | 'caveat'` and 'caveat' is TRUTHY —
 * presentation must switch on `level`, never branch on `allowed` truthiness.
 */
import { initPage } from '../../shared/page'
import { QUESTIONS, classify, type Answers, type Level } from './classifier'
import { verdictCard } from '../../shared/verdict-card'
import { el, wireCopyButton, SITE_HOST } from '../../shared/dom'
import '../../shared/tokens.css'
import '../../shared/base.css'
import './style.css'

initPage({ live: 'https://tools.aitutorium.com/data-classifier/' })

const stage = document.querySelector<HTMLElement>('#dc-stage')!
const progress = document.querySelector<HTMLElement>('#dc-progress')!
const stepStatus = document.querySelector<HTMLElement>('#dc-step-status')!

/** Badge presentation per level — keyed on level, NOT on `allowed`. */
const LEVEL_BADGES: Record<Level, { className: string; label: string }> = {
  public: { className: 'badge-success', label: 'Public' },
  internal: { className: 'dc-badge-internal', label: 'Internal' },
  confidential: { className: 'badge-warning', label: 'Confidential' },
  restricted: { className: 'badge-error', label: 'Restricted' },
}

/* ---- Progress dots (decorative; the live region carries the semantics) --- */

const dots = QUESTIONS.map(() => {
  const dot = el('span', 'dc-dot')
  progress.append(dot)
  return dot
})

/* ---- Flow state ---------------------------------------------------------- */

let step = 0
const given: boolean[] = []

function collectAnswers(): Answers {
  const answers = {} as Answers
  QUESTIONS.forEach((q, i) => {
    answers[q.id] = given[i]
  })
  return answers
}

/** `focusCard` moves focus onto the fresh card so keyboard/AT users follow. */
function showQuestion(focusCard: boolean): void {
  const question = QUESTIONS[step]

  progress.hidden = false
  dots.forEach((dot, i) => {
    dot.classList.toggle('is-current', i === step)
    dot.classList.toggle('is-done', i < step)
  })
  stepStatus.textContent = `Question ${step + 1} of ${QUESTIONS.length}`

  const card = el('div', 'card card-static dc-question')
  card.tabIndex = -1
  card.setAttribute('role', 'group')
  card.setAttribute('aria-labelledby', 'dc-question-text')

  const text = el('p', 'dc-question-text')
  text.id = 'dc-question-text'
  text.textContent = question.text
  card.append(text)

  if (question.help) {
    const help = el('p', 'dc-question-help')
    help.textContent = question.help
    card.append(help)
  }

  const answersRow = el('div', 'dc-answers')
  for (const [label, value] of [
    ['Yes', true],
    ['No', false],
  ] as const) {
    const btn = el('button', 'dc-answer')
    btn.type = 'button'
    btn.textContent = label
    btn.addEventListener('click', () => {
      given[step] = value
      step += 1
      if (step < QUESTIONS.length) showQuestion(true)
      else showVerdict()
    })
    answersRow.append(btn)
  }
  card.append(answersRow)

  stage.textContent = ''
  stage.append(card)
  if (focusCard) card.focus()
}

function showVerdict(): void {
  const verdict = classify(collectAnswers())
  const badge = LEVEL_BADGES[verdict.level]

  progress.hidden = true
  // No live-region update here — focusing the labelled card announces the
  // verdict; a stepStatus update too would double-announce. Questions keep it.
  stepStatus.textContent = ''

  const card = el('div', 'card card-static dc-verdict')
  card.tabIndex = -1
  card.setAttribute('role', 'group')
  card.setAttribute('aria-labelledby', 'dc-headline')

  const badgeEl = el('span', `badge ${badge.className}`)
  badgeEl.textContent = badge.label

  const headline = el('h2', 'dc-headline')
  headline.id = 'dc-headline'
  headline.textContent = verdict.headline

  const reasoning = el('p', 'dc-reasoning')
  reasoning.textContent = verdict.reasoning

  // The mixed-content rule is always shown, whatever the level.
  const rule = el('p', 'dc-rule')
  rule.textContent = verdict.rule

  const actions = el('div', 'dc-actions')
  const copyBtn = el('button', 'btn-primary dc-copy')
  copyBtn.type = 'button'
  copyBtn.textContent = 'Copy verdict'
  const restartBtn = el('button', 'dc-restart')
  restartBtn.type = 'button'
  restartBtn.textContent = 'Start again'
  const copyStatus = el('span', 'dc-copy-status')
  copyStatus.setAttribute('aria-live', 'polite')
  actions.append(copyBtn, restartBtn, copyStatus)

  wireCopyButton(
    copyBtn,
    copyStatus,
    () =>
      verdictCard({
        title: 'Can I put this in? — data classification',
        verdict: verdict.headline,
        lines: [verdict.reasoning, verdict.rule],
        url: `${SITE_HOST}/data-classifier/`,
      }),
    'Copy failed — select the verdict text and copy it manually',
  )

  restartBtn.addEventListener('click', () => {
    step = 0
    given.length = 0
    showQuestion(true)
  })

  card.append(badgeEl, headline, reasoning, rule, actions)
  stage.textContent = ''
  stage.append(card)
  card.focus()
}

showQuestion(false)

/* ---- Collapsibles: static, author-written HTML only --------------------- */

/*
 * The explanatory copy, the collapsibles and the FAQ live in
 * data-classifier/index.html as static HTML — not injected here — so crawlers
 * that never run this module can still read them.
 */
