// Markdown subset → LinkedIn-ready Unicode text.
// Pure module: no DOM, no imports.
//
// Mathematical Sans-Serif variants are used throughout — they render most
// consistently on LinkedIn. Sans-serif italic is also gap-free: unlike the
// serif italic block (which omits 'h' in favour of U+210E PLANCK CONSTANT),
// every a-z code point exists, so no special-casing is needed.
//
// URLs are never styled: styled code points break LinkedIn's link detection,
// so links and bare URLs are swapped for private-use sentinels before any
// styling pass (headings included) and restored verbatim afterwards.

export const FOLD_DESKTOP = 210
export const FOLD_MOBILE = 140
export const MAX = 3000

interface StyleBases {
  upper: number // base code point for 'A'
  lower: number // base code point for 'a'
  digit?: number // base code point for '0'
}

const BOLD: StyleBases = { upper: 0x1d5d4, lower: 0x1d5ee, digit: 0x1d7ec }
const ITALIC: StyleBases = { upper: 0x1d608, lower: 0x1d622 } // Unicode has no italic digits
// Unicode has no bold-italic digit block either, so bold-italic runs reuse
// the sans-serif bold digits (U+1D7EC).
const BOLD_ITALIC: StyleBases = { upper: 0x1d63c, lower: 0x1d656, digit: 0x1d7ec }

function buildMap(bases: StyleBases): Map<string, string> {
  const map = new Map<string, string>()
  for (let i = 0; i < 26; i++) {
    map.set(String.fromCharCode(65 + i), String.fromCodePoint(bases.upper + i))
    map.set(String.fromCharCode(97 + i), String.fromCodePoint(bases.lower + i))
  }
  if (bases.digit !== undefined) {
    for (let i = 0; i < 10; i++) {
      map.set(String.fromCharCode(48 + i), String.fromCodePoint(bases.digit + i))
    }
  }
  return map
}

const BOLD_MAP = buildMap(BOLD)
const ITALIC_MAP = buildMap(ITALIC)
const BOLD_ITALIC_MAP = buildMap(BOLD_ITALIC)

function style(text: string, map: Map<string, string>): string {
  return [...text].map((ch) => map.get(ch) ?? ch).join('')
}

const LINK_RE = /\[([^\]]+)\]\(([^)]+)\)/g
const BARE_URL_RE = /https?:\/\/\S+/g
// Run edges exclude whitespace AND '*' so stray marker asterisks
// (e.g. ****Hi****) are never swallowed into a styled run.
const BOLD_ITALIC_RE = /\*\*\*([^\s*](?:[^*]*[^\s*])?)\*\*\*/g
const BOLD_RE = /\*\*([^\s*](?:[^*]*[^\s*])?)\*\*/g
// Italic additionally requires a left-flanking opener (start or whitespace)
// and — checked at replace time — at least one letter in the run: digits have
// no italic map, so without the guard arithmetic like 3*4*5 would silently
// lose its asterisks.
const ITALIC_RE = /(?<=^|\s)\*([^\s*](?:[^*]*[^\s*])?)\*/g

// Private Use Area — untouched by every style map, so sentinels survive styling.
const SENTINEL_BASE = 0xe000
const SENTINEL_RE = /[\uE000-\uF8FF]/g

function protectUrls(line: string): { text: string; urls: string[] } {
  const urls: string[] = []
  const stash = (url: string): string => {
    urls.push(url)
    return String.fromCharCode(SENTINEL_BASE + urls.length - 1)
  }
  // Links first (their URL part disappears into a sentinel — the label stays
  // inline and may be styled by surrounding context), then remaining bare URLs.
  const text = line
    .replace(LINK_RE, (_, label: string, url: string) => `${label} (${stash(url)})`)
    .replace(BARE_URL_RE, (url) => stash(url))
  return { text, urls }
}

function restoreUrls(text: string, urls: string[]): string {
  if (urls.length === 0) return text
  return text.replace(SENTINEL_RE, (ch) => urls[ch.charCodeAt(0) - SENTINEL_BASE] ?? ch)
}

function inline(text: string): string {
  return text
    .replace(BOLD_ITALIC_RE, (_, t: string) => style(t, BOLD_ITALIC_MAP))
    .replace(BOLD_RE, (_, t: string) => style(t, BOLD_MAP))
    .replace(ITALIC_RE, (m, t: string) => (/[A-Za-z]/.test(t) ? style(t, ITALIC_MAP) : m))
}

function convertLine(line: string): string {
  const { text, urls } = protectUrls(line)
  const heading = /^#{1,3} (.*)$/.exec(text)
  if (heading) return restoreUrls(style(heading[1], BOLD_MAP), urls)
  const list = /^(?:[-*]) (.*)$/.exec(text)
  if (list) return restoreUrls('• ' + inline(list[1]), urls)
  return restoreUrls(inline(text), urls)
}

export function toLinkedIn(markdown: string): string {
  return markdown.split('\n').map(convertLine).join('\n')
}

export function charCount(s: string): number {
  return [...s].length
}
