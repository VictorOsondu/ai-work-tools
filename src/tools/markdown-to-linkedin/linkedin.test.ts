import { describe, it, expect } from 'vitest'
import { toLinkedIn, charCount, FOLD_DESKTOP, FOLD_MOBILE, MAX } from './linkedin'

describe('toLinkedIn', () => {
  it('maps **bold** to mathematical sans-serif bold', () => {
    expect(toLinkedIn('**Hi**')).toBe('𝗛𝗶')
  })
  it('maps *italic* using sans-serif italic (no h gap)', () => {
    expect(toLinkedIn('*h*')).toBe('𝘩')
  })
  it('maps ***bold italic***', () => {
    expect(toLinkedIn('***Hi***')).toBe('𝙃𝙞')
  })
  it('bolds digits in bold runs, leaves digits plain in italic runs', () => {
    expect(toLinkedIn('**2x**')).toBe('𝟮𝘅')
    expect(toLinkedIn('*2x*')).toBe('2𝘹')
  })
  it('passes punctuation through unstyled inside runs', () => {
    expect(toLinkedIn('**a-b!**')).toBe('𝗮-𝗯!')
  })
  it('converts list markers to bullets', () => {
    expect(toLinkedIn('- one\n- two')).toBe('• one\n• two')
    expect(toLinkedIn('* three')).toBe('• three')
  })
  it('unwraps [text](url) as text (url)', () => {
    expect(toLinkedIn('[docs](https://x.y)')).toBe('docs (https://x.y)')
  })
  it('turns headings into bold lines', () => {
    expect(toLinkedIn('# Title')).toBe('𝗧𝗶𝘁𝗹𝗲')
    expect(toLinkedIn('## Sub heading')).toBe('𝗦𝘂𝗯 𝗵𝗲𝗮𝗱𝗶𝗻𝗴')
  })
  it('leaves plain text and bare URLs untouched', () => {
    expect(toLinkedIn('plain https://a.b text')).toBe('plain https://a.b text')
  })
  it('handles nested styles inside a list item', () => {
    expect(toLinkedIn('- **bold** item')).toBe('• 𝗯𝗼𝗹𝗱 item')
  })

  // Extra coverage
  it('handles ### heading and full A-Z/digit bold coverage', () => {
    expect(toLinkedIn('### Az09')).toBe('𝗔𝘇𝟬𝟵')
  })
  it('bolds digits in bold-italic runs', () => {
    expect(toLinkedIn('***a1***')).toBe('𝙖𝟭')
  })
  it('keeps multiple inline styles on one line independent', () => {
    expect(toLinkedIn('**b** and *i*')).toBe('𝗯 and 𝘪')
  })
  it('styles inside a heading are irrelevant — whole line is bold only if plain', () => {
    expect(toLinkedIn('#NoSpace')).toBe('#NoSpace') // hashtag, not a heading
  })
  it('does not treat #### as a heading', () => {
    expect(toLinkedIn('#### Deep')).toBe('#### Deep')
  })
  it('preserves empty lines and multi-line structure', () => {
    expect(toLinkedIn('# T\n\n- a')).toBe('𝗧\n\n• a')
  })
  it('link inside a list item', () => {
    expect(toLinkedIn('- [a](https://b.c)')).toBe('• a (https://b.c)')
  })
  it('lone asterisks without a closing pair pass through', () => {
    expect(toLinkedIn('2 * 3')).toBe('2 * 3')
  })

  // URL protection — URLs are never Unicode-styled (styled URLs break as links)
  it('keeps the URL plain when a heading contains a link', () => {
    expect(toLinkedIn('# [docs](https://x.y)')).toBe('𝗱𝗼𝗰𝘀 (https://x.y)')
  })
  it('keeps the URL plain when a bold run contains a link (label styled)', () => {
    expect(toLinkedIn('**see [docs](https://x.y)**')).toBe('𝘀𝗲𝗲 𝗱𝗼𝗰𝘀 (https://x.y)')
  })
  it('keeps a bare URL plain inside a bold run', () => {
    expect(toLinkedIn('**go https://a.b now**')).toBe('𝗴𝗼 https://a.b 𝗻𝗼𝘄')
  })

  // Italic left-flanking + letter guard — arithmetic must not lose asterisks
  it('leaves arithmetic like 3*4*5 unchanged', () => {
    expect(toLinkedIn('3*4*5')).toBe('3*4*5')
  })
  it('still italicises *word*', () => {
    expect(toLinkedIn('*word*')).toBe('𝘸𝘰𝘳𝘥')
  })
  it('does not swallow stray marker asterisks into a run', () => {
    expect(toLinkedIn('****Hi****')).toBe('*𝙃𝙞*')
  })
})

describe('charCount', () => {
  it('counts astral-plane characters as single code points', () => {
    expect(charCount('𝗛𝗶')).toBe(2)
  })
  it('counts plain ASCII normally', () => {
    expect(charCount('abc')).toBe(3)
  })
  it('exports limits', () => {
    expect(FOLD_DESKTOP).toBe(210)
    expect(FOLD_MOBILE).toBe(140)
    expect(MAX).toBe(3000)
  })
})
