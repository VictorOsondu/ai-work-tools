import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { stripWebp, webpChunkTypes } from './strip/webp'
import exifr from 'exifr'

const buf = new Uint8Array(readFileSync('src/fixtures/meta.webp'))

// VP8X flag bits
const F_ICC = 0x20
const F_ALPHA = 0x10
const F_EXIF = 0x08
const F_XMP = 0x04
const F_ANIM = 0x02

// --- helpers -----------------------------------------------------------------

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
const u32le = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff]

/** Slice a WebP into raw chunk records (full bytes incl. fourcc+size+pad). */
function rawChunks(b: Uint8Array): { type: string; bytes: Uint8Array; data: Uint8Array }[] {
  const out: { type: string; bytes: Uint8Array; data: Uint8Array }[] = []
  const riffSize = (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0
  const end = Math.min(b.length, 8 + riffSize)
  let i = 12
  while (i + 8 <= end) {
    const type = String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3])
    const size = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0
    const step = 8 + size + (size & 1)
    out.push({ type, bytes: b.slice(i, i + step), data: b.slice(i + 8, i + 8 + size) })
    i += step
  }
  return out
}

/** Encode one chunk: fourcc + LE size + data + pad byte when size is odd. */
function chunk(fourcc: string, data: number[]): number[] {
  const out = [...ascii(fourcc), ...u32le(data.length), ...data]
  if (data.length & 1) out.push(0)
  return out
}

/** VP8X chunk with the given flags byte (canvas 1x1). */
function vp8x(flags: number): number[] {
  return chunk('VP8X', [flags, 0, 0, 0, 0, 0, 0, 0, 0, 0])
}

/** Wrap chunks in a RIFF/WEBP container with a correct size field. */
function riff(...chunks: number[][]): Uint8Array {
  const body = chunks.flat()
  return new Uint8Array([...ascii('RIFF'), ...u32le(body.length + 4), ...ascii('WEBP'), ...body])
}

/** Fixture chunks by type (full raw bytes). */
function fixtureChunk(type: string): number[] {
  return [...rawChunks(buf).find((c) => c.type === type)!.bytes]
}

const riffSizeField = (b: Uint8Array) => (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0

// --- tests -------------------------------------------------------------------

describe('webpChunkTypes', () => {
  it('lists the fixture chunks in order', () => {
    expect(webpChunkTypes(buf)).toEqual(['VP8X', 'VP8 ', 'EXIF', 'XMP '])
  })
  it('throws on non-WebP input', () => {
    expect(() => webpChunkTypes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toThrow()
  })
})

describe('stripWebp', () => {
  it('removes EXIF and XMP chunks in both modes', () => {
    for (const keepDisplay of [true, false]) {
      const types = webpChunkTypes(stripWebp(buf, { keepDisplay }).bytes)
      expect(types).not.toContain('EXIF')
      expect(types).not.toContain('XMP ')
    }
  })

  it('reports removed labels for the fixture', () => {
    const r = stripWebp(buf, { keepDisplay: true })
    expect(r.removed).toContain('EXIF')
    expect(r.removed).toContain('XMP')
  })

  it('keeps the image chunk byte-identical (lossless)', () => {
    const out = stripWebp(buf, { keepDisplay: true }).bytes
    const vp8In = rawChunks(buf).find((c) => c.type === 'VP8 ')!.bytes
    const vp8Out = rawChunks(out).find((c) => c.type === 'VP8 ')!.bytes
    expect(Buffer.compare(Buffer.from(vp8Out), Buffer.from(vp8In))).toBe(0)
  })

  it('recomputes the RIFF size field (= output length − 8)', () => {
    for (const keepDisplay of [true, false]) {
      const out = stripWebp(buf, { keepDisplay }).bytes
      expect(riffSizeField(out)).toBe(out.length - 8)
      expect(out.length).toBeLessThan(buf.length)
    }
  })

  it('metadata really gone: fixture EXIF has Make, output bytes carry neither Make nor Creator', async () => {
    // exifr cannot parse WebP containers, so verify against the raw EXIF (TIFF) payload.
    const exifPayload = rawChunks(buf).find((c) => c.type === 'EXIF')!.data
    const meta = (await exifr.parse(Buffer.from(exifPayload))) ?? {}
    expect(meta.Make).toBe('TestCam')
    expect(Buffer.from(buf).includes('TestCam')).toBe(true)
    const out = stripWebp(buf, { keepDisplay: true }).bytes
    const outStr = Buffer.from(out).toString('latin1')
    expect(outStr).not.toContain('TestCam')
    expect(outStr).not.toContain('Creator')
    expect(outStr).not.toContain('xpacket')
  })

  it('clears the EXIF and XMP bits in VP8X flags, leaving other bits untouched', () => {
    // fixture: flags = EXIF|XMP only
    const inFlags = rawChunks(buf).find((c) => c.type === 'VP8X')!.data[0]
    expect(inFlags).toBe(F_EXIF | F_XMP)
    const out = stripWebp(buf, { keepDisplay: true }).bytes
    const outVp8x = rawChunks(out).find((c) => c.type === 'VP8X')!
    expect(outVp8x.data[0]).toBe(0)
    // synthetic: alpha + animation bits must survive
    const anim = chunk('ANIM', [0, 0, 0, 0, 0, 0])
    const anmf = chunk('ANMF', new Array(16).fill(0).concat([1, 2, 3, 4]))
    const alph = chunk('ALPH', [0, 1, 2, 3])
    const input = riff(
      vp8x(F_ALPHA | F_ANIM | F_EXIF | F_XMP),
      anim, anmf, alph, fixtureChunk('VP8 '), fixtureChunk('EXIF'), fixtureChunk('XMP '),
    )
    const r = stripWebp(input, { keepDisplay: true })
    const chunks = rawChunks(r.bytes)
    expect(chunks.find((c) => c.type === 'VP8X')!.data[0]).toBe(F_ALPHA | F_ANIM)
    expect(chunks.map((c) => c.type)).toEqual(['VP8X', 'ANIM', 'ANMF', 'ALPH', 'VP8 '])
    // kept chunks byte-identical
    expect(Buffer.compare(Buffer.from(chunks[1].bytes), Buffer.from(new Uint8Array(anim)))).toBe(0)
    expect(Buffer.compare(Buffer.from(chunks[2].bytes), Buffer.from(new Uint8Array(anmf)))).toBe(0)
    expect(Buffer.compare(Buffer.from(chunks[3].bytes), Buffer.from(new Uint8Array(alph)))).toBe(0)
  })

  it('keeps ICCP only in keepDisplay mode, reported as Colour profile, ICC bit tracking', () => {
    const iccp = chunk('ICCP', ascii('fake-icc-profile'))
    const input = riff(vp8x(F_ICC | F_EXIF | F_XMP), iccp, fixtureChunk('VP8 '), fixtureChunk('EXIF'), fixtureChunk('XMP '))
    const kd = stripWebp(input, { keepDisplay: true })
    expect(webpChunkTypes(kd.bytes)).toContain('ICCP')
    expect(kd.kept).toContain('Colour profile')
    expect(rawChunks(kd.bytes).find((c) => c.type === 'VP8X')!.data[0]).toBe(F_ICC)
    const wipe = stripWebp(input, { keepDisplay: false })
    expect(webpChunkTypes(wipe.bytes)).not.toContain('ICCP')
    expect(wipe.removed).toContain('Colour profile')
    expect(rawChunks(wipe.bytes).find((c) => c.type === 'VP8X')!.data[0]).toBe(0)
  })

  it('keeps VP8X even when no extended features remain after stripping', () => {
    const out = stripWebp(buf, { keepDisplay: false }).bytes
    expect(webpChunkTypes(out)).toContain('VP8X')
  })

  it('drops unknown chunks with a deduped "(vendor data)" label', () => {
    const snap = chunk('SNAP', ascii('vendor junk'))
    const snap2 = chunk('SNAP', ascii('more junk'))
    const input = riff(vp8x(0), snap, snap2, fixtureChunk('VP8 '))
    const r = stripWebp(input, { keepDisplay: true })
    expect(webpChunkTypes(r.bytes)).not.toContain('SNAP')
    expect(r.removed.filter((l) => l === 'SNAP (vendor data)')).toHaveLength(1)
  })

  it('trims trailing spaces off fourcc in vendor labels', () => {
    const junk = chunk('AB  ', [1, 2, 3, 4])
    const r = stripWebp(riff(vp8x(0), junk, fixtureChunk('VP8 ')), { keepDisplay: true })
    expect(r.removed).toContain('AB (vendor data)')
  })

  it('handles odd-sized chunk padding (following chunk still parsed)', () => {
    const oddExif = chunk('EXIF', ascii('MM\0*junk!')) // 9 bytes → pad byte follows
    expect(ascii('MM\0*junk!').length % 2).toBe(1)
    const iccp = chunk('ICCP', ascii('icc-after-odd'))
    const input = riff(vp8x(F_ICC | F_EXIF), oddExif, iccp, fixtureChunk('VP8 '))
    const r = stripWebp(input, { keepDisplay: true })
    expect(r.removed).toContain('EXIF')
    expect(r.kept).toContain('Colour profile')
    const types = webpChunkTypes(r.bytes)
    expect(types).toEqual(['VP8X', 'ICCP', 'VP8 '])
    expect(riffSizeField(r.bytes)).toBe(r.bytes.length - 8)
  })

  it('emits its own 0x00 pad byte, never the source pad', () => {
    // Always-kept odd-size chunk whose pad byte is non-zero garbage in the input.
    const alphOdd = chunk('ALPH', [1, 2, 3, 4, 5]) // 5 bytes → pad
    alphOdd[alphOdd.length - 1] = 0xaa // poison the pad byte
    const input = riff(vp8x(F_ALPHA), alphOdd, fixtureChunk('VP8 '))
    const r = stripWebp(input, { keepDisplay: true })
    const alphOut = rawChunks(r.bytes).find((c) => c.type === 'ALPH')!.bytes
    expect(alphOut.length).toBe(14) // 8 header + 5 data + 1 pad
    expect(alphOut[13]).toBe(0)
    expect([...alphOut.slice(8, 13)]).toEqual([1, 2, 3, 4, 5])
  })

  it('odd-size last kept chunk ending exactly at the RIFF limit: trailer fully gone, own pad emitted', () => {
    // RIFF size counts the odd chunk WITHOUT its pad byte; trailer bytes follow.
    // Copying through the pad would leak the first trailer byte as the pad.
    const alphOdd = chunk('ALPH', [9, 8, 7]).slice(0, -1) // 3 bytes data, NO pad byte
    const body = [...vp8x(F_ALPHA), ...fixtureChunk('VP8 '), ...alphOdd]
    const input = new Uint8Array([
      ...ascii('RIFF'), ...u32le(body.length + 4), ...ascii('WEBP'), ...body,
      0xde, 0xad, 0xbe, 0xef, // trailer
    ])
    const r = stripWebp(input, { keepDisplay: true })
    expect(r.removed).toContain('Trailer data')
    const alphOut = rawChunks(r.bytes).find((c) => c.type === 'ALPH')!.bytes
    expect(alphOut.length).toBe(12) // 8 + 3 + own pad
    expect(alphOut[11]).toBe(0) // NOT 0xde
    expect(r.bytes.includes(0xde)).toBe(false)
    expect(riffSizeField(r.bytes)).toBe(r.bytes.length - 8)
  })

  it('odd chunk with pad byte past EOF: clean output with proper own pad', () => {
    const alphOdd = chunk('ALPH', [9, 8, 7]).slice(0, -1) // 3 bytes data, NO pad byte
    const body = [...vp8x(F_ALPHA), ...fixtureChunk('VP8 '), ...alphOdd]
    const input = new Uint8Array([...ascii('RIFF'), ...u32le(body.length + 4), ...ascii('WEBP'), ...body])
    const r = stripWebp(input, { keepDisplay: true })
    expect(r.removed).not.toContain('Trailer data')
    const alphOut = rawChunks(r.bytes).find((c) => c.type === 'ALPH')!.bytes
    expect(alphOut.length).toBe(12)
    expect(alphOut[11]).toBe(0)
    expect(riffSizeField(r.bytes)).toBe(r.bytes.length - 8)
    // and the padded output is idempotent
    const again = stripWebp(r.bytes, { keepDisplay: true })
    expect(Buffer.compare(Buffer.from(again.bytes), Buffer.from(r.bytes))).toBe(0)
  })

  it('handles a VP8L-only (simple lossless) file round-trip', () => {
    const vp8l = chunk('VP8L', [0x2f, 0x00, 0x00, 0x00, 0x00, 0x07, 0x10, 0x11, 0x88, 0x88])
    const input = riff(vp8l)
    const r = stripWebp(input, { keepDisplay: true })
    expect(webpChunkTypes(r.bytes)).toEqual(['VP8L'])
    expect(r.removed).toEqual([])
    expect(Buffer.compare(Buffer.from(r.bytes), Buffer.from(input))).toBe(0)
  })

  it('does not mutate the input', () => {
    const before = new Uint8Array(buf)
    stripWebp(buf, { keepDisplay: true })
    stripWebp(buf, { keepDisplay: false })
    expect(Buffer.compare(Buffer.from(buf), Buffer.from(before))).toBe(0)
  })

  it('truncates trailer bytes beyond the RIFF size and reports them', () => {
    const withTrailer = new Uint8Array([...buf, ...ascii('ftypmp42'), 0xde, 0xad, 0xbe, 0xef])
    const r = stripWebp(withTrailer, { keepDisplay: true })
    expect(r.removed).toContain('Trailer data')
    const plain = stripWebp(buf, { keepDisplay: true })
    expect(Buffer.compare(Buffer.from(r.bytes), Buffer.from(plain.bytes))).toBe(0)
    expect(plain.removed).not.toContain('Trailer data')
  })

  it('is idempotent', () => {
    const once = stripWebp(buf, { keepDisplay: true })
    const twice = stripWebp(once.bytes, { keepDisplay: true })
    expect(Buffer.compare(Buffer.from(once.bytes), Buffer.from(twice.bytes))).toBe(0)
    expect(twice.removed).toEqual([])
  })

  it('rejects non-WebP input', () => {
    expect(() => stripWebp(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]), { keepDisplay: true })).toThrow()
    expect(() => stripWebp(new Uint8Array(0), { keepDisplay: true })).toThrow()
    // RIFF but not WEBP (e.g. WAV)
    const wav = new Uint8Array([...ascii('RIFF'), ...u32le(4), ...ascii('WAVE')])
    expect(() => stripWebp(wav, { keepDisplay: true })).toThrow()
  })

  it('throws on truncated input', () => {
    expect(() => stripWebp(buf.slice(0, 12), { keepDisplay: true })).toThrow() // header only
    expect(() => stripWebp(buf.slice(0, 20), { keepDisplay: true })).toThrow() // mid-VP8X
    expect(() => stripWebp(buf.slice(0, buf.length - 40), { keepDisplay: true })).toThrow() // mid-XMP
  })

  it('fuzz smoke: seeded mutations and truncations never hang', () => {
    let s = 0x2f6e2b1
    const rnd = () => {
      s = (Math.imul(s, 48271) >>> 0) % 0x7fffffff
      return s / 0x7fffffff
    }
    for (let n = 0; n < 300; n++) {
      const m = new Uint8Array(buf)
      let input: Uint8Array
      if (rnd() < 0.5) {
        m[Math.floor(rnd() * m.length)] = Math.floor(rnd() * 256)
        input = m
      } else {
        input = m.slice(0, Math.floor(rnd() * m.length))
      }
      try {
        const r = stripWebp(input, { keepDisplay: rnd() < 0.5 })
        expect(r.bytes).toBeInstanceOf(Uint8Array)
      } catch (e) {
        expect(e).toBeInstanceOf(Error)
      }
    }
  })
})
