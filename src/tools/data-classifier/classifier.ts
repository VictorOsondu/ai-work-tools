// Data classification decision engine — v2, gate-first.
//
// Four-level model (Public / Internal / Confidential / Restricted),
// vendor-neutral. Two rules the questions cannot outvote:
//
//   1. Mixed content always takes the highest level found anywhere in it.
//   2. Hard gates decide alone. Credentials and special-category personal
//      data are Restricted whatever else is true of the document — no
//      combination of other answers can lower them, and only the gates
//      carry no "how to lower this" path (credentials must be removed AND
//      rotated; special-category data should simply not go in).
//
// Ordinary personal data, by contrast, gets a remediation path: swap names
// and reference numbers for placeholders (the PII scrubber does this) and
// the material drops to the level the rest of its content earns.

export type Level = 'public' | 'internal' | 'confidential' | 'restricted'

/** Question ids that force Restricted on their own. */
export type GateReason = 'credentials' | 'special-category' | 'protected'

export interface Answers {
  /** Passwords, API keys, access tokens, private keys, session cookies. */
  credentials: boolean
  /** Health, biometric, criminal-record data; data about children; full payment-card or bank numbers. */
  specialCategory: boolean
  /** Material under an NDA, an explicit client restriction, or a security classification. */
  protected: boolean
  /** Ordinary personal information about identifiable people — names, emails, addresses, reference numbers. */
  personal: boolean
  /** Unpublished client work, commercial terms, or internal financial detail. */
  clientCommercial: boolean
  /** Already public, or clearly written for release. */
  published: boolean
}

export interface Question {
  id: keyof Answers
  text: string
  help?: string
  gate?: GateReason
}

export interface Verdict {
  level: Level
  allowed: boolean | 'caveat'
  headline: string
  reasoning: string
  rule: string
  /** Set when a hard gate decided the level; the other answers did not. */
  gate?: GateReason
  /** How to legitimately lower the level, when a path exists. */
  lower?: string
}

export const QUESTIONS: Question[] = [
  {
    id: 'credentials',
    text: 'Does it contain passwords, API keys, access tokens or other credentials?',
    help: 'Anything that grants access: passwords, API keys, private keys, session cookies, connection strings.',
    gate: 'credentials',
  },
  {
    id: 'specialCategory',
    text: 'Does it contain health, biometric or criminal-record information, data about children, or full payment-card or bank numbers?',
    help: 'The categories regulators treat as special. Patient details, disciplinary records, card numbers — even one of them anywhere in the document counts.',
    gate: 'special-category',
  },
  {
    id: 'protected',
    text: 'Is any of it under an NDA, an explicit client restriction, or a security classification?',
    help: 'If someone else set the restriction, it is not yours to waive.',
    gate: 'protected',
  },
  {
    id: 'personal',
    text: 'Does it include ordinary personal information about identifiable people?',
    help: 'Names, contact details, addresses, reference numbers that point at a real person.',
  },
  {
    id: 'clientCommercial',
    text: 'Does it include unpublished client work, commercial terms, or internal financial detail?',
    help: 'Work in progress for a client, pricing, contract terms, supplier agreements, or internal finance.',
  },
  {
    id: 'published',
    text: 'Is the rest of it already public, or clearly written for release?',
    help: 'Published articles, public posts, press releases, or anything written to be released.',
  },
]

const RULE = 'A document with mixed content takes the highest level found anywhere in it.'

const SCRUB_HINT =
  'If the personal details are incidental — names on an email thread, a reference number in a report — replace them with placeholders first (the PII scrubber automates this and restores them in the reply). Scrubbed, the material takes the level the rest of its content earns.'

export function classify(a: Answers): Verdict {
  // Hard gates first — these decide alone.
  if (a.credentials) {
    return {
      level: 'restricted',
      allowed: false,
      gate: 'credentials',
      headline: 'Restricted — never. Remove the credentials, and rotate them.',
      reasoning:
        'Credentials grant access to systems; a paste is a disclosure. No AI tool, enterprise or otherwise, is an approved place for them. Remove them before doing anything else with this text — and if they have already been pasted somewhere, rotate them.',
      rule: RULE,
    }
  }
  if (a.specialCategory) {
    return {
      level: 'restricted',
      allowed: false,
      gate: 'special-category',
      headline: 'Restricted — don’t put it in.',
      reasoning:
        'Health, biometric, criminal-record, children’s and full payment data are the categories regulators treat as special. Placeholders don’t change what the surrounding text reveals, so scrubbing is not a route down from here. Keep it out of AI tools unless your organisation has an explicit, written basis for this exact use.',
      rule: RULE,
    }
  }
  if (a.protected) {
    return {
      level: 'restricted',
      allowed: false,
      gate: 'protected',
      headline: 'Restricted — the restriction is not yours to waive.',
      reasoning:
        'NDA material, client-restricted work and classified documents are restricted by someone else’s decision. Only their explicit agreement — not a judgement about how capable or private the tool is — changes that.',
      rule: RULE,
      lower:
        'Ask the client or counterparty for written agreement covering AI-tool use; with it, treat the material as Confidential.',
    }
  }

  // Below the gates, the ladder — with the scrub path attached where it applies.
  if (a.personal) {
    const rest: Level = a.clientCommercial ? 'confidential' : a.published ? 'public' : 'internal'
    return {
      level: 'confidential',
      allowed: 'caveat',
      headline: 'Confidential — scrub it first, or use a tool approved for confidential work.',
      reasoning:
        'Ordinary personal data about real people should only go into tools your organisation has approved for confidential material — or go in with the personal details replaced by placeholders.',
      rule: RULE,
      lower:
        SCRUB_HINT +
        (rest !== 'confidential'
          ? ` Here, that would make it ${rest === 'public' ? 'Public' : 'Internal'}.`
          : ''),
    }
  }
  if (a.clientCommercial) {
    return {
      level: 'confidential',
      allowed: 'caveat',
      headline: 'Confidential — only with tools approved for confidential work.',
      reasoning:
        'Unpublished client work, commercial terms and internal financial detail should only go into tools your organisation has approved for confidential material — typically enterprise tools that don’t train on your data.',
      rule: RULE,
    }
  }
  if (a.published) {
    return {
      level: 'public',
      allowed: true,
      headline: 'Public — fine to use with any approved tool.',
      reasoning:
        'This material is already public or clearly intended for release, and contains nothing sensitive, so any tool your organisation has approved is fine.',
      rule: RULE,
    }
  }
  return {
    level: 'internal',
    allowed: true,
    headline: 'Internal — fine with approved tools.',
    reasoning:
      'This looks like everyday internal material — notes, drafts, templates — with nothing sensitive in it. Use it with tools your organisation has approved for internal work.',
    rule: RULE,
  }
}
