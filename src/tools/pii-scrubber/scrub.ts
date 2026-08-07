/**
 * Personal-data detection and placeholder substitution.
 *
 * The rules are a TypeScript port of the detection layer in
 * `claude-private-pdfs` (privpdf, Apache-2.0 — see NOTICE), keeping its two
 * load-bearing design decisions:
 *
 *   1. **Validate where a format allows it.** An NHS number has a mod-11 check
 *      digit and an IBAN has a mod-97 one; checking them turns a regex from a
 *      guess into near-certainty, which is the difference between a tool people
 *      trust and one they switch off.
 *   2. **Never match a name from a bare capitalised word.** A name gazetteer
 *      fires on "Mark", "Rose", "Brown" and "Will" throughout ordinary prose.
 *      Names are found only after an honorific or a field label, and the anchor
 *      itself is not redacted — only the name.
 *
 * And its honesty frame: detection is a RECALL AID. A rule firing is a prompt
 * to check; the absence of findings is never proof of absence.
 */

export type Category =
  | 'NAME'
  | 'EMAIL'
  | 'PHONE'
  | 'POSTCODE'
  | 'NHS_NUMBER'
  | 'NI_NUMBER'
  | 'SORT_CODE'
  | 'CARD_NUMBER'
  | 'IBAN'
  | 'IP_ADDRESS'
  | 'DATE_OF_BIRTH'

export type Confidence = 'validated' | 'high' | 'medium'

export interface ScrubRule {
  id: string
  category: Category
  label: string
  /** What it matches and how sure it is, in one sentence. */
  description: string
  confidence: Confidence
  pattern: RegExp
  /** Capture group holding the reported value; 0 is the whole match. */
  group?: number
  validate?: (value: string) => boolean
}

export interface Match {
  ruleId: string
  category: Category
  value: string
  start: number
  end: number
}

/* ---- Validators ---------------------------------------------------------- */

/** NHS number: mod-11 over the first nine digits, remainder-11 → 0, 10 invalid. */
export function nhsChecksumOk(value: string): boolean {
  const digits = [...value].filter((c) => c >= '0' && c <= '9').map(Number)
  if (digits.length !== 10) return false
  const total = digits.slice(0, 9).reduce((sum, n, i) => sum + n * (10 - i), 0)
  let check = 11 - (total % 11)
  if (check === 11) check = 0
  if (check === 10) return false
  return check === digits[9]
}

/** Luhn, for payment cards. */
export function luhnOk(value: string): boolean {
  const digits = [...value].filter((c) => c >= '0' && c <= '9').map(Number)
  if (digits.length < 13 || digits.length > 19) return false
  let sum = 0
  let double = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = digits[i]
    if (double) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
    double = !double
  }
  return sum % 10 === 0
}

/** IBAN mod-97: rearrange, letters → numbers, remainder must be 1. */
export function ibanChecksumOk(value: string): boolean {
  const compact = value.replace(/\s/g, '').toUpperCase()
  if (compact.length < 15 || compact.length > 34) return false
  const rearranged = compact.slice(4) + compact.slice(0, 4)
  let remainder = 0
  for (const character of rearranged) {
    const chunk = /[0-9]/.test(character)
      ? character
      : String(character.charCodeAt(0) - 55)
    for (const digit of chunk) {
      remainder = (remainder * 10 + Number(digit)) % 97
    }
  }
  return remainder === 1
}

/* ---- Rules --------------------------------------------------------------- */

/**
 * One to three capitalised words. The second letter must be lower-case so that
 * ALL-CAPS headings and acronyms are not mistaken for names, and the words are
 * separated by spaces or tabs — never a newline, or "Jane Doe\nName:" reads as
 * a three-word name.
 */
const NAME = String.raw`[A-Z][a-z][A-Za-z'’-]*(?:[ \t]+[A-Z][a-z][A-Za-z'’-]*){0,2}`

export const RULES: ScrubRule[] = [
  {
    id: 'email',
    category: 'EMAIL',
    label: 'Email addresses',
    description: 'Anything shaped like an address — near-certain, and rarely a false positive.',
    confidence: 'high',
    pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  },
  {
    id: 'uk_phone',
    category: 'PHONE',
    label: 'UK phone numbers',
    description: 'Landline and mobile formats, checked for a plausible digit count.',
    confidence: 'medium',
    pattern: /(?:\+44\s?\(?0?\)?|\(?0)\s?\d{2,4}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}/g,
    validate: (v) => {
      const digits = [...v].filter((c) => c >= '0' && c <= '9').length
      return digits >= 10 && digits <= 12
    },
  },
  {
    id: 'uk_postcode',
    category: 'POSTCODE',
    label: 'UK postcodes',
    description: 'Full postcodes only — a postcode plus a house number identifies a household.',
    confidence: 'high',
    pattern: /\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b/gi,
  },
  {
    id: 'nhs_number',
    category: 'NHS_NUMBER',
    label: 'NHS numbers',
    description: 'Ten digits with a valid mod-11 check digit — a match is almost certainly real.',
    confidence: 'validated',
    pattern: /\b\d{3}\s?\d{3}\s?\d{4}\b/g,
    validate: nhsChecksumOk,
  },
  {
    id: 'ni_number',
    category: 'NI_NUMBER',
    label: 'National Insurance numbers',
    description: 'Two valid prefix letters, six digits and an A–D suffix.',
    confidence: 'high',
    pattern: /\b[ABCEGHJ-PRSTW-Z][ABCEGHJ-NPRSTW-Z]\s?\d{2}\s?\d{2}\s?\d{2}\s?[A-D]\b/g,
  },
  {
    id: 'uk_sort_code',
    category: 'SORT_CODE',
    label: 'Sort codes',
    description: 'Three hyphenated pairs. Six bare digits are too common to match safely.',
    confidence: 'medium',
    pattern: /\b\d{2}-\d{2}-\d{2}\b/g,
  },
  {
    id: 'card_number',
    category: 'CARD_NUMBER',
    label: 'Payment card numbers',
    description: '13–19 digits passing the Luhn check — validated, so false positives are rare.',
    confidence: 'validated',
    pattern: /\b(?:\d[ -]?){12,18}\d\b/g,
    validate: luhnOk,
  },
  {
    id: 'iban',
    category: 'IBAN',
    label: 'IBANs',
    description: 'Bank account numbers passing the mod-97 check.',
    confidence: 'validated',
    pattern: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/g,
    validate: ibanChecksumOk,
  },
  {
    id: 'ip_address',
    category: 'IP_ADDRESS',
    label: 'IP addresses',
    description: 'IPv4 addresses, which can identify a device or a household.',
    confidence: 'high',
    pattern: /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g,
  },
  {
    id: 'date_of_birth',
    category: 'DATE_OF_BIRTH',
    label: 'Dates of birth',
    description: 'Only dates that are labelled as one — an unlabelled date is just a date.',
    confidence: 'high',
    pattern:
      /\b(?:date of birth|d\.?o\.?b\.?|born|birth date)\s*[:\-–]?\s*(\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}|\d{1,2}\s+[A-Z][a-z]+\s+\d{4})/gi,
    group: 1,
  },
  {
    id: 'name_honorific',
    category: 'NAME',
    label: 'Names after a title',
    description: 'A name following Dr, Mr, Ms and similar. The title stays; the name goes.',
    confidence: 'high',
    pattern: new RegExp(
      String.raw`\b(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Sir|Dame|Lord|Lady|Rev|Fr|Capt|Col|Sgt|Hon)\.?\s+(` +
        NAME +
        String.raw`)`,
      'g',
    ),
    group: 1,
  },
  {
    id: 'name_labelled',
    category: 'NAME',
    label: 'Names after a field label',
    description:
      'A name following "Name:", "Patient:", "Client:" and similar. Unlabelled names are deliberately not matched.',
    confidence: 'high',
    pattern: new RegExp(
      String.raw`\b(?:Full name|Name|Author|Applicant|Patient|Candidate|Employee|Client|Customer|Signed|Signatory|Contact)\s*:\s*(` +
        NAME +
        String.raw`)`,
      'gi',
    ),
    group: 1,
  },
]

/* ---- Detection ----------------------------------------------------------- */

/** Detect, longest-match-wins, non-overlapping, in document order. */
export function detect(text: string, disabled: readonly string[] = []): Match[] {
  const found: Match[] = []

  for (const rule of RULES) {
    if (disabled.includes(rule.id)) continue
    // Patterns are module-level and global: reset before every use.
    rule.pattern.lastIndex = 0
    for (const match of text.matchAll(rule.pattern)) {
      const group = rule.group ?? 0
      const value = match[group]
      if (value === undefined) continue
      if (rule.validate && !rule.validate(value)) continue

      const offset = group === 0 ? 0 : match[0].indexOf(value)
      const start = (match.index ?? 0) + (offset === -1 ? 0 : offset)
      found.push({
        ruleId: rule.id,
        category: rule.category,
        value,
        start,
        end: start + value.length,
      })
    }
  }

  found.sort((a, b) => a.start - b.start || b.end - a.end)

  // Drop anything overlapping a match already kept — the longer one wins,
  // which is why the sort puts the longest first at each offset.
  const kept: Match[] = []
  let cursor = -1
  for (const match of found) {
    if (match.start < cursor) continue
    kept.push(match)
    cursor = match.end
  }
  return kept
}

/* ---- Substitution -------------------------------------------------------- */

export interface ScrubResult {
  text: string
  /** placeholder → original value. Lives only as long as the page does. */
  mapping: Map<string, string>
  matches: Match[]
  /** Distinct values replaced, per category. */
  counts: Record<string, number>
}

export type ScrubMode = 'placeholder' | 'remove'

/**
 * Replace detected values. The same value always gets the same placeholder, so
 * a document that mentions one person four times still reads coherently — and
 * so the reverse operation is unambiguous.
 */
export function scrub(text: string, mode: ScrubMode = 'placeholder', disabled: readonly string[] = []): ScrubResult {
  const matches = detect(text, disabled)
  const mapping = new Map<string, string>()
  const assigned = new Map<string, string>()
  const nextIndex = new Map<Category, number>()

  const out: string[] = []
  let cursor = 0

  for (const match of matches) {
    out.push(text.slice(cursor, match.start))

    if (mode === 'remove') {
      out.push(`[${match.category}]`)
    } else {
      const key = `${match.category}:${match.value}`
      let placeholder = assigned.get(key)
      if (!placeholder) {
        const index = (nextIndex.get(match.category) ?? 0) + 1
        nextIndex.set(match.category, index)
        placeholder = `[${match.category}_${index}]`
        assigned.set(key, placeholder)
        mapping.set(placeholder, match.value)
      }
      out.push(placeholder)
    }
    cursor = match.end
  }
  out.push(text.slice(cursor))

  const distinct = new Map<string, Set<string>>()
  for (const match of matches) {
    const set = distinct.get(match.category) ?? new Set<string>()
    set.add(match.value)
    distinct.set(match.category, set)
  }
  const counts: Record<string, number> = {}
  for (const [category, values] of distinct) counts[category] = values.size

  return { text: out.join(''), mapping, matches, counts }
}

/**
 * Put the real values back into an assistant's reply. Placeholders are matched
 * literally, so a reply that never mentions one simply comes back unchanged.
 */
export function restore(text: string, mapping: Map<string, string>): string {
  let out = text
  for (const [placeholder, value] of mapping) {
    out = out.split(placeholder).join(value)
  }
  return out
}
