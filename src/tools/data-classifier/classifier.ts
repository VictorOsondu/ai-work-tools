// Data classification decision engine.
// Four-level model (Public / Internal / Confidential / Restricted), vendor-neutral.
// Mixed content always takes the highest level found anywhere in it.

export type Level = 'public' | 'internal' | 'confidential' | 'restricted'

export interface Answers {
  /** Is the material already public, or clearly intended for release? */
  published: boolean
  /** Does it contain personal information about people, or material protected by an NDA or explicit client restrictions? */
  personal: boolean
  /** Does it contain unpublished client work, commercial terms, or internal financial detail? */
  clientCommercial: boolean
}

export interface Question {
  id: keyof Answers
  text: string
  help?: string
}

export interface Verdict {
  level: Level
  allowed: boolean | 'caveat'
  headline: string
  reasoning: string
  rule: string
}

export const QUESTIONS: Question[] = [
  {
    id: 'published',
    text: 'Is this material already public — published by you or clearly intended for release?',
    help: 'Think published articles, public posts, press releases, or anything written to be released.',
  },
  {
    id: 'personal',
    text: 'Does it include personal information about people, or material a client has protected — for example under an NDA or an explicit restriction?',
    help: 'Names, contact details, health or other sensitive details about individuals, or anything a client has asked you to keep restricted.',
  },
  {
    id: 'clientCommercial',
    text: 'Does it include unpublished client work, commercial terms, or internal financial detail?',
    help: 'Work in progress for a client, pricing, contract terms, supplier agreements, or internal finance.',
  },
]

const RULE = 'A document with mixed content takes the highest level found anywhere in it.'

export function classify(a: Answers): Verdict {
  // Precedence: restricted > confidential > internal > public.
  if (a.personal) {
    return {
      level: 'restricted',
      allowed: false,
      headline: 'Restricted — don’t put it in.',
      reasoning:
        'This contains personal information or client-protected material. Keep it out of AI tools unless the people or clients involved have agreed and your organisation’s rules explicitly allow it. If in doubt, leave it out.',
      rule: RULE,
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
