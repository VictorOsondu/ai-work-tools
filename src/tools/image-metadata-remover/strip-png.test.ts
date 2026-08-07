import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { stripPng, pngChunkTypes } from './strip/png'
import exifr from 'exifr'

const buf = new Uint8Array(readFileSync('src/fixtures/meta.png'))
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

// --- helpers -----------------------------------------------------------------

/** Slice a PNG into raw chunk records (full bytes incl. len+type+crc). */
function rawChunks(b: Uint8Array): { type: string; bytes: Uint8Array; data: Uint8Array }[] {
  const out: { type: string; bytes: Uint8Array; data: Uint8Array }[] = []
  let i = 8
  while (i < b.length) {
    const len = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0
    const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7])
    out.push({ type, bytes: b.slice(i, i + 12 + len), data: b.slice(i + 8, i + 8 + len) })
    i += 12 + len
    if (type === 'IEND') break
  }
  return out
}

// CRC32 (PNG polynomial) so synthetic chunks are structurally valid
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(bytes: number[]): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
function chunk(type: string, data: number[]): number[] {
  const body = [...ascii(type), ...data]
  const crc = crc32(body)
  return [
    (data.length >> 24) & 0xff, (data.length >> 16) & 0xff, (data.length >> 8) & 0xff, data.length & 0xff,
    ...body,
    (crc >> 24) & 0xff, (crc >> 16) & 0xff, (crc >> 8) & 0xff, crc & 0xff,
  ]
}

/** Build a synthetic PNG: fixture IHDR + injected chunks + fixture IDAT + IEND. */
function synth(...extra: number[][]): Uint8Array {
  const cs = rawChunks(buf)
  const ihdr = cs.find((c) => c.type === 'IHDR')!.bytes
  const idat = cs.find((c) => c.type === 'IDAT')!.bytes
  const iend = cs.find((c) => c.type === 'IEND')!.bytes
  return new Uint8Array([...SIG, ...ihdr, ...extra.flat(), ...idat, ...iend])
}

// --- tests -------------------------------------------------------------------

describe('pngChunkTypes', () => {
  it('lists the fixture chunks in order', () => {
    expect(pngChunkTypes(buf)).toEqual(['IHDR', 'tEXt', 'iTXt', 'eXIf', 'IDAT', 'IEND'])
  })
  it('throws on non-PNG input', () => {
    expect(() => pngChunkTypes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toThrow()
  })
})

describe('stripPng', () => {
  it('preserves the signature and structural chunks; IDAT is byte-identical (lossless)', () => {
    const out = stripPng(buf, { keepDisplay: true }).bytes
    expect([...out.slice(0, 8)]).toEqual(SIG)
    const types = pngChunkTypes(out)
    expect(types).toContain('IHDR')
    expect(types).toContain('IDAT')
    expect(types).toContain('IEND')
    const idatIn = rawChunks(buf).find((c) => c.type === 'IDAT')!.bytes
    const idatOut = rawChunks(out).find((c) => c.type === 'IDAT')!.bytes
    expect(Buffer.compare(Buffer.from(idatOut), Buffer.from(idatIn))).toBe(0)
  })

  it('removes all metadata chunk types', () => {
    for (const keepDisplay of [true, false]) {
      const out = stripPng(buf, { keepDisplay }).bytes
      const types = pngChunkTypes(out)
      for (const t of ['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']) expect(types).not.toContain(t)
    }
  })

  it('exifr finds no Make and no XMP creator in the output', async () => {
    const meta = await exifr.parse(buf.buffer, { xmp: true }) ?? {}
    expect(meta.Make ?? meta.Creator ?? meta.creator).toBeDefined() // fixture really has metadata
    const out = stripPng(buf, { keepDisplay: true }).bytes
    const clean = await exifr.parse(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength), { xmp: true }) ?? {}
    expect(clean.Make).toBeUndefined()
    expect(clean.Creator ?? clean.creator).toBeUndefined()
  })

  it('reports removed labels for the fixture', () => {
    const r = stripPng(buf, { keepDisplay: true })
    expect(r.removed).toContain('Comments')
    expect(r.removed).toContain('XMP')
    expect(r.removed).toContain('EXIF')
  })

  it('labels non-XMP iTXt, zTXt and tIME correctly', () => {
    const itxtPlain = chunk('iTXt', [...ascii('Description'), 0, 0, 0, 0, 0, ...ascii('hello')])
    const ztxt = chunk('zTXt', [...ascii('Comment'), 0, 0, 1, 2, 3])
    const time = chunk('tIME', [0x07, 0xe2, 1, 1, 0, 0, 0])
    const r = stripPng(synth(itxtPlain, ztxt, time), { keepDisplay: true })
    expect(r.removed).toContain('Comments')
    expect(r.removed).toContain('Timestamps')
    expect(r.removed).not.toContain('XMP')
    const types = pngChunkTypes(r.bytes)
    for (const t of ['iTXt', 'zTXt', 'tIME']) expect(types).not.toContain(t)
  })

  it('keeps iCCP only in keepDisplay mode, reported as Colour profile', () => {
    const iccp = chunk('iCCP', [...ascii('icc'), 0, 0, 1, 2, 3, 4])
    const kd = stripPng(synth(iccp), { keepDisplay: true })
    expect(pngChunkTypes(kd.bytes)).toContain('iCCP')
    expect(kd.kept).toContain('Colour profile')
    const wipe = stripPng(synth(iccp), { keepDisplay: false })
    expect(pngChunkTypes(wipe.bytes)).not.toContain('iCCP')
    expect(wipe.removed).toContain('Colour profile')
  })

  it('drops unknown/private chunks with a deduped "(vendor data)" label', () => {
    const prvt = chunk('prVt', ascii('vendor junk'))
    const prvt2 = chunk('prVt', ascii('more junk'))
    const r = stripPng(synth(prvt, prvt2), { keepDisplay: true })
    expect(pngChunkTypes(r.bytes)).not.toContain('prVt')
    expect(r.removed.filter((l) => l === 'prVt (vendor data)')).toHaveLength(1)
  })

  it('keeps cICP only in keepDisplay mode, reported as Colour profile', () => {
    const cicp = chunk('cICP', [9, 16, 0, 1])
    const kd = stripPng(synth(cicp), { keepDisplay: true })
    expect(pngChunkTypes(kd.bytes)).toContain('cICP')
    expect(kd.kept).toContain('Colour profile')
    const wipe = stripPng(synth(cicp), { keepDisplay: false })
    expect(pngChunkTypes(wipe.bytes)).not.toContain('cICP')
    expect(wipe.removed).toContain('Colour profile')
  })

  it('preserves APNG chunks in order while removing interleaved metadata', () => {
    const cs = rawChunks(buf)
    const ihdr = cs.find((c) => c.type === 'IHDR')!.bytes
    const idat = cs.find((c) => c.type === 'IDAT')!.bytes
    const iend = cs.find((c) => c.type === 'IEND')!.bytes
    const actl = chunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0])
    const fctl0 = chunk('fcTL', [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 100, 0, 0])
    const fctl1 = chunk('fcTL', [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 100, 0, 0])
    const fdat = chunk('fdAT', [0, 0, 0, 2, 1, 2, 3])
    const text = chunk('tEXt', [...ascii('Comment'), 0, ...ascii('interleaved secret')])
    const apng = new Uint8Array([
      ...SIG, ...ihdr, ...actl, ...fctl0, ...text, ...idat, ...fctl1, ...fdat, ...iend,
    ])
    const r = stripPng(apng, { keepDisplay: true })
    expect(pngChunkTypes(r.bytes)).toEqual(['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'IEND'])
    expect(r.removed).toContain('Comments')
    // kept APNG chunks byte-identical incl. CRC
    const outChunks = rawChunks(r.bytes)
    expect(Buffer.compare(Buffer.from(outChunks[1].bytes), Buffer.from(new Uint8Array(actl)))).toBe(0)
    expect(Buffer.compare(Buffer.from(outChunks[5].bytes), Buffer.from(new Uint8Array(fdat)))).toBe(0)
  })

  it('copies kept chunks byte-identically including CRC', () => {
    const out = stripPng(buf, { keepDisplay: true }).bytes
    const inChunks = rawChunks(buf)
    for (const c of rawChunks(out)) {
      const orig = inChunks.find((o) => o.type === c.type)!
      expect(Buffer.compare(Buffer.from(c.bytes), Buffer.from(orig.bytes))).toBe(0)
    }
  })

  it('truncates post-IEND trailer data and reports it', () => {
    const withTrailer = new Uint8Array([...buf, ...ascii('ftypmp42'), 0xde, 0xad, 0xbe, 0xef])
    const r = stripPng(withTrailer, { keepDisplay: true })
    expect(r.removed).toContain('Trailer data')
    const plain = stripPng(buf, { keepDisplay: true })
    expect(Buffer.compare(Buffer.from(r.bytes), Buffer.from(plain.bytes))).toBe(0)
    expect(plain.removed).not.toContain('Trailer data')
  })

  it('is idempotent', () => {
    const once = stripPng(buf, { keepDisplay: true })
    const twice = stripPng(once.bytes, { keepDisplay: true })
    expect(Buffer.compare(Buffer.from(once.bytes), Buffer.from(twice.bytes))).toBe(0)
    expect(twice.removed).toEqual([])
  })

  it('rejects non-PNG input', () => {
    expect(() => stripPng(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]), { keepDisplay: true })).toThrow()
    expect(() => stripPng(new Uint8Array(0), { keepDisplay: true })).toThrow()
  })

  it('throws on truncated input', () => {
    expect(() => stripPng(buf.slice(0, 8), { keepDisplay: true })).toThrow() // signature only
    expect(() => stripPng(buf.slice(0, 20), { keepDisplay: true })).toThrow() // mid-IHDR
    expect(() => stripPng(buf.slice(0, buf.length - 4), { keepDisplay: true })).toThrow() // missing IEND crc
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
        const r = stripPng(input, { keepDisplay: rnd() < 0.5 })
        expect(r.bytes).toBeInstanceOf(Uint8Array)
      } catch (e) {
        expect(e).toBeInstanceOf(Error)
      }
    }
  })
})
