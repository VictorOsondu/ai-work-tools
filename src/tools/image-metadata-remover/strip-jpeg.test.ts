import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { stripJpeg } from './strip/jpeg'
import exifr from 'exifr'

const buf = new Uint8Array(readFileSync('src/fixtures/gps.jpg'))
const sosOffset = (b: Uint8Array) => {
  for (let i = 2; i < b.length - 1; i++) if (b[i] === 0xff && b[i + 1] === 0xda) return i
  throw new Error('no SOS')
}
const eoiEnd = (b: Uint8Array) => {
  for (let i = b.length - 2; i >= 0; i--) if (b[i] === 0xff && b[i + 1] === 0xd9) return i + 2
  throw new Error('no EOI')
}

// Synthetic JPEG helpers for segment-policy tests
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
const seg = (marker: number, payload: number[]) => {
  const len = payload.length + 2
  return [0xff, marker, (len >> 8) & 0xff, len & 0xff, ...payload]
}
// minimal "scan": SOS header + a little entropy data (incl. FF00 stuffing) + EOI
const TAIL = [...seg(0xda, [0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]), 0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd9]
const synth = (...segs: number[][]) => new Uint8Array([0xff, 0xd8, ...segs.flat(), ...TAIL])
const hasHeaderMarker = (b: Uint8Array, marker: number) => {
  const end = sosOffset(b)
  for (let i = 2; i < end - 1; i++) if (b[i] === 0xff && b[i + 1] === marker) return true
  return false
}
const ICC_SEG = seg(0xe2, [...ascii('ICC_PROFILE\0'), 1, 1, 0xaa, 0xbb, 0xcc])
const EXIF_ORIENT1_SEG = seg(0xe1, [
  ...ascii('Exif\0\0'),
  0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, // II*\0, IFD0 @8
  0x01, 0x00, // 1 entry
  0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, // Orientation = 1
  0x00, 0x00, 0x00, 0x00,
])

describe('stripJpeg', () => {
  it('removes EXIF GPS/device/date but keeps a valid JPEG', async () => {
    const out = stripJpeg(buf, { keepDisplay: true }).bytes
    expect([out[0], out[1]]).toEqual([0xff, 0xd8])
    const meta = await exifr.parse(out.buffer, { gps: true, tiff: true }) ?? {}
    expect(meta.latitude).toBeUndefined()
    expect(meta.Make).toBeUndefined()
    expect(meta.DateTimeOriginal).toBeUndefined()
    expect(meta.Artist).toBeUndefined()
  })
  it('preserves orientation via a minimal rebuilt EXIF block in keepDisplay mode', async () => {
    const out = stripJpeg(buf, { keepDisplay: true }).bytes
    const meta = await exifr.parse(out.buffer, { translateValues: false }) ?? {}
    expect(meta.Orientation).toBe(6)
  })
  it('wipe mode drops orientation and ICC too', async () => {
    const out = stripJpeg(buf, { keepDisplay: false }).bytes
    const meta = await exifr.parse(out.buffer) ?? {}
    expect(meta.Orientation).toBeUndefined()
  })
  it('reports removed and kept segments', () => {
    const r = stripJpeg(buf, { keepDisplay: true })
    expect(r.removed).toContain('EXIF')
    expect(r.kept).toContain('Orientation')
  })
  it('image data from SOS onward is byte-identical (lossless)', () => {
    const out = stripJpeg(buf, { keepDisplay: true }).bytes
    const a = out.slice(sosOffset(out)), b = buf.slice(sosOffset(buf), eoiEnd(buf))
    expect(Buffer.compare(Buffer.from(a), Buffer.from(b))).toBe(0)
  })
  it('is idempotent', () => {
    const once = stripJpeg(buf, { keepDisplay: true }).bytes
    const twice = stripJpeg(once, { keepDisplay: true }).bytes
    expect(Buffer.compare(Buffer.from(once), Buffer.from(twice))).toBe(0)
  })
  it('rejects non-JPEG input', () => {
    expect(() => stripJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), { keepDisplay: true })).toThrow()
  })

  it('drops post-EOI trailer data (Motion Photo style) and reports it', () => {
    const trailer = [...ascii('ftypmp42'), 0x00, 0x01, 0x02, 0x03, 0xde, 0xad, 0xbe, 0xef]
    const withTrailer = new Uint8Array([...buf, ...trailer])
    const r = stripJpeg(withTrailer, { keepDisplay: true })
    expect(r.removed).toContain('Trailer data')
    expect([r.bytes[r.bytes.length - 2], r.bytes[r.bytes.length - 1]]).toEqual([0xff, 0xd9])
    // trailer-free output equals the plain-strip output
    const plain = stripJpeg(buf, { keepDisplay: true })
    expect(Buffer.compare(Buffer.from(r.bytes), Buffer.from(plain.bytes))).toBe(0)
    expect(plain.removed).not.toContain('Trailer data')
  })
  it('drops extended XMP continuation APP1 segments', () => {
    const xmpExt = seg(0xe1, [...ascii('http://ns.adobe.com/xmp/extension/'), 0x00, 0x41, 0x42])
    const r = stripJpeg(synth(xmpExt), { keepDisplay: true })
    expect(r.removed).toContain('XMP')
    expect(hasHeaderMarker(r.bytes, 0xe1)).toBe(false)
  })
  it('drops a JFXX APP0 thumbnail carrying a JPEG with intact EXIF GPS', () => {
    // Reviewer scenario: JFXX APP0 (extension code 0x10 = JPEG-compressed
    // thumbnail) whose payload is the entire gps.jpg fixture — a full JPEG
    // with EXIF Make=TestCam + GPS. A blanket "keep APP0" policy leaks it.
    const jfxx = seg(0xe0, [...ascii('JFXX\0'), 0x10, ...buf])
    const r = stripJpeg(synth(jfxx), { keepDisplay: true })
    expect(r.removed).toContain('Thumbnail')
    // No JFXX identifier anywhere in the output
    const outStr = Buffer.from(r.bytes).toString('latin1')
    expect(outStr).not.toContain('JFXX')
    // The embedded EXIF (byte sequence "TestCam") must be gone entirely
    expect(outStr).not.toContain('TestCam')
  })
  it('non-JFIF/JFXX APP0 is dropped as vendor data', () => {
    const app0odd = seg(0xe0, [...ascii('AVI1\0'), 1, 2, 3])
    const r = stripJpeg(synth(app0odd), { keepDisplay: true })
    expect(r.removed).toContain('APP0 (vendor data)')
    expect(hasHeaderMarker(r.bytes, 0xe0)).toBe(false)
  })
  it('JFIF APP0 with an embedded RGB thumbnail is truncated to the 16-byte core', () => {
    // JFIF payload: id(5) + version(2) + units(1) + densities(4) + 2x2 thumb
    // dims + 12 RGB bytes = declared uncompressed thumbnail.
    const rgb = [0xde, 0xad, 0xbe, 0xef, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]
    const jfifThumb = seg(0xe0, [...ascii('JFIF\0'), 1, 1, 0, 0, 72, 0, 72, 2, 2, ...rgb])
    const r = stripJpeg(synth(jfifThumb), { keepDisplay: true })
    expect(r.removed).toContain('Thumbnail')
    // Output APP0 is exactly the 16-byte core with zeroed thumbnail dims
    const b = r.bytes
    expect([b[2], b[3]]).toEqual([0xff, 0xe0])
    expect((b[4] << 8) | b[5]).toBe(16) // segment length
    expect(Buffer.from(b.subarray(6, 11)).toString('latin1')).toBe('JFIF\0')
    expect([b[18], b[19]]).toEqual([0, 0]) // Xthumbnail/Ythumbnail zeroed
    // Thumbnail RGB bytes gone; next marker follows immediately
    expect(b[20]).toBe(0xff)
    expect(Buffer.from(b).toString('latin1')).not.toContain('\xde\xad\xbe\xef')
  })
  it('plain JFIF APP0 without thumbnail passes through byte-identically', () => {
    const jfif = seg(0xe0, [...ascii('JFIF\0'), 1, 1, 0, 0, 72, 0, 72, 0, 0])
    const r = stripJpeg(synth(jfif), { keepDisplay: true })
    expect(r.removed).not.toContain('Thumbnail')
    expect(Array.from(r.bytes.subarray(2, 2 + jfif.length))).toEqual(jfif)
  })
  it('allowlist: unknown APPn segments are dropped and labelled', () => {
    const app5 = seg(0xe5, ascii('VENDORJUNK'))
    const app2mpf = seg(0xe2, [...ascii('MPF\0'), 1, 2, 3])
    const app1odd = seg(0xe1, ascii('NotExifNotXmp'))
    const r = stripJpeg(synth(app5, app2mpf, app1odd), { keepDisplay: true })
    expect(r.removed).toContain('APP5 (vendor data)')
    expect(r.removed).toContain('APP2 (vendor data)')
    expect(r.removed).toContain('APP1 (vendor data)')
    expect(hasHeaderMarker(r.bytes, 0xe5)).toBe(false)
    expect(hasHeaderMarker(r.bytes, 0xe2)).toBe(false)
    expect(hasHeaderMarker(r.bytes, 0xe1)).toBe(false)
  })
  it('keeps ICC APP2 in keepDisplay mode, drops it in wipe mode', () => {
    const kd = stripJpeg(synth(ICC_SEG), { keepDisplay: true })
    expect(kd.kept).toContain('Colour profile')
    expect(hasHeaderMarker(kd.bytes, 0xe2)).toBe(true)
    const wipe = stripJpeg(synth(ICC_SEG), { keepDisplay: false })
    expect(wipe.removed).toContain('Colour profile')
    expect(hasHeaderMarker(wipe.bytes, 0xe2)).toBe(false)
  })
  it('orientation 1 or absent EXIF produces no rebuilt EXIF segment', () => {
    const withO1 = stripJpeg(synth(EXIF_ORIENT1_SEG), { keepDisplay: true })
    expect(hasHeaderMarker(withO1.bytes, 0xe1)).toBe(false)
    expect(withO1.kept).not.toContain('Orientation')
    const noExif = stripJpeg(synth(), { keepDisplay: true })
    expect(hasHeaderMarker(noExif.bytes, 0xe1)).toBe(false)
    expect(noExif.kept).not.toContain('Orientation')
  })
  it('throws on truncated input', () => {
    expect(() => stripJpeg(buf.slice(0, 10), { keepDisplay: true })).toThrow()
    expect(() => stripJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe1]), { keepDisplay: true })).toThrow()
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
        const r = stripJpeg(input, { keepDisplay: rnd() < 0.5 })
        expect(r.bytes).toBeInstanceOf(Uint8Array)
      } catch (e) {
        expect(e).toBeInstanceOf(Error)
      }
    }
  })
})
