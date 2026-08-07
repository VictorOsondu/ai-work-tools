// Generic plain-text verdict card. Reused by the data classifier and triage tools.

export interface VerdictCardInput {
  title: string
  verdict: string
  lines: string[]
  /** Attribution URL shown in the footer line. */
  url: string
}

export function verdictCard({ title, verdict, lines, url }: VerdictCardInput): string {
  return [
    title,
    verdict,
    ...lines,
    '',
    `— ${url} (guidance, not policy)`,
  ].join('\n')
}
