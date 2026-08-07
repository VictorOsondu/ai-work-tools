import { describe, it, expect } from 'vitest'
import { renderPrintHtml } from './md-print'

describe('renderPrintHtml', () => {
  it('renders headings, paragraphs and lists', () => {
    const html = renderPrintHtml(
      '# Big heading\n\n## Smaller heading\n\nA plain paragraph of text.\n\n- first item\n- second item\n',
    )
    expect(html).toContain('<h1')
    expect(html).toContain('Big heading')
    expect(html).toContain('<h2')
    expect(html).toContain('Smaller heading')
    expect(html).toMatch(/<p>A plain paragraph of text\.<\/p>/)
    expect(html).toContain('<ul>')
    expect(html).toContain('<li>first item</li>')
    expect(html).toContain('<li>second item</li>')
  })

  it('escapes raw HTML in the markdown — never emits a script tag', () => {
    const html = renderPrintHtml('hello\n\n<script>alert(1)</script>\n\nbye')
    expect(html).not.toContain('<script')
    expect(html).toContain('&lt;script&gt;')
  })

  it('escapes inline HTML inside paragraphs', () => {
    const html = renderPrintHtml('hello <b onmouseover="alert(1)">bold</b> world')
    expect(html).not.toContain('<b onmouseover')
    expect(html).toContain('&lt;b')
  })

  it('keeps code blocks intact (angle brackets shown as text)', () => {
    const html = renderPrintHtml('```\nconst a = 1 < 2\n```\n')
    expect(html).toContain('<pre>')
    expect(html).toContain('1 &lt; 2')
  })

  it('takes the document title from the first heading', () => {
    const html = renderPrintHtml('Intro line\n\n## My Report\n\nBody text')
    expect(html).toContain('<title>My Report</title>')
  })

  it('escapes HTML in the extracted title', () => {
    const html = renderPrintHtml('# A <em>title</em>\n\nBody')
    expect(html).toContain('<title>A &lt;em&gt;title&lt;/em&gt;</title>')
  })

  it('falls back to "Document" when there is no heading', () => {
    const html = renderPrintHtml('Just a paragraph, no heading anywhere.')
    expect(html).toContain('<title>Document</title>')
  })

  it('neutralises javascript: link URLs — label survives as plain text', () => {
    const html = renderPrintHtml('[click me](javascript:alert(1))')
    expect(html).not.toMatch(/href="[^"]*javascript/i)
    expect(html).toContain('click me')
  })

  it('neutralises mixed-case and whitespace-obfuscated schemes', () => {
    const mixed = renderPrintHtml('[x](JaVaScRiPt:alert(1))')
    expect(mixed).not.toMatch(/href="[^"]*javascript/i)
    const tabbed = renderPrintHtml('[x](java\tscript:alert(1))')
    expect(tabbed).not.toMatch(/href="[^"]*(?:java\s*script|javascript)/i)
    const vbs = renderPrintHtml('[x](vbscript:msgbox(1))')
    expect(vbs).not.toMatch(/href="[^"]*vbscript/i)
    const dataHref = renderPrintHtml('[x](data:text/html,<script>alert(1)</script>)')
    expect(dataHref).not.toMatch(/href="[^"]*data:/i)
  })

  it('neutralises javascript: autolinks', () => {
    const html = renderPrintHtml('<javascript:alert(1)>')
    expect(html).not.toMatch(/href/i)
  })

  it('neutralises javascript: in reference-style link definitions', () => {
    const html = renderPrintHtml('[x][evil]\n\n[evil]: javascript:alert(1)')
    expect(html).not.toMatch(/href="[^"]*javascript/i)
    expect(html).toContain('x')
  })

  it('neutralises data: image sources — alt text survives', () => {
    const html = renderPrintHtml('![diagram](data:text/html,<script>alert(1)</script>)')
    expect(html).not.toMatch(/src="[^"]*data:/i)
    expect(html).not.toContain('<script')
    expect(html).toContain('diagram')
  })

  it('neutralises file: URLs', () => {
    const html = renderPrintHtml('[secrets](file:///etc/passwd)')
    expect(html).not.toMatch(/href="[^"]*file:/i)
  })

  it('keeps http, https, mailto, relative and anchor URLs working', () => {
    const html = renderPrintHtml(
      '[a](https://example.com/x) [b](http://example.com) [c](mailto:hi@example.com) [d](/docs/page) [e](#top)',
    )
    expect(html).toContain('href="https://example.com/x"')
    expect(html).toContain('href="http://example.com"')
    expect(html).toContain('href="mailto:hi@example.com"')
    expect(html).toContain('href="/docs/page"')
    expect(html).toContain('href="#top"')
  })

  it('emits rel="noopener noreferrer" on every rendered link', () => {
    const html = renderPrintHtml('[a](https://example.com) and [b](/local)')
    const anchors = html.match(/<a [^>]*>/g) ?? []
    expect(anchors.length).toBe(2)
    for (const a of anchors) expect(a).toContain('rel="noopener noreferrer"')
  })

  it('keeps https image sources working', () => {
    const html = renderPrintHtml('![alt text](https://example.com/pic.png "The title")')
    expect(html).toContain('src="https://example.com/pic.png"')
    expect(html).toContain('alt="alt text"')
  })

  it('wraps the output in a complete printable document with the print CSS', () => {
    const html = renderPrintHtml('# Hi')
    expect(html).toMatch(/^<!doctype html>/i)
    expect(html).toContain('<style>')
    expect(html).toContain('@page')
    expect(html).toContain('</body></html>')
    // The visible instruction line for the print flow.
    expect(html).toContain('Save as PDF')
  })
})
