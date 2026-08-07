/**
 * Token counting against the real GPT vocabularies.
 *
 * The vocabularies ARE the product here, and each one is over a megabyte, so
 * they are loaded on demand rather than bundled into the page: call
 * `loadEncoding()` before any counting function, and only the encoding the
 * visitor actually selected is ever fetched. Everything below `loadEncoding`
 * stays synchronous and pure.
 */
export type Encoding = 'o200k_base' | 'cl100k_base'

interface Codec {
  encode: (text: string) => number[]
  decode: (ids: number[]) => string
}

const codecs: Partial<Record<Encoding, Codec>> = {}
const inFlight = new Map<Encoding, Promise<Codec>>()

/**
 * Load one encoding's vocabulary. Idempotent, and concurrent calls for the
 * same encoding share a single import.
 */
export function loadEncoding(encoding: Encoding = 'o200k_base'): Promise<Codec> {
  const loaded = codecs[encoding]
  if (loaded) return Promise.resolve(loaded)

  const pending = inFlight.get(encoding)
  if (pending) return pending

  const load = (
    encoding === 'o200k_base'
      ? import('gpt-tokenizer/encoding/o200k_base')
      : import('gpt-tokenizer/encoding/cl100k_base')
  ).then((module) => {
    const codec: Codec = { encode: module.encode, decode: module.decode }
    codecs[encoding] = codec
    inFlight.delete(encoding)
    return codec
  })

  inFlight.set(encoding, load)
  return load
}

/** True once `encoding`'s vocabulary is in memory. */
export function encodingReady(encoding: Encoding = 'o200k_base'): boolean {
  return codecs[encoding] !== undefined
}

function codecFor(encoding: Encoding): Codec {
  const codec = codecs[encoding]
  if (!codec) {
    throw new Error(`Encoding ${encoding} is not loaded — await loadEncoding() first`)
  }
  return codec
}

export interface TokenSpan {
  /** Text covered by this span. Concatenating all span texts reproduces the input exactly. */
  text: string
  /** First token id in the span, kept for convenience. When `ids` is present, `ids` is authoritative. */
  id: number
  /**
   * Present when the span covers more than one token (e.g. multi-byte UTF-8 split
   * across tokens). Authoritative token list for the span; `id` is just `ids[0]`.
   */
  ids?: number[]
}

export interface GptTokensResult {
  count: number
  spans: TokenSpan[]
}

/**
 * Exact tokenization via gpt-tokenizer. Spans map tokens back onto the input;
 * tokens whose bytes don't decode to valid text on their own (partial UTF-8
 * sequences) are grouped into a single span so the invariant
 * `spans.map(s => s.text).join('') === text` always holds.
 */
export function gptTokens(text: string, encoding: Encoding = 'o200k_base'): GptTokensResult {
  const { encode, decode } = codecFor(encoding)
  const tokens = encode(text)
  const spans: TokenSpan[] = []
  let pos = 0
  let pending: number[] = []

  const flush = (spanText: string) => {
    spans.push(
      pending.length === 1
        ? { text: spanText, id: pending[0] }
        : { text: spanText, id: pending[0], ids: [...pending] },
    )
    pos += spanText.length
    pending = []
  }

  for (const id of tokens) {
    pending.push(id)
    const decoded = decode(pending)
    // Accept the run only when it reproduces the input at the current offset —
    // a lone token from a multi-byte sequence decodes to U+FFFD and won't match.
    // If the input itself contains a literal U+FFFD, a partial decode can match it
    // early: the concatenation invariant still holds, but span/token attribution
    // around that character is best-effort.
    if (decoded.length > 0 && text.startsWith(decoded, pos)) {
      flush(decoded)
    }
  }
  if (pending.length > 0) {
    // Defensive: absorb whatever input remains so the invariant holds.
    flush(text.slice(pos))
  }
  return { count: tokens.length, spans }
}

/**
 * Count-only path: `encode().length` with no span construction. Always equal
 * to `gptTokens(text, encoding).count`; use it when the spans aren't needed
 * (large texts, estimates) — span mapping re-decodes per token and is the
 * expensive part.
 */
export function gptTokenCount(text: string, encoding: Encoding = 'o200k_base'): number {
  return codecFor(encoding).encode(text).length
}

export interface ClaudeEstimate {
  count: number
  method: 'gpt×1.15'
}

/** Heuristic Claude token estimate: GPT (o200k) count × 1.15, rounded. */
export function claudeEstimate(text: string): ClaudeEstimate {
  return { count: Math.round(gptTokenCount(text) * 1.15), method: 'gpt×1.15' }
}

/** USD cost for `tokens` at a per-million-token rate. */
export function cost(tokens: number, perMtok: number): number {
  return (tokens / 1e6) * perMtok
}
