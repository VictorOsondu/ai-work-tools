import { describe, it, expect } from 'vitest'
import {
  detect,
  scrub,
  restore,
  RULES,
  nhsChecksumOk,
  luhnOk,
  ibanChecksumOk,
} from './scrub'

/** Test identifiers only: constructed to satisfy their checksums. */
const NHS = '943 476 5919' // valid mod-11
const CARD = '4111 1111 1111 1111' // the standard Visa test number
const IBAN = 'GB82 WEST 1234 5698 7654 32' // the standard UK IBAN example

describe('validators', () => {
  it('accepts a valid NHS number and rejects a mistyped one', () => {
    expect(nhsChecksumOk(NHS)).toBe(true)
    expect(nhsChecksumOk('943 476 5918')).toBe(false)
    expect(nhsChecksumOk('123')).toBe(false)
  })

  it('accepts a Luhn-valid card and rejects a wrong digit', () => {
    expect(luhnOk(CARD)).toBe(true)
    expect(luhnOk('4111 1111 1111 1112')).toBe(false)
  })

  it('accepts a mod-97 IBAN and rejects a corrupted one', () => {
    expect(ibanChecksumOk(IBAN)).toBe(true)
    expect(ibanChecksumOk('GB82 WEST 1234 5698 7654 33')).toBe(false)
  })
})

describe('detection', () => {
  it('finds an email, a postcode and a phone number', () => {
    const text = 'Write to sam@example.com or ring 020 7946 0958. We are at SW1A 1AA.'
    const categories = detect(text).map((m) => m.category)
    expect(categories).toContain('EMAIL')
    expect(categories).toContain('PHONE')
    expect(categories).toContain('POSTCODE')
  })

  it('only reports validated identifiers when the checksum passes', () => {
    expect(detect(`NHS ${NHS}`).some((m) => m.category === 'NHS_NUMBER')).toBe(true)
    expect(detect('NHS 943 476 5918').some((m) => m.category === 'NHS_NUMBER')).toBe(false)
    expect(detect(`Card ${CARD}`).some((m) => m.category === 'CARD_NUMBER')).toBe(true)
    expect(detect('Card 4111 1111 1111 1112').some((m) => m.category === 'CARD_NUMBER')).toBe(
      false,
    )
  })

  /**
   * The single most important behaviour: an unanchored capitalised word is
   * never a name. Without this the tool redacts half of ordinary prose.
   */
  it('never matches a name from a bare capitalised word', () => {
    const prose =
      'Mark the box in Brown Street. Rose early on Monday. April in Paris is Lovely, and Will agreed.'
    expect(detect(prose).filter((m) => m.category === 'NAME')).toEqual([])
  })

  it('matches a name after an honorific, but not the honorific itself', () => {
    const matches = detect('Please call Dr Sarah Okafor tomorrow.')
    expect(matches).toHaveLength(1)
    expect(matches[0].category).toBe('NAME')
    expect(matches[0].value).toBe('Sarah Okafor')
  })

  it('matches a name after a field label', () => {
    const matches = detect('Patient: Jane Doe\nName: Ade Balogun')
    expect(matches.map((m) => m.value)).toEqual(['Jane Doe', 'Ade Balogun'])
  })

  it('only takes a date of birth when it is labelled as one', () => {
    expect(detect('DOB: 03/04/1988').map((m) => m.category)).toContain('DATE_OF_BIRTH')
    expect(detect('The meeting is on 03/04/2026.').map((m) => m.category)).not.toContain(
      'DATE_OF_BIRTH',
    )
  })

  it('returns matches in document order, without overlaps', () => {
    const matches = detect(`Dr Jane Doe, jane@example.com, NHS ${NHS}`)
    for (let i = 1; i < matches.length; i++) {
      expect(matches[i].start).toBeGreaterThanOrEqual(matches[i - 1].end)
    }
  })

  it('honours disabled rules', () => {
    const text = 'sam@example.com'
    expect(detect(text)).toHaveLength(1)
    expect(detect(text, ['email'])).toHaveLength(0)
  })

  it('finds nothing in text that has nothing to find', () => {
    expect(detect('The quarterly report is attached for review.')).toEqual([])
  })

  it('is stable across repeated calls (global regex state is reset)', () => {
    const text = 'a@b.co and c@d.co'
    expect(detect(text)).toHaveLength(detect(text).length)
    expect(detect(text)).toHaveLength(2)
  })
})

describe('scrubbing', () => {
  it('replaces values with numbered placeholders and reports counts', () => {
    const { text, counts, mapping } = scrub('Email sam@example.com or ada@example.com')
    expect(text).toBe('Email [EMAIL_1] or [EMAIL_2]')
    expect(counts.EMAIL).toBe(2)
    expect(mapping.get('[EMAIL_1]')).toBe('sam@example.com')
  })

  it('gives the same value the same placeholder every time', () => {
    const { text, counts } = scrub('sam@example.com wrote. Reply to sam@example.com.')
    expect(text).toBe('[EMAIL_1] wrote. Reply to [EMAIL_1].')
    expect(counts.EMAIL).toBe(1)
  })

  it('can remove rather than substitute', () => {
    const { text, mapping } = scrub('Contact sam@example.com', 'remove')
    expect(text).toBe('Contact [EMAIL]')
    expect(mapping.size).toBe(0)
  })

  it('leaves the surrounding text byte-for-byte intact', () => {
    const original = 'Line one.\n\n  Indented: Dr Jane Doe  \nEnd.'
    const { text, mapping } = scrub(original)
    expect(restore(text, mapping)).toBe(original)
  })

  it('round-trips through an assistant’s reply', () => {
    const original = 'Draft a reply to Dr Jane Doe at jane@example.com about SW1A 1AA.'
    const { text, mapping } = scrub(original)
    expect(text).not.toContain('jane@example.com')
    // What an assistant might send back, reusing the placeholders.
    const reply = 'Dear [NAME_1], thank you. I will write to [EMAIL_1] about [POSTCODE_1].'
    expect(restore(reply, mapping)).toBe(
      'Dear Jane Doe, thank you. I will write to jane@example.com about SW1A 1AA.',
    )
  })

  it('leaves a reply that mentions no placeholder untouched', () => {
    const { mapping } = scrub('Dr Jane Doe')
    expect(restore('Nothing to substitute here.', mapping)).toBe('Nothing to substitute here.')
  })

  it('numbers each category independently', () => {
    const { text } = scrub('Dr Jane Doe (jane@example.com) and Dr Ade Balogun (ade@example.com)')
    expect(text).toContain('[NAME_1]')
    expect(text).toContain('[NAME_2]')
    expect(text).toContain('[EMAIL_1]')
    expect(text).toContain('[EMAIL_2]')
  })

  it('does nothing to text with nothing in it', () => {
    const original = 'A perfectly ordinary sentence.'
    expect(scrub(original).text).toBe(original)
  })
})

describe('rule metadata', () => {
  it('gives every rule a distinct id, a label and an honest description', () => {
    const ids = RULES.map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const rule of RULES) {
      expect(rule.label.length).toBeGreaterThan(3)
      expect(rule.description.length).toBeGreaterThan(20)
      expect(['validated', 'high', 'medium']).toContain(rule.confidence)
    }
  })

  it('marks a rule as validated only when it actually validates', () => {
    for (const rule of RULES) {
      if (rule.confidence === 'validated') expect(rule.validate, rule.id).toBeTruthy()
    }
  })

  it('uses global patterns, so matchAll finds every occurrence', () => {
    for (const rule of RULES) expect(rule.pattern.flags, rule.id).toContain('g')
  })
})
