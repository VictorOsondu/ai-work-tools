/**
 * Markdown → printable HTML document (the "Markdown → PDF" flow).
 *
 * Pure function: markdown string in, complete standalone HTML document out.
 * The page code opens it in a new same-origin window and triggers the
 * browser's print dialogue — the returned HTML deliberately contains NO
 * script (the caller appends the tiny auto-print snippet), so it stays
 * testable as a pure value.
 *
 * SECURITY: although the input is the user's own text in a same-origin
 * window, raw HTML in the markdown is never emitted as markup. A dedicated
 * Marked instance overrides the `html` renderer (block AND inline tokens) to
 * escape the raw source, so `<script>` and friends render as visible text.
 * Code blocks are untouched — marked escapes those correctly itself. Link
 * and image renderers are also overridden so only allowlisted URL schemes
 * ever reach an href/src (see {@link safeUrl}).
 */
import { Marked } from 'marked'
import printCss from './print.css?raw'

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * URL allowlist for link hrefs and image srcs. Returns the trimmed URL when
 * safe, null otherwise. Safe = http:, https:, mailto:, or scheme-less
 * (relative paths, #anchors, protocol-relative). The scheme probe strips ALL
 * whitespace/control characters first, because browsers ignore them inside a
 * scheme (`java\tscript:` executes as `javascript:`), and matches
 * case-insensitively. Everything else — javascript:, data:, vbscript:,
 * file:, blob:, custom schemes — is rejected.
 */
function safeUrl(raw: string | null | undefined): string | null {
  if (raw == null) return null
  const trimmed = raw.trim()
  const probe = trimmed.replace(/[\u0000-\u0020\u007f]/g, '').toLowerCase()
  const scheme = /^[a-z][a-z0-9+.-]*:/.exec(probe)
  if (!scheme) return trimmed // relative path, #anchor or //host — no scheme
  return /^(?:https?|mailto):$/.test(scheme[0]) ? trimmed : null
}

/** Dedicated instance so the overrides never leak into other marked users. */
const printMarked = new Marked({
  async: false,
  renderer: {
    html({ text }) {
      return escapeHtml(text)
    },
    link(token) {
      const label = this.parser.parseInline(token.tokens)
      const href = safeUrl(token.href)
      if (href === null) return label // unsafe scheme — label as plain text
      const title = token.title ? ` title="${escapeHtml(token.title)}"` : ''
      // noopener/noreferrer: links clicked from the print window must not
      // get a handle on it (or leak its URL as a referrer).
      return `<a href="${escapeHtml(href)}"${title} rel="noopener noreferrer">${label}</a>`
    },
    image(token) {
      const src = safeUrl(token.href)
      if (src === null) return escapeHtml(token.text) // alt text only
      const title = token.title ? ` title="${escapeHtml(token.title)}"` : ''
      return `<img src="${escapeHtml(src)}" alt="${escapeHtml(token.text)}"${title}>`
    },
  },
})

/** First ATX heading's text, or null. Trailing closing #s are stripped. */
function firstHeading(md: string): string | null {
  const m = /^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(md)
  return m ? m[1] : null
}

export function renderPrintHtml(md: string): string {
  const body = printMarked.parse(md, { async: false }) as string
  const title = firstHeading(md) ?? 'Document'
  return (
    '<!doctype html><html lang="en-GB"><head><meta charset="utf-8">' +
    `<title>${escapeHtml(title)}</title>` +
    `<style>${printCss}</style></head><body>` +
    '<p class="print-note">Choose &lsquo;Save as PDF&rsquo; in the print dialogue.' +
    ' This page was generated on your device &mdash; nothing was uploaded.</p>' +
    `<main>${body}</main>` +
    '</body></html>'
  )
}
