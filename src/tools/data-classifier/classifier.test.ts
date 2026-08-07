import { describe, it, expect } from 'vitest'
import { classify, QUESTIONS, type Answers } from './classifier'

const NONE: Answers = {
  credentials: false,
  specialCategory: false,
  protected: false,
  personal: false,
  clientCommercial: false,
  published: false,
}

const ALL_TRUE: Answers = {
  credentials: true,
  specialCategory: true,
  protected: true,
  personal: true,
  clientCommercial: true,
  published: true,
}

describe('questions', () => {
  it('asks six questions, the first three being gates', () => {
    expect(QUESTIONS).toHaveLength(6)
    expect(QUESTIONS.slice(0, 3).every((q) => q.gate)).toBe(true)
    expect(QUESTIONS.slice(3).every((q) => !q.gate)).toBe(true)
  })

  it('question ids cover the Answers shape exactly once', () => {
    expect(QUESTIONS.map((q) => q.id).sort()).toEqual(Object.keys(NONE).sort())
  })
})

describe('hard gates decide alone', () => {
  it('credentials force Restricted whatever else is true', () => {
    const v = classify({ ...ALL_TRUE })
    expect(v.level).toBe('restricted')
    expect(v.gate).toBe('credentials')
    expect(v.allowed).toBe(false)
  })

  it('credentials offer no route down — remove and rotate instead', () => {
    const v = classify({ ...NONE, credentials: true, published: true })
    expect(v.lower).toBeUndefined()
    expect(v.reasoning).toContain('rotate')
  })

  it('special-category data forces Restricted even when published elsewhere', () => {
    const v = classify({ ...NONE, specialCategory: true, published: true })
    expect(v.level).toBe('restricted')
    expect(v.gate).toBe('special-category')
    expect(v.lower).toBeUndefined()
  })

  it('special-category explains why scrubbing is not a route down', () => {
    const v = classify({ ...NONE, specialCategory: true })
    expect(v.reasoning.toLowerCase()).toContain('scrubbing is not a route down')
  })

  it('protected material forces Restricted, but written agreement is a route down', () => {
    const v = classify({ ...NONE, protected: true, clientCommercial: true })
    expect(v.level).toBe('restricted')
    expect(v.gate).toBe('protected')
    expect(v.lower).toContain('written agreement')
  })

  it('gate precedence is credentials > special-category > protected', () => {
    expect(classify({ ...NONE, credentials: true, specialCategory: true, protected: true }).gate).toBe('credentials')
    expect(classify({ ...NONE, specialCategory: true, protected: true }).gate).toBe('special-category')
  })
})

describe('the ladder below the gates', () => {
  it('ordinary personal data is Confidential with the scrub path', () => {
    const v = classify({ ...NONE, personal: true })
    expect(v.level).toBe('confidential')
    expect(v.allowed).toBe('caveat')
    expect(v.gate).toBeUndefined()
    expect(v.lower).toContain('placeholders')
  })

  it('the scrub path names the level the rest of the content earns', () => {
    expect(classify({ ...NONE, personal: true, published: true }).lower).toContain('Public')
    expect(classify({ ...NONE, personal: true }).lower).toContain('Internal')
    // Personal + client work: scrubbing cannot drop below Confidential, so no level is promised.
    expect(classify({ ...NONE, personal: true, clientCommercial: true }).lower).not.toContain('would make it')
  })

  it('unpublished client or commercial material is Confidential', () => {
    const v = classify({ ...NONE, clientCommercial: true })
    expect(v.level).toBe('confidential')
    expect(v.allowed).toBe('caveat')
  })

  it('published material with nothing sensitive is Public', () => {
    const v = classify({ ...NONE, published: true })
    expect(v.level).toBe('public')
    expect(v.allowed).toBe(true)
  })

  it('everything-no is everyday Internal', () => {
    const v = classify(NONE)
    expect(v.level).toBe('internal')
    expect(v.allowed).toBe(true)
  })

  it('client work outranks published — mixed content takes the higher level', () => {
    const v = classify({ ...NONE, clientCommercial: true, published: true })
    expect(v.level).toBe('confidential')
  })
})

describe('every verdict', () => {
  it('carries the mixed-content rule', () => {
    for (const personal of [false, true])
      for (const cc of [false, true])
        for (const pub of [false, true]) {
          const v = classify({ ...NONE, personal, clientCommercial: cc, published: pub })
          expect(v.rule).toContain('highest level')
        }
  })
})
