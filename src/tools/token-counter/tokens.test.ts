import { beforeAll, describe, it, expect } from 'vitest'
import {
  gptTokens,
  gptTokenCount,
  claudeEstimate,
  cost,
  loadEncoding,
  encodingReady,
} from './tokens'
import pricing from './pricing.json'

/**
 * The vocabularies load on demand in the browser (they are over a megabyte
 * each), so the pure counting functions need them primed first.
 */
beforeAll(async () => {
  await Promise.all([loadEncoding('o200k_base'), loadEncoding('cl100k_base')])
})

describe('loadEncoding', () => {
  it('reports an encoding as ready once loaded, and is idempotent', async () => {
    expect(encodingReady('o200k_base')).toBe(true)
    const a = await loadEncoding('o200k_base')
    const b = await loadEncoding('o200k_base')
    expect(a).toBe(b)
  })
})

describe('gptTokenCount', () => {
  it('matches gptTokens().count on mixed content for both encodings', () => {
    const samples = [
      '',
      'plain ASCII words only',
      'naïve café — 🚀 emoji, accents\nand newlines\twith tabs',
      '混合 content с кириллицей and code: const x = () => ({ a: 1 })',
      '   leading spaces, «quotes», ……ellipses and 12,345 numbers',
    ]
    for (const s of samples) {
      for (const enc of ['o200k_base', 'cl100k_base'] as const) {
        expect(gptTokenCount(s, enc), `${enc}: ${JSON.stringify(s)}`).toBe(gptTokens(s, enc).count)
      }
    }
  })
})

describe('gptTokens', () => {
  it('returns exact tokens with offsets covering the input', () => {
    const r = gptTokens('hello world')
    expect(r.count).toBeGreaterThan(0)
    expect(r.spans.map(s => s.text).join('')).toBe('hello world')
  })
  it('supports cl100k as an alternative encoding', () => {
    const a = gptTokens('hello world', 'o200k_base')
    const b = gptTokens('hello world', 'cl100k_base')
    expect(a.count).toBeGreaterThan(0)
    expect(b.count).toBeGreaterThan(0)
  })
  it('preserves the span invariant for emoji and accented text', () => {
    const samples = ['héllo wörld café', 'emoji 👋🏽 test 🎉👨‍👩‍👧‍👦 end', '日本語のテキスト', '𝕌nicode 𝔪ath']
    for (const text of samples) {
      for (const enc of ['o200k_base', 'cl100k_base'] as const) {
        const r = gptTokens(text, enc)
        expect(r.spans.map(s => s.text).join('')).toBe(text)
        // every span accounts for at least one token; multi-token spans carry ids
        const idTotal = r.spans.reduce((n, s) => n + (s.ids ? s.ids.length : 1), 0)
        expect(idTotal).toBe(r.count)
      }
    }
  })
  it('holds the span invariant for input containing a literal U+FFFD', () => {
    // Span-to-token attribution is best-effort around �, but concatenation must be exact.
    const text = 'literal � char and emoji 🎉� end'
    for (const enc of ['o200k_base', 'cl100k_base'] as const) {
      const r = gptTokens(text, enc)
      expect(r.spans.map(s => s.text).join('')).toBe(text)
      const idTotal = r.spans.reduce((n, s) => n + (s.ids ? s.ids.length : 1), 0)
      expect(idTotal).toBe(r.count)
    }
  })
  it('handles empty input', () => {
    const r = gptTokens('')
    expect(r.count).toBe(0)
    expect(r.spans).toEqual([])
  })
})
describe('claudeEstimate', () => {
  it('is gpt count × 1.15 rounded, with method stated', () => {
    const g = gptTokens('some text here').count
    expect(claudeEstimate('some text here')).toEqual({ count: Math.round(g * 1.15), method: 'gpt×1.15' })
  })
})
describe('cost', () => {
  it('computes cost from per-million pricing', () => {
    expect(cost(1_000_000, 2.5)).toBeCloseTo(2.5)
    expect(cost(500, 3)).toBeCloseTo(0.0015)
  })
})
describe('pricing.json', () => {
  it('carries an as_of date and per-model rates', () => {
    expect(pricing.as_of).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(pricing.models.length).toBeGreaterThanOrEqual(3)
    for (const m of pricing.models) {
      expect(m).toMatchObject({ id: expect.any(String), label: expect.any(String),
        provider: expect.any(String),
        input_per_mtok: expect.any(Number), output_per_mtok: expect.any(Number),
        exact: expect.any(Boolean) })
    }
  })
  it('marks GPT models exact and Claude models estimated', () => {
    for (const m of pricing.models) {
      expect(m.exact).toBe(m.provider === 'openai')
    }
  })
})
