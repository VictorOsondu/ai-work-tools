import { describe, it, expect } from 'vitest'
import { itemsToMarkdown } from './pdf-to-md'
const L = (str: string, x: number, y: number, size: number) => ({ str, x, y, size })

describe('itemsToMarkdown', () => {
  it('detects body size and promotes larger lines to headings', () => {
    const md = itemsToMarkdown([[
      L('Title', 72, 700, 24),
      L('Body text one.', 72, 660, 11), L('Body text two.', 72, 645, 11),
    ]])
    expect(md).toMatch(/^# Title\n\nBody text one\. Body text two\./)
  })
  it('ranks distinct heading sizes into levels', () => {
    const md = itemsToMarkdown([[
      L('H1', 72, 700, 24), L('H2', 72, 650, 17),
      L('body a', 72, 600, 11), L('body b', 72, 585, 11),
    ]])
    expect(md).toContain('# H1'); expect(md).toContain('## H2')
  })
  it('splits paragraphs on large y-gaps', () => {
    const md = itemsToMarkdown([[
      L('Para one.', 72, 700, 11), L('continues.', 72, 685, 11),
      L('Para two.', 72, 640, 11), L('and more.', 72, 625, 11),
    ]])
    expect(md).toBe('Para one. continues.\n\nPara two. and more.')
  })
  it('joins hyphenated line breaks', () => {
    const md = itemsToMarkdown([[L('conver-', 72, 700, 11), L('sion works', 72, 685, 11), L('and more text', 72, 670, 11)]])
    expect(md).toContain('conversion works')
  })
  it('converts bullet glyphs to list items', () => {
    const md = itemsToMarkdown([[L('• first', 72, 700, 11), L('• second', 72, 685, 11), L('plain text after', 72, 670, 11)]])
    expect(md).toContain('- first\n- second')
  })
  it('merges same-line items by x order', () => {
    const md = itemsToMarkdown([[L('world', 120, 700, 11), L('hello ', 72, 700.5, 11), L('tail line', 72, 680, 11)]])
    expect(md).toContain('hello world')
  })
  it('caps heading depth at ###', () => {
    const md = itemsToMarkdown([[
      L('A', 72, 700, 30), L('B', 72, 680, 24), L('C', 72, 660, 18), L('D', 72, 640, 14),
      L('body one', 72, 600, 11), L('body two', 72, 585, 11), L('body three', 72, 570, 11),
    ]])
    expect(md).toContain('# A'); expect(md).toContain('## B'); expect(md).toContain('### C'); expect(md).toContain('### D')
  })
  it('separates pages with a blank line', () => {
    const md = itemsToMarkdown([
      [L('page one text', 72, 700, 11), L('more of it', 72, 685, 11)],
      [L('page two text', 72, 700, 11), L('and more', 72, 685, 11)],
    ])
    expect(md).toContain('page one text more of it\n\npage two text and more')
  })
  it('returns empty string for no items', () => {
    expect(itemsToMarkdown([[]])).toBe('')
    expect(itemsToMarkdown([])).toBe('')
  })
  it('escapes leading ordered-list numbers without corrupting the text', () => {
    const md = itemsToMarkdown([[L('12. not a list', 72, 700, 11), L('body line here', 72, 685, 11), L('more body text', 72, 670, 11)]])
    expect(md).toContain('12\\. not a list body line here')
  })
  it('keeps a free-standing trailing hyphen (only joins after a word character)', () => {
    const md = itemsToMarkdown([[L('temp was -', 72, 700, 11), L('5 degrees', 72, 685, 11), L('more body text', 72, 670, 11)]])
    expect(md).toContain('temp was - 5 degrees')
  })
  it('still joins a hyphen directly after a word character', () => {
    const md = itemsToMarkdown([[L('word-', 72, 700, 11), L('join works', 72, 685, 11), L('more body text', 72, 670, 11)]])
    expect(md).toContain('wordjoin works')
  })
  it('escapes a body line starting with a backtick', () => {
    const md = itemsToMarkdown([[L('`code` sample', 72, 700, 11), L('body line here', 72, 685, 11), L('more body text', 72, 670, 11)]])
    expect(md).toContain('\\`code` sample')
  })
  it('escapes a body line starting with a plus sign', () => {
    const md = itemsToMarkdown([[L('+ item like', 72, 700, 11), L('body line here', 72, 685, 11), L('more body text', 72, 670, 11)]])
    expect(md).toContain('\\+ item like')
  })
  it('escapes leading paren-style ordered numbers', () => {
    const md = itemsToMarkdown([[L('1) item', 72, 700, 11), L('body line here', 72, 685, 11), L('more body text', 72, 670, 11)]])
    expect(md).toContain('1\\) item')
  })
  it('does not join lines ending in a double hyphen', () => {
    const md = itemsToMarkdown([[L('dashes --', 72, 700, 11), L('stay split', 72, 685, 11), L('more body text', 72, 670, 11)]])
    expect(md).toContain('dashes -- stay split')
  })
  it('treats en-dash followed by space as a bullet', () => {
    const md = itemsToMarkdown([[L('– first', 72, 700, 11), L('– second', 72, 685, 11), L('plain text after', 72, 670, 11)]])
    expect(md).toContain('- first\n- second')
  })
  it('keeps long large-type lines as body, not headings', () => {
    const long = 'x'.repeat(130)
    const md = itemsToMarkdown([[
      L(long, 72, 700, 24),
      L('body one', 72, 660, 11), L('body two', 72, 645, 11), L('body three', 72, 630, 11),
    ]])
    expect(md).not.toContain('# ')
    expect(md).toContain(long)
  })
  it('escapes markdown-significant leading characters in body text', () => {
    const md = itemsToMarkdown([[L('# not a heading', 72, 700, 11), L('body line here', 72, 685, 11), L('more body text', 72, 670, 11)]])
    expect(md).toContain('\\# not a heading')
  })
})
