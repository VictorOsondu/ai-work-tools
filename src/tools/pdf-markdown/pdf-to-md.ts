/**
 * Heuristic conversion of positioned PDF text items to Markdown.
 *
 * Pure module — no pdf.js imports. Task 19 adapts pdf.js getTextContent
 * items into {@link TextItem} (x = transform[4], y = transform[5],
 * size = transform[3]) and feeds them here per page.
 *
 * Heuristics (single-column v1):
 * - Lines are grouped by y within a tolerance of 0.3 × font size.
 * - Body size = char-count-weighted mode of rounded sizes across all pages.
 * - Lines whose dominant size ≥ body × 1.15 (and ≤ 120 chars) are headings;
 *   distinct heading sizes rank into #, ##, ### (deeper sizes clamp to ###).
 * - Paragraphs split when the y-gap between body lines exceeds 1.6 × the
 *   page's median line gap (no splitting when a page has fewer than 2 gaps).
 * - A line ending in a single hyphen directly after a letter/digit joins the
 *   next line without a space (free-standing " -" and "--" are preserved).
 * - Bullet glyphs (•, ◦, ▪, –, −, or "- ") become Markdown list items.
 * - Body paragraphs starting with Markdown-significant characters
 *   (#, >, -, *, +, `, "N." / "N)") are escaped.
 *
 * Known v1 limitations:
 * - Multi-line titles emit one heading per PDF line (e.g. a two-line title
 *   becomes two "#" lines). A same-size-adjacent-lines merge pre-pass is the
 *   designated v1.1 fix.
 * - Large-type pull-quotes get promoted to headings — size is the only
 *   signal; the same merge pre-pass (plus line-count/length checks) would
 *   demote most of them.
 * - RTL text runs come out in visual order, not logical order.
 * - The 0.3 × size y-tolerance can merge separate lines in very tight
 *   leading (line spacing < ~30% of the font size).
 */

export interface TextItem {
  str: string
  x: number
  y: number
  size: number
}

interface Line {
  y: number
  text: string
  /** Char-count-weighted dominant rounded font size of the line. */
  size: number
}

const HEADING_RATIO = 1.15
const MAX_HEADING_CHARS = 120
const LINE_Y_TOLERANCE = 0.3
const PARAGRAPH_GAP_RATIO = 1.6
const MAX_HEADING_DEPTH = 3

const BULLET_RE = /^(?:[•◦▪]|[–−](?=\s)|-(?= ))\s*/

/** Char-count-weighted mode of rounded sizes. Returns 0 when empty. */
function weightedModeSize(entries: Iterable<{ size: number; chars: number }>): number {
  const weights = new Map<number, number>()
  for (const { size, chars } of entries) {
    const key = Math.round(size)
    weights.set(key, (weights.get(key) ?? 0) + Math.max(chars, 1))
  }
  let best = 0
  let bestWeight = -1
  for (const [size, weight] of weights) {
    if (weight > bestWeight || (weight === bestWeight && size < best)) {
      best = size
      bestWeight = weight
    }
  }
  return bestWeight < 0 ? 0 : best
}

/** Group a page's items into lines: y-desc order, items x-asc within a line. */
function buildLines(items: TextItem[]): Line[] {
  const sorted = items
    .filter((it) => it.str.trim().length > 0)
    .sort((a, b) => b.y - a.y || a.x - b.x)

  const groups: TextItem[][] = []
  let current: TextItem[] = []
  let currentY = Number.NaN
  for (const item of sorted) {
    const tol = Math.max(item.size, current[0]?.size ?? 0) * LINE_Y_TOLERANCE
    if (current.length > 0 && Math.abs(item.y - currentY) <= tol) {
      current.push(item)
    } else {
      if (current.length > 0) groups.push(current)
      current = [item]
      currentY = item.y
    }
  }
  if (current.length > 0) groups.push(current)

  return groups.map((group) => {
    const ordered = [...group].sort((a, b) => a.x - b.x)
    const text = ordered.map((it) => it.str.trim()).filter(Boolean).join(' ')
    return {
      y: currentLineY(ordered),
      text,
      size: weightedModeSize(ordered.map((it) => ({ size: it.size, chars: it.str.length }))),
    }
  })
}

function currentLineY(group: TextItem[]): number {
  return group.reduce((sum, it) => sum + it.y, 0) / group.length
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** Escape a leading Markdown-significant character on a body paragraph. */
function escapeBodyStart(text: string): string {
  if (/^[#>*+`-]/.test(text)) return '\\' + text
  const ordered = /^(\d+)([.)])/.exec(text)
  if (ordered) return `${ordered[1]}\\${ordered[2]}${text.slice(ordered[0].length)}`
  return text
}

/** Join paragraph lines, gluing hyphenated line breaks without a space. */
function joinParagraph(lines: string[]): string {
  let out = ''
  for (const line of lines) {
    if (out === '') {
      out = line
    } else if (/[\p{L}\p{N}]-$/u.test(out)) {
      out = out.slice(0, -1) + line
    } else {
      out += ' ' + line
    }
  }
  return out
}

export function itemsToMarkdown(pages: TextItem[][]): string {
  const pageLines = pages.map(buildLines)

  const bodySize = weightedModeSize(
    pageLines.flat().map((line) => ({ size: line.size, chars: line.text.length })),
  )

  // Rank distinct heading sizes (descending) into #, ##, ### (clamped).
  const headingSizes = [
    ...new Set(
      pageLines
        .flat()
        .filter((l) => isHeading(l, bodySize))
        .map((l) => l.size),
    ),
  ].sort((a, b) => b - a)
  const levelOf = (size: number) =>
    Math.min(headingSizes.indexOf(size) + 1, MAX_HEADING_DEPTH)

  const pageBlocks = pageLines.map((lines) => {
    if (lines.length === 0) return ''

    const gaps: number[] = []
    for (let i = 1; i < lines.length; i++) gaps.push(lines[i - 1].y - lines[i].y)
    const gapThreshold =
      gaps.length >= 2 ? median(gaps) * PARAGRAPH_GAP_RATIO : Number.POSITIVE_INFINITY

    const blocks: string[] = []
    let paragraph: string[] = []
    let listItems: string[] = []

    const flushParagraph = () => {
      if (paragraph.length > 0) {
        blocks.push(escapeBodyStart(joinParagraph(paragraph)))
        paragraph = []
      }
    }
    const flushList = () => {
      if (listItems.length > 0) {
        blocks.push(listItems.map((item) => `- ${item}`).join('\n'))
        listItems = []
      }
    }

    lines.forEach((line, i) => {
      if (isHeading(line, bodySize)) {
        flushParagraph()
        flushList()
        blocks.push(`${'#'.repeat(levelOf(line.size))} ${line.text}`)
        return
      }
      const bullet = BULLET_RE.exec(line.text)
      if (bullet) {
        flushParagraph()
        listItems.push(line.text.slice(bullet[0].length))
        return
      }
      flushList()
      if (paragraph.length > 0 && lines[i - 1].y - line.y > gapThreshold) {
        flushParagraph()
      }
      paragraph.push(line.text)
    })
    flushParagraph()
    flushList()

    return blocks.join('\n\n')
  })

  return pageBlocks.filter((block) => block.length > 0).join('\n\n')
}

function isHeading(line: Line, bodySize: number): boolean {
  return (
    bodySize > 0 &&
    line.size >= bodySize * HEADING_RATIO &&
    line.text.length <= MAX_HEADING_CHARS
  )
}
