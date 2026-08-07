import { describe, it, expect } from 'vitest'
import { classify, QUESTIONS } from './classifier'
import { verdictCard } from '../../shared/verdict-card'

// answers: published (already public?), personal (personal data / special-category /
// NDA-or-client-protected?), clientCommercial (unpublished client work / commercial terms / internal finance?)
describe('classify', () => {
  it('restricted trumps everything (mixed = highest)', () => {
    expect(classify({ published: true, personal: true, clientCommercial: false }).level).toBe('restricted')
  })
  it('confidential for client work in progress', () => {
    expect(classify({ published: false, personal: false, clientCommercial: true }).level).toBe('confidential')
  })
  it('confidential outranks public when both true', () => {
    expect(classify({ published: true, personal: false, clientCommercial: true }).level).toBe('confidential')
  })
  it('public only when published and nothing sensitive', () => {
    expect(classify({ published: true, personal: false, clientCommercial: false }).level).toBe('public')
  })
  it('defaults to internal', () => {
    expect(classify({ published: false, personal: false, clientCommercial: false }).level).toBe('internal')
  })
  it('allowed flag per level', () => {
    expect(classify({ published: true, personal: false, clientCommercial: false }).allowed).toBe(true)
    expect(classify({ published: false, personal: false, clientCommercial: false }).allowed).toBe(true)
    expect(classify({ published: false, personal: false, clientCommercial: true }).allowed).toBe('caveat')
    expect(classify({ published: false, personal: true, clientCommercial: false }).allowed).toBe(false)
  })
  it('every result carries the mixed-content rule', () => {
    const r = classify({ published: false, personal: false, clientCommercial: false })
    expect(r.rule.toLowerCase()).toContain('highest')
  })
  it('exports exactly three questions with ids matching the answer keys', () => {
    expect(QUESTIONS.map(q => q.id)).toEqual(['published', 'personal', 'clientCommercial'])
    for (const q of QUESTIONS) expect(q.text.length).toBeGreaterThan(10)
  })
})

describe('classify — full truth table', () => {
  const cases: Array<[boolean, boolean, boolean, string]> = [
    // [published, personal, clientCommercial, level]
    [false, false, false, 'internal'],
    [true, false, false, 'public'],
    [false, false, true, 'confidential'],
    [true, false, true, 'confidential'],
    [false, true, false, 'restricted'],
    [true, true, false, 'restricted'],
    [false, true, true, 'restricted'],
    [true, true, true, 'restricted'],
  ]
  for (const [published, personal, clientCommercial, level] of cases) {
    it(`(${published}, ${personal}, ${clientCommercial}) -> ${level}`, () => {
      expect(classify({ published, personal, clientCommercial }).level).toBe(level)
    })
  }
})

describe('classify — copy', () => {
  it('restricted reasoning ends with the leave-it-out line', () => {
    const r = classify({ published: false, personal: true, clientCommercial: false })
    expect(r.reasoning.endsWith('If in doubt, leave it out.')).toBe(true)
  })
  it('every result has a non-empty headline and reasoning', () => {
    for (const published of [false, true]) {
      for (const personal of [false, true]) {
        for (const clientCommercial of [false, true]) {
          const r = classify({ published, personal, clientCommercial })
          expect(r.headline.length).toBeGreaterThan(10)
          expect(r.reasoning.length).toBeGreaterThan(10)
        }
      }
    }
  })
})

describe('de-legalisation guard', () => {
  const banned = /gdpr|disciplinary|northgate|regulat|counsel|statutor|liabilit|chatgpt|openai|copilot/i
  it('no banned terms in any verdict copy (all 8 combinations)', () => {
    for (const published of [false, true]) {
      for (const personal of [false, true]) {
        for (const clientCommercial of [false, true]) {
          const r = classify({ published, personal, clientCommercial })
          expect(r.headline).not.toMatch(banned)
          expect(r.reasoning).not.toMatch(banned)
          expect(r.rule).not.toMatch(banned)
        }
      }
    }
  })
  it('no banned terms in question text or help', () => {
    for (const q of QUESTIONS) {
      expect(q.text).not.toMatch(banned)
      expect(q.help ?? '').not.toMatch(banned)
    }
  })
})

describe('verdictCard', () => {
  it('renders a plain-text card with verdict, reasoning, rule and attribution', () => {
    const r = classify({ published: false, personal: true, clientCommercial: false })
    const card = verdictCard({
      title: 'Can I put this in?',
      verdict: r.headline,
      lines: [r.reasoning, r.rule],
      url: 'tools.aitutorium.com/data-classifier/',
    })
    expect(card).toContain(r.headline)
    expect(card).toContain('tools.aitutorium.com')
    expect(card).not.toContain('<') // plain text, no markup
  })
  it('renders the given url in the attribution line', () => {
    const card = verdictCard({ title: 'T', verdict: 'V', lines: ['a'], url: 'example.com/x' })
    expect(card).toContain('example.com/x')
    expect(card).not.toContain('tools.aitutorium.com')
  })
})
