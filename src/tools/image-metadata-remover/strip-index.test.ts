import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { stripImage, detectFormat, UnsupportedFormatError } from './strip/index'
import { stripJpeg } from './strip/jpeg'
import { stripPng } from './strip/png'
import { stripWebp } from './strip/webp'

const jpg = new Uint8Array(readFileSync('src/fixtures/gps.jpg'))
const png = new Uint8Array(readFileSync('src/fixtures/meta.png'))
const webp = new Uint8Array(readFileSync('src/fixtures/meta.webp'))

const ascii = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)))

// Minimal HEIC-shaped ISO-BMFF: [size][ftyp][heic brand]
const heic = new Uint8Array([0x00, 0x00, 0x00, 0x18, ...ascii('ftypheic'), ...ascii('heicmif1hevc')])

describe('detectFormat', () => {
  it('detects each fixture', () => {
    expect(detectFormat(jpg)).toBe('jpeg')
    expect(detectFormat(png)).toBe('png')
    expect(detectFormat(webp)).toBe('webp')
  })
  it('returns null for HEIC, garbage, empty and RIFF-but-not-WebP inputs', () => {
    expect(detectFormat(heic)).toBeNull()
    expect(detectFormat(ascii('this is not an image at all'))).toBeNull()
    expect(detectFormat(new Uint8Array(0))).toBeNull()
    // RIFF container that is a WAV, not a WebP
    expect(detectFormat(new Uint8Array([...ascii('RIFF'), 4, 0, 0, 0, ...ascii('WAVE')]))).toBeNull()
    // Truncated: RIFF header with no form type
    expect(detectFormat(ascii('RIFF'))).toBeNull()
  })
})

describe('stripImage', () => {
  it('dispatches JPEG and matches stripJpeg output', () => {
    const out = stripImage(jpg, { keepDisplay: true })
    expect(out.format).toBe('jpeg')
    expect(out.bytes).toEqual(stripJpeg(jpg, { keepDisplay: true }).bytes)
    expect(out.removed).toContain('EXIF')
  })
  it('dispatches PNG and matches stripPng output', () => {
    const out = stripImage(png, { keepDisplay: false })
    expect(out.format).toBe('png')
    expect(out.bytes).toEqual(stripPng(png, { keepDisplay: false }).bytes)
    expect(out.removed).toContain('EXIF')
  })
  it('dispatches WebP and matches stripWebp output', () => {
    const out = stripImage(webp, { keepDisplay: true })
    expect(out.format).toBe('webp')
    expect(out.bytes).toEqual(stripWebp(webp, { keepDisplay: true }).bytes)
    expect(out.removed).toContain('EXIF')
  })
  it('throws a typed UnsupportedFormatError for HEIC bytes', () => {
    expect(() => stripImage(heic, { keepDisplay: true })).toThrowError(UnsupportedFormatError)
  })
  it('throws UnsupportedFormatError for garbage bytes', () => {
    const err = (() => {
      try {
        stripImage(ascii('garbage bytes, definitely not an image'), { keepDisplay: false })
        return null
      } catch (e) {
        return e
      }
    })()
    expect(err).toBeInstanceOf(UnsupportedFormatError)
    expect((err as Error).name).toBe('UnsupportedFormatError')
  })
})
