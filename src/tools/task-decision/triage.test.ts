import { describe, it, expect } from 'vitest'
import {
  triage,
  TRIAGE_QUESTIONS,
  GOOD_AT,
  BAD_AT,
  type Dimension,
  type TriageAnswers,
} from './triage'

/** The most permissive answer to every dimension — a solid green baseline. */
const BEST: TriageAnswers = {
  task: 'drafting',
  stakes: 'personal',
  data: 'none',
  skill: 'expert',
  time: 'hours',
}

const answers = (overrides: Partial<TriageAnswers> = {}): TriageAnswers => ({
  ...BEST,
  ...overrides,
})

describe('questions', () => {
  it('asks five dimensions in a fixed order', () => {
    expect(TRIAGE_QUESTIONS.map((q) => q.id)).toEqual([
      'task',
      'stakes',
      'data',
      'skill',
      'time',
    ])
  })

  it('gives every option a distinct value, a label, text, a note and a score', () => {
    for (const question of TRIAGE_QUESTIONS) {
      const values = question.options.map((o) => o.value)
      expect(new Set(values).size, question.id).toBe(values.length)
      expect(question.options.length).toBeGreaterThanOrEqual(4)
      for (const option of question.options) {
        expect(option.label.length, option.value).toBeGreaterThan(1)
        expect(option.text.length, option.value).toBeGreaterThan(5)
        expect(option.note.length, option.value).toBeGreaterThan(10)
        expect(Number.isInteger(option.score), option.value).toBe(true)
      }
    }
  })

  it('gives every question help text explaining why it is asked', () => {
    for (const question of TRIAGE_QUESTIONS) {
      expect(question.help.length, question.id).toBeGreaterThan(40)
    }
  })
})

/**
 * The gates are the point of the rebuild. A purely additive score lets a big
 * time saving offset critical stakes, so these four conditions must survive
 * the most favourable possible answers to everything else.
 */
describe('hard gates beat the score', () => {
  it.each([
    ['skill', 'beginner', 'cannot-evaluate'],
    ['data', 'regulated', 'regulated-data'],
    ['task', 'calculation', 'deterministic'],
    ['task', 'about-a-person', 'about-a-person'],
  ] as const)('%s=%s forces red (%s)', (dimension, value, reason) => {
    const verdict = triage(answers({ [dimension]: value } as Partial<TriageAnswers>))
    expect(verdict.light).toBe('red')
    expect(verdict.gate).toBe(reason)
  })

  it('an unevaluable output outranks every other gate', () => {
    const verdict = triage(
      answers({ skill: 'beginner', data: 'regulated', task: 'calculation' }),
    )
    expect(verdict.gate).toBe('cannot-evaluate')
  })

  it('names the blocking answer in the breakdown', () => {
    const verdict = triage(answers({ data: 'regulated' }))
    const row = verdict.breakdown.find((r) => r.dimension === 'data')
    expect(row?.gate).toBe('regulated-data')
  })

  it('explains itself rather than just refusing', () => {
    expect(triage(answers({ skill: 'beginner' })).reasoning.length).toBeGreaterThan(80)
    expect(triage(answers({ task: 'calculation' })).reasoning).toContain('right answer')
  })
})

describe('scored verdicts', () => {
  it('green for the most favourable answers', () => {
    const verdict = triage(BEST)
    expect(verdict.light).toBe('green')
    expect(verdict.gate).toBeUndefined()
    expect(verdict.score).toBeGreaterThanOrEqual(4)
  })

  it('amber in the middle — high stakes a competent reviewer can carry', () => {
    const verdict = triage(answers({ stakes: 'critical', skill: 'competent' }))
    expect(verdict.light).toBe('amber')
    expect(verdict.gate).toBeUndefined()
  })

  it('red without a gate when the answers simply add up against it', () => {
    const verdict = triage(
      answers({
        task: 'relationship',
        stakes: 'critical',
        data: 'personal',
        skill: 'some',
        time: 'minimal',
      }),
    )
    expect(verdict.light).toBe('red')
    expect(verdict.gate).toBeUndefined()
    expect(verdict.headline).not.toBe(triage(answers({ skill: 'beginner' })).headline)
  })

  it('breakdown covers every dimension, with the tone matching the sign', () => {
    const verdict = triage(answers({ stakes: 'critical', skill: 'competent' }))
    expect(verdict.breakdown.map((r) => r.dimension)).toEqual(
      TRIAGE_QUESTIONS.map((q) => q.id),
    )
    for (const row of verdict.breakdown) {
      const expected =
        row.score > 0 ? 'positive' : row.score === 0 ? 'neutral' : 'negative'
      expect(row.tone, row.short).toBe(expected)
    }
  })
})

describe('tips', () => {
  it('are earned by the answers, not handed out generically', () => {
    expect(triage(BEST).tips).toEqual([])
    expect(triage(answers({ time: 'minimal' })).tips.join(' ')).toContain('honestly timed')
  })

  it('point a sensitive-data answer at classifying the material first', () => {
    expect(triage(answers({ data: 'regulated' })).tips.join(' ')).toContain(
      'four classifications',
    )
  })

  it('never repeat themselves', () => {
    const tips = triage(
      answers({ task: 'analysis', stakes: 'critical', data: 'personal', skill: 'some' }),
    ).tips
    expect(new Set(tips).size).toBe(tips.length)
  })
})

describe('every combination', () => {
  it('produces a complete verdict and never throws', () => {
    const dimensions = TRIAGE_QUESTIONS.map(
      (q) => [q.id, q.options.map((o) => o.value)] as const,
    )
    let checked = 0
    const walk = (index: number, acc: Partial<TriageAnswers>) => {
      if (index === dimensions.length) {
        const verdict = triage(acc as TriageAnswers)
        expect(['green', 'amber', 'red']).toContain(verdict.light)
        expect(verdict.headline.length).toBeGreaterThan(5)
        expect(verdict.reasoning.length).toBeGreaterThan(50)
        expect(verdict.breakdown).toHaveLength(5)
        checked++
        return
      }
      const [dimension, values] = dimensions[index]
      for (const value of values) {
        walk(index + 1, { ...acc, [dimension as Dimension]: value })
      }
    }
    walk(0, {})
    // 7 task × 5 stakes × 4 data × 4 skill × 4 time
    expect(checked).toBe(2240)
  })

  it('rejects an unknown answer rather than scoring it as zero', () => {
    expect(() => triage(answers({ skill: 'wizard' }))).toThrow(/skill/)
  })
})

describe('lists', () => {
  it('ships the good-at list', () => {
    expect(GOOD_AT.length).toBeGreaterThanOrEqual(6)
    for (const item of GOOD_AT) {
      expect(item.title).toBeTruthy()
      expect(item.note).toBeTruthy()
    }
  })

  it('ships the bad-at list', () => {
    expect(BAD_AT.length).toBeGreaterThanOrEqual(5)
    for (const item of BAD_AT) {
      expect(item.title).toBeTruthy()
      expect(item.note).toBeTruthy()
    }
  })
})
