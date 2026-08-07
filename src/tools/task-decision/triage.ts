/*
 * Traffic-light triage: should an AI tool be anywhere near this task?
 *
 * Five dimensions — task type, stakes, data sensitivity, your expertise, time
 * saved — scored and summed, BUT with hard gates applied first. The gates are
 * the important part: a purely additive model lets a large time saving offset
 * critical stakes, so "regulated data, beginner, saves hours" scores
 * respectably while being an obviously terrible idea. A gate cannot be
 * outvoted.
 *
 * The scored dimensions are a port of the five in AI Tutorium's AI-literacy
 * training; the gates and the wording are this tool's own.
 */

export type Light = 'green' | 'amber' | 'red'

export type Dimension = 'task' | 'stakes' | 'data' | 'skill' | 'time'

/** Why a verdict was forced, independent of the score. */
export type GateReason = 'cannot-evaluate' | 'regulated-data' | 'deterministic' | 'about-a-person'

export interface TriageOption {
  value: string
  /** Short label, used in the answer summary. */
  label: string
  /** The full option text shown on the question card. */
  text: string
  note: string
  score: number
  gate?: GateReason
}

export interface TriageQuestion {
  id: Dimension
  /** One-word label for the progress rail and the summary. */
  short: string
  text: string
  help: string
  options: TriageOption[]
}

export interface ListItem {
  title: string
  note: string
}

export const TRIAGE_QUESTIONS: TriageQuestion[] = [
  {
    id: 'task',
    short: 'Task',
    text: 'What kind of task is this?',
    help: 'AI tools are strongest where a decent starting point saves you time, and weakest where judgement, arithmetic or accountability are the actual work.',
    options: [
      {
        value: 'drafting',
        label: 'Drafting',
        text: 'Drafting or rewriting',
        note: 'Emails, reports, summaries, a first pass at something you will edit',
        score: 2,
      },
      {
        value: 'creative',
        label: 'Ideas',
        text: 'Ideas and brainstorming',
        note: 'Angles, names, objections — you are after raw material and you pick',
        score: 2,
      },
      {
        value: 'research',
        label: 'Research',
        text: 'Research or explanation',
        note: 'Finding and comparing information you will verify yourself',
        score: 1,
      },
      {
        value: 'analysis',
        label: 'Analysis',
        text: 'Analysis or recommendation',
        note: 'Interpreting information and suggesting what to do about it',
        score: 0,
      },
      {
        value: 'calculation',
        label: 'Calculation',
        text: 'Calculation, scheduling or optimisation',
        note: 'Work with one right answer that ordinary software gets right every time',
        score: -2,
        gate: 'deterministic',
      },
      {
        value: 'about-a-person',
        label: 'About a person',
        text: 'A judgement about a specific person',
        note: 'Hiring, grading, discipline, assessment, or anything similar',
        score: -3,
        gate: 'about-a-person',
      },
      {
        value: 'relationship',
        label: 'Relationship',
        text: 'A sensitive human conversation',
        note: 'Difficult feedback, conflict, condolence, anything where being felt matters',
        score: -2,
      },
    ],
  },
  {
    id: 'stakes',
    short: 'Stakes',
    text: 'If the output were wrong and you used it, how bad would that be?',
    help: 'Think about who would be affected and whether the mistake could be undone. A clumsy draft is recoverable; a wrong figure in a decision may not be.',
    options: [
      {
        value: 'personal',
        label: 'Just me',
        text: 'Embarrassing at worst',
        note: 'Only I would see it, and it is trivially fixable',
        score: 2,
      },
      {
        value: 'team',
        label: 'My team',
        text: 'A few colleagues would see it',
        note: 'Internal, and easy enough to correct',
        score: 1,
      },
      {
        value: 'external',
        label: 'External',
        text: 'It goes to clients or the public',
        note: 'Visible outside the organisation; a mistake is a credibility cost',
        score: -1,
      },
      {
        value: 'significant',
        label: 'Significant',
        text: 'It affects money, reputation or a real decision',
        note: 'The kind of mistake that takes weeks to undo',
        score: -2,
      },
      {
        value: 'critical',
        label: 'Critical',
        text: 'Legal, safety or compliance consequences',
        note: 'Somebody could be harmed, or the organisation could be liable',
        score: -3,
      },
    ],
  },
  {
    id: 'data',
    short: 'Data',
    text: 'Does the task involve sensitive or confidential information?',
    help: 'Most AI tools send what you paste to somebody else’s servers. Whether that is allowed depends on the material and on what your organisation has approved.',
    options: [
      {
        value: 'none',
        label: 'Public',
        text: 'Nothing sensitive',
        note: 'Published material or general knowledge',
        score: 1,
      },
      {
        value: 'internal',
        label: 'Internal',
        text: 'Ordinary internal material',
        note: 'Everyday working information with nothing sensitive in it',
        score: 0,
      },
      {
        value: 'personal',
        label: 'Personal data',
        text: 'Client or personal detail',
        note: 'Names, financial, health or legal information about people',
        score: -2,
      },
      {
        value: 'regulated',
        label: 'Regulated',
        text: 'Regulated or protected material',
        note: 'Covered by GDPR, an NDA, professional privilege or similar',
        score: -3,
        gate: 'regulated-data',
      },
    ],
  },
  {
    id: 'skill',
    short: 'Your skill',
    text: 'How well do you know this subject yourself?',
    help: 'Be honest here — it is the single most decisive answer. AI output reads as confident whether or not it is correct, so your ability to catch an error is the only thing standing between a wrong answer and a used one.',
    options: [
      {
        value: 'expert',
        label: 'Expert',
        text: 'I could do this myself',
        note: 'The tool is saving me time, not supplying the knowledge',
        score: 2,
      },
      {
        value: 'competent',
        label: 'Competent',
        text: 'I would spot a wrong answer',
        note: 'I know enough to review it critically',
        score: 1,
      },
      {
        value: 'some',
        label: 'Some',
        text: 'I would catch an obvious mistake',
        note: 'Familiar with the area, but a subtle error could get past me',
        score: -1,
      },
      {
        value: 'beginner',
        label: 'Beginner',
        text: 'I would have to take it on trust',
        note: 'I would not know whether the output was right',
        score: -3,
        gate: 'cannot-evaluate',
      },
    ],
  },
  {
    id: 'time',
    short: 'Time saved',
    text: 'How much time would the tool actually save you?',
    help: 'There is a setup cost: writing the prompt, reading the output, fixing it. Below a certain size, doing it yourself is simply faster.',
    options: [
      {
        value: 'hours',
        label: 'Hours',
        text: 'Hours of work',
        note: 'Long drafts, repetitive work, compiling from many sources',
        score: 2,
      },
      {
        value: 'meaningful',
        label: '30+ min',
        text: 'Half an hour or more',
        note: 'A structured piece of writing, or a running start on something hard',
        score: 1,
      },
      {
        value: 'moderate',
        label: '10–30 min',
        text: 'Ten to thirty minutes',
        note: 'A short draft or a quick bit of research',
        score: 0,
      },
      {
        value: 'minimal',
        label: 'Minutes',
        text: 'Barely any',
        note: 'I would be about as fast doing it myself',
        score: -1,
      },
    ],
  },
]

export type TriageAnswers = Record<Dimension, string>

export interface BreakdownRow {
  dimension: Dimension
  short: string
  label: string
  score: number
  tone: 'positive' | 'neutral' | 'negative'
  gate?: GateReason
}

export interface TriageVerdict {
  light: Light
  headline: string
  reasoning: string
  /** Set when a gate forced the verdict; the score did not decide it. */
  gate?: GateReason
  score: number
  breakdown: BreakdownRow[]
  tips: string[]
}

const GATE_VERDICTS: Record<GateReason, { headline: string; reasoning: string }> = {
  'cannot-evaluate': {
    headline: 'Don’t use an AI tool for this',
    reasoning:
      'If you could not tell a wrong answer from a right one, nothing else on this page can rescue the task. You would have no way to catch an error, so the tool is not helping you — it is outsourcing your judgement to something that has none. Hand this to someone who can assess the answer, or learn enough to check it first.',
  },
  'regulated-data': {
    headline: 'Not with this material',
    reasoning:
      'Regulated or protected material is the one input where a good result does not make it a good idea. Unless your organisation has explicitly approved a specific tool for exactly this class of material, the answer is no — and if it has, use that tool and nothing else.',
  },
  deterministic: {
    headline: 'Wrong instrument',
    reasoning:
      'Arithmetic, scheduling and optimisation have exactly one right answer, and ordinary software produces it every time. A language model produces something that looks like the right answer, confidently, and is sometimes wrong in ways that are hard to see. Use a spreadsheet, a solver, or a script.',
  },
  'about-a-person': {
    headline: 'Not for a decision about a person',
    reasoning:
      'Hiring, grading, discipline and assessment decisions need a human who can be asked to explain them and held responsible for them. A model can help you prepare — gathering your notes, drafting the wording — but it must not rank, score or decide, and the person affected deserves better than an unexplainable output.',
  },
}

/** Options indexed for lookup, built once. */
const OPTION_INDEX = new Map<string, TriageOption>(
  TRIAGE_QUESTIONS.flatMap((q) => q.options.map((o) => [`${q.id}:${o.value}`, o])),
)

function optionFor(dimension: Dimension, value: string): TriageOption {
  const option = OPTION_INDEX.get(`${dimension}:${value}`)
  if (!option) throw new Error(`Unknown ${dimension} answer: ${value}`)
  return option
}

/**
 * Tips are earned by the specific answers, not by the band — generic advice
 * ("review the output") is what makes this kind of tool feel hollow.
 */
function tipsFor(answers: TriageAnswers, gate: GateReason | undefined): string[] {
  const tips: string[] = []

  if (gate === 'cannot-evaluate') {
    tips.push('If you want to use a tool here anyway, use it to learn the subject — not to produce the deliverable.')
  }
  if (gate === 'regulated-data' || answers.data === 'personal') {
    tips.push('Check the material against the four classifications before it goes anywhere near a prompt.')
  }
  if (gate === 'deterministic') {
    tips.push('If you want help, ask for the formula or the script — then run it yourself and check it.')
  }
  if (gate === 'about-a-person') {
    tips.push('Use it on the parts nobody is judged by: your own notes, the wording of a message you have already decided to send.')
  }

  if (!gate) {
    if (answers.data === 'personal' || answers.data === 'internal') {
      tips.push('Take the names and identifiers out first — the tool rarely needs them to do the job.')
    }
    if (answers.skill === 'some') {
      tips.push('Ask it to show its reasoning and cite what it relied on, so there is something to check rather than a confident paragraph.')
    }
    if (answers.stakes === 'critical' || answers.stakes === 'significant') {
      tips.push('Budget as much time for the review as you think you are saving on the draft, and keep the final call with a person.')
    }
    if (answers.task === 'research' || answers.task === 'analysis') {
      tips.push('Treat every specific — a number, a date, a citation, a name — as an unverified claim until you have checked the source yourself.')
    }
    if (answers.task === 'relationship') {
      tips.push('Use it to rehearse, not to send. The value of a difficult message is that a person wrote it.')
    }
    if (answers.time === 'minimal') {
      tips.push('Prompting, reading and fixing may cost more than the task. Try it once, honestly timed, before making it a habit.')
    }
  }

  return tips
}

/**
 * The verdict. Gates are checked in order of severity and short-circuit the
 * score entirely; only an ungated task is decided by the total.
 */
export { GATE_VERDICTS }

export function triage(answers: TriageAnswers): TriageVerdict {
  const options = TRIAGE_QUESTIONS.map((q) => ({ q, option: optionFor(q.id, answers[q.id]) }))

  const score = options.reduce((total, { option }) => total + option.score, 0)

  const breakdown: BreakdownRow[] = options.map(({ q, option }) => ({
    dimension: q.id,
    short: q.short,
    label: option.label,
    score: option.score,
    tone: option.score > 0 ? 'positive' : option.score === 0 ? 'neutral' : 'negative',
    gate: option.gate,
  }))

  // Severity order: an unevaluable output is the worst case regardless of what
  // else is true, then material that must not be sent, then wrong-instrument.
  const ORDER: GateReason[] = ['cannot-evaluate', 'regulated-data', 'about-a-person', 'deterministic']
  const gates = options.map(({ option }) => option.gate).filter(Boolean) as GateReason[]
  const gate = ORDER.find((reason) => gates.includes(reason))

  if (gate) {
    return { light: 'red', ...GATE_VERDICTS[gate], gate, score, breakdown, tips: tipsFor(answers, gate) }
  }

  if (score >= 4) {
    return {
      light: 'green',
      headline: 'Good use of an AI tool',
      reasoning:
        'Nothing here blocks it: you can judge the output, a mistake is recoverable, and there is real time in it. Read what comes back before it goes anywhere that matters — a quick check is the price of the shortcut — but this is the kind of task these tools are actually good at.',
      score,
      breakdown,
      tips: tipsFor(answers, undefined),
    }
  }

  if (score >= 0) {
    return {
      light: 'amber',
      headline: 'Use it carefully — the review is the work',
      reasoning:
        'This one cuts both ways. You can spot a wrong answer, so a tool can help you prepare, but enough of the answers push against it that the reviewing is the real job. Treat every specific claim as unverified, and keep the decision with a person.',
      score,
      breakdown,
      tips: tipsFor(answers, undefined),
    }
  }

  return {
    light: 'red',
    headline: 'Probably not worth it',
    reasoning:
      'No single answer rules this out, but together they add up against it: the stakes, the material or the thinness of the time saving mean you would likely spend longer checking the output than doing the work. If you try it anyway, treat it as a rehearsal rather than a draft.',
    score,
    breakdown,
    tips: tipsFor(answers, undefined),
  }
}

export const GOOD_AT: ListItem[] = [
  {
    title: 'Drafting',
    note: 'Turning your notes and half-thoughts into a fluent first draft — drafts are easy to fix, blank pages aren’t.',
  },
  {
    title: 'Rewriting and reformatting',
    note: 'Making text shorter, longer, a different tone, or a different shape — the content you give it is the truth check.',
  },
  {
    title: 'Summarising',
    note: 'Pulling the highlights out of a long document or thread — but it can miss something subtle or invent a plausible point, so spot-check the summary against the source.',
  },
  {
    title: 'Brainstorming',
    note: 'Generating angles, titles, and objections when you’re stuck — you’re after raw material, not correctness, and you pick the good ideas.',
  },
  {
    title: 'Translation and tone shifting',
    note: 'Moving text between languages, formality levels, and styles — quality varies, so anything client-facing still needs a human reviewer who knows the target.',
  },
  {
    title: 'Helping you learn',
    note: 'Explaining a concept or walking you through a worked example — treat it like an enthusiastic study buddy, not a teacher, because it won’t tell you when it’s wrong.',
  },
]

export const BAD_AT: ListItem[] = [
  {
    title: 'Facts about specific things',
    note: 'Statistics, citations, prices, dates, names — without a verified source in front of it, it’s predicting plausible facts, so treat every specific as a claim to verify.',
  },
  {
    title: 'Maths',
    note: 'Even simple maths — it can write a beautiful explanation of a calculation and get the final number wrong, so assume the arithmetic is suspect unless your tool has a real calculator.',
  },
  {
    title: 'High-stakes decisions about people',
    note: 'Health, money, hiring, safety — it may help a qualified person prepare, but it must not be the decision-maker or the final source.',
  },
  {
    title: 'Private information that isn’t yours to share',
    note: 'The tool runs on someone else’s servers — paste client or staff information into a public tool and you have just handed it to a third party.',
  },
  {
    title: 'Anything you can’t evaluate',
    note: 'If you don’t know how to assess the output, you can’t catch its errors — the tool is only making you feel ready to use something you can’t verify.',
  },
]
