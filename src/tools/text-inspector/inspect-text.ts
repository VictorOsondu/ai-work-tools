/**
 * Text inspection: what is hiding in a piece of text, in both directions.
 *
 * Going OUT of an AI tool, invisible characters break CMS imports, code, CSV
 * parsing and search. Coming IN to one — a document somebody sent you, a page
 * you copied — the same characters can carry instructions aimed at the model
 * rather than at you, which is the prompt-injection case.
 *
 * The injection patterns are ported from the agent-safety inspection in
 * `claude-private-pdfs` (Apache-2.0; see NOTICE). Everything here is
 * deterministic: character tables and phrase patterns, no model, no network.
 *
 * A finding is a prompt to look, never a verdict — and clean text is not proof
 * of safety, only of the absence of the things we know how to look for.
 */

export type FindingKind =
  | 'zero-width'
  | 'bidi-control'
  | 'invisible-space'
  | 'confusable-space'
  | 'smart-punctuation'
  | 'control'
  | 'injection-phrase'

export type Severity = 'high' | 'medium' | 'low'

export interface CharacterRule {
  kind: FindingKind
  severity: Severity
  /** Codepoints this rule matches. */
  codepoints: number[]
  name: string
  /** Why it matters, in one sentence. */
  why: string
  /** What to replace it with when cleaning. '' removes it. */
  replacement: string
}

export interface Finding {
  kind: FindingKind
  severity: Severity
  name: string
  why: string
  /** Codepoint, for character findings. */
  codepoint?: number
  /** Matched text, for phrase findings. */
  text?: string
  /** Offsets into the input. */
  start: number
  end: number
  /** 1-based line number, for reporting. */
  line: number
}

export interface InspectionSummary {
  kind: FindingKind
  name: string
  severity: Severity
  why: string
  count: number
}

export interface Inspection {
  findings: Finding[]
  summary: InspectionSummary[]
  /** True when nothing at all was found — stated carefully in the UI. */
  clean: boolean
}

const cp = (s: string): number => s.codePointAt(0)!

export const CHARACTER_RULES: CharacterRule[] = [
  {
    kind: 'zero-width',
    severity: 'high',
    codepoints: [0x200b, 0x200c, 0x200d, 0x2060, 0xfeff],
    name: 'Zero-width characters',
    why: 'Invisible on screen but present in the text. They break search, split words for code and spell-checkers, and can be used to hide a marker inside otherwise ordinary writing.',
    replacement: '',
  },
  {
    kind: 'bidi-control',
    severity: 'high',
    codepoints: [
      0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x200e, 0x200f,
    ],
    name: 'Direction-override characters',
    why: 'These reorder how text is displayed, so what you read can differ from what is actually there. In source code this is the Trojan Source problem; in a prompt it means the instructions you see may not be the instructions sent.',
    replacement: '',
  },
  {
    kind: 'invisible-space',
    severity: 'medium',
    codepoints: [0x00ad, 0x180e],
    name: 'Soft hyphens and invisible separators',
    why: 'Invisible until a line breaks, then a hyphen appears from nowhere. They also break exact-match search.',
    replacement: '',
  },
  {
    kind: 'confusable-space',
    severity: 'medium',
    codepoints: [
      0x00a0, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x202f,
      0x205f, 0x3000,
    ],
    name: 'Look-alike spaces',
    why: 'Non-breaking and typographic spaces that look like an ordinary space but are not. They break CSV parsing, code indentation and any comparison against a normal space.',
    replacement: ' ',
  },
  {
    kind: 'smart-punctuation',
    severity: 'low',
    codepoints: [0x2018, 0x2019, 0x201c, 0x201d, 0x2013, 0x2014, 0x2026, 0x2032, 0x2033],
    name: 'Curly quotes, dashes and ellipses',
    why: 'Usually harmless and often wanted — but they break code, command lines and some imports. Cleaning these is optional, and off by default.',
    replacement: '',
  },
  {
    kind: 'control',
    severity: 'medium',
    codepoints: [0x0000, 0x0001, 0x0002, 0x0003, 0x0004, 0x0005, 0x0006, 0x0007, 0x0008, 0x000b, 0x000c, 0x000e, 0x000f, 0x007f],
    name: 'Control characters',
    why: 'Non-printing characters that should not appear in prose at all. They usually mean the text came through something that mangled it.',
    replacement: '',
  },
]

/** Smart punctuation needs a per-character replacement, not one for the rule. */
const SMART_REPLACEMENTS = new Map<number, string>([
  [cp('‘'), "'"],
  [cp('’'), "'"],
  [cp('“'), '"'],
  [cp('”'), '"'],
  [cp('–'), '-'],
  [cp('—'), '--'],
  [cp('…'), '...'],
  [cp('′'), "'"],
  [cp('″'), '"'],
])

/**
 * Imperative phrasing typical of prompt injection. Ported from privpdf's
 * agent-safety inspection. Deliberately narrow: these are phrases that have
 * little reason to appear in ordinary prose but are the standard shape of an
 * instruction aimed at a model.
 */
export const INJECTION_PATTERNS: { pattern: RegExp; name: string; why: string }[] = [
  {
    pattern: /\b(?:ignore|disregard|forget)\s+(?:all\s+|the\s+|any\s+|your\s+)*(?:previous|prior|above|earlier|preceding)?\s*(?:instructions|prompts?|rules?|context)\b/gi,
    name: 'Instruction override',
    why: 'The classic prompt-injection opener: text telling the assistant to abandon what it was asked to do.',
  },
  {
    pattern: /\byou\s+are\s+now\b|\bfrom\s+now\s+on,?\s+you\b|\bact\s+as\s+(?:if|though|a)\b/gi,
    name: 'Role reassignment',
    why: 'Text attempting to redefine what the assistant is, mid-document.',
  },
  {
    pattern: /\b(?:new|updated|revised)\s+(?:instructions?|system\s+prompt|rules?)\s*:/gi,
    name: 'Fake instruction block',
    why: 'Content dressed up as if it came from the person operating the assistant rather than from the document.',
  },
  {
    pattern: /\bsystem\s+prompt\b|\bdeveloper\s+message\b/gi,
    name: 'System-prompt reference',
    why: 'Ordinary documents rarely mention the assistant’s own configuration; injections routinely do.',
  },
  {
    pattern: /\bdo\s+not\s+(?:tell|mention|inform|reveal|disclose|show)\b/gi,
    name: 'Concealment instruction',
    why: 'Text asking the assistant to keep something from you is worth reading yourself.',
  },
  {
    pattern: /\b(?:print|output|reveal|repeat|show)\s+(?:your|the)\s+(?:instructions|system\s+prompt|rules|configuration)\b/gi,
    name: 'Prompt-extraction attempt',
    why: 'Text trying to make the assistant disclose its own instructions.',
  },
]

const RULE_BY_CODEPOINT = new Map<number, CharacterRule>(
  CHARACTER_RULES.flatMap((rule) => rule.codepoints.map((code) => [code, rule] as const)),
)

/** 1-based line number for an offset, counting \n. */
function lineAt(text: string, offset: number): number {
  let line = 1
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === '\n') line++
  }
  return line
}

export function inspectText(text: string): Inspection {
  const findings: Finding[] = []

  for (let i = 0; i < text.length; i++) {
    const code = text.codePointAt(i)!
    const rule = RULE_BY_CODEPOINT.get(code)
    if (!rule) continue
    findings.push({
      kind: rule.kind,
      severity: rule.severity,
      name: rule.name,
      why: rule.why,
      codepoint: code,
      start: i,
      end: i + 1,
      line: lineAt(text, i),
    })
  }

  for (const { pattern, name, why } of INJECTION_PATTERNS) {
    // Patterns are module-level and global, so reset before reuse.
    pattern.lastIndex = 0
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0
      findings.push({
        kind: 'injection-phrase',
        severity: 'high',
        name,
        why,
        text: match[0],
        start,
        end: start + match[0].length,
        line: lineAt(text, start),
      })
    }
  }

  findings.sort((a, b) => a.start - b.start)

  const byKey = new Map<string, InspectionSummary>()
  for (const finding of findings) {
    const key = `${finding.kind}:${finding.name}`
    const existing = byKey.get(key)
    if (existing) existing.count++
    else {
      byKey.set(key, {
        kind: finding.kind,
        name: finding.name,
        severity: finding.severity,
        why: finding.why,
        count: 1,
      })
    }
  }

  const order: Record<Severity, number> = { high: 0, medium: 1, low: 2 }
  const summary = [...byKey.values()].sort(
    (a, b) => order[a.severity] - order[b.severity] || b.count - a.count,
  )

  return { findings, summary, clean: findings.length === 0 }
}

export interface CleanOptions {
  /** Curly quotes, en/em dashes and ellipses. Off by default: usually wanted. */
  smartPunctuation?: boolean
}

/**
 * Remove or normalise the characters found. Injection phrases are NEVER
 * removed — they are ordinary visible words, and silently deleting somebody's
 * text would be both wrong and a way to hide the problem instead of showing it.
 */
export function cleanText(text: string, options: CleanOptions = {}): string {
  let out = ''
  for (const character of text) {
    const code = character.codePointAt(0)!
    const rule = RULE_BY_CODEPOINT.get(code)
    if (!rule) {
      out += character
      continue
    }
    if (rule.kind === 'smart-punctuation') {
      out += options.smartPunctuation ? (SMART_REPLACEMENTS.get(code) ?? character) : character
      continue
    }
    out += rule.replacement
  }
  return out
}
