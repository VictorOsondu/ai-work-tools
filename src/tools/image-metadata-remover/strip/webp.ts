// Lossless WebP metadata stripper.
// Removes privacy-sensitive metadata chunks (EXIF, XMP, unknown/vendor) and
// post-container trailer data while leaving image data untouched. Keep policy
// is an ALLOWLIST: image/structural chunks (VP8 , VP8L, VP8X, ALPH, ANIM,
// ANMF) are always kept; ICCP colour-profile chunks only in keepDisplay mode.
// Kept chunks are copied byte-identically (header + data); odd-size chunks
// get a freshly written 0x00 pad byte — the source pad byte is NEVER copied,
// so a poisoned or missing input pad can neither leak data nor corrupt the
// output. The VP8X flags byte is patched so the EXIF/XMP/ICC feature bits
// reflect the output (WebP chunks carry no CRC, so patching in place is
// safe). The RIFF size field is recomputed. Pure typed-array module: only a
// type-only import (erased at compile).
//
// Orientation note: browsers DO honour WebP EXIF orientation, and it is lost
// when the EXIF chunk drops — document-and-accept (encoders typically bake
// rotation into the pixels; the UI should mention this if relevant).
//
// VP8X note: when stripping leaves a VP8X with NO extended features (no
// ICC/alpha/EXIF/XMP/animation) the VP8X is still kept — rewriting the file
// to the simple (VP8-only) container format is out of scope. A VP8X with all
// feature bits clear is valid per the spec.

import type { StripResult } from './index'

// VP8X flags byte (chunk data byte 0)
const F_ICC = 0x20
const F_EXIF = 0x08
const F_XMP = 0x04

// Always kept: image data + structural/display-critical chunks.
const ALWAYS_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF'])

// Kept only in keepDisplay mode, reported as 'Colour profile'.
const DISPLAY_KEEP = new Set(['ICCP'])

const PAD = new Uint8Array([0]) // our own pad byte for odd-size kept chunks

function fourccAt(b: Uint8Array, i: number): string {
  return String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3])
}

function u32le(b: Uint8Array, i: number): number {
  return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0
}

/** Validate RIFF/WEBP header; returns the end of the chunk area (exclusive). */
function checkHeader(input: Uint8Array): number {
  if (input.length < 12) throw new Error('Not a WebP: too short')
  if (fourccAt(input, 0) !== 'RIFF') throw new Error('Not a WebP: missing RIFF header')
  if (fourccAt(input, 8) !== 'WEBP') throw new Error('Not a WebP: missing WEBP form type')
  const riffSize = u32le(input, 4)
  const end = 8 + riffSize
  if (end > input.length) throw new Error('Corrupt WebP: RIFF size exceeds file length')
  if (end < 12) throw new Error('Corrupt WebP: RIFF size too small')
  return end
}

/** Read one chunk at offset i; end is exclusive and includes the pad byte. */
function readChunk(input: Uint8Array, i: number, limit: number): { type: string; dataStart: number; size: number; end: number } {
  if (i + 8 > limit) throw new Error(`Corrupt WebP: truncated chunk header at offset ${i}`)
  const type = fourccAt(input, i)
  for (let k = i; k < i + 4; k++) {
    const c = input[k]
    if (c < 0x20 || c > 0x7e) throw new Error(`Corrupt WebP: invalid chunk fourcc at offset ${i}`)
  }
  const size = u32le(input, i + 4)
  const end = i + 8 + size + (size & 1)
  if (i + 8 + size > limit) throw new Error(`Corrupt WebP: truncated chunk at offset ${i}`)
  return { type, dataStart: i + 8, size, end }
}

/** Ordered list of chunk fourccs in a WebP. Used by tests/UI. */
export function webpChunkTypes(input: Uint8Array): string[] {
  const limit = checkHeader(input)
  const types: string[] = []
  let i = 12
  while (i + 8 <= limit) {
    const { type, end } = readChunk(input, i, limit)
    types.push(type)
    i = end
  }
  return types
}

export function stripWebp(input: Uint8Array, opts: { keepDisplay: boolean }): StripResult {
  const limit = checkHeader(input)

  const parts: Uint8Array[] = []
  const removed = new Set<string>()
  const kept = new Set<string>()
  let vp8xIndex = -1 // index in parts of the (copied) VP8X chunk
  let iccpKept = false

  let i = 12
  while (i + 8 <= limit) {
    const { type, dataStart, size, end } = readChunk(input, i, limit)

    let keep: boolean
    if (ALWAYS_KEEP.has(type)) {
      keep = true
    } else if (DISPLAY_KEEP.has(type)) {
      keep = opts.keepDisplay
      if (keep) {
        kept.add('Colour profile')
        iccpKept = true
      } else removed.add('Colour profile')
    } else {
      keep = false
      if (type === 'EXIF') removed.add('EXIF')
      else if (type === 'XMP ') removed.add('XMP')
      else removed.add(`${type.trim()} (vendor data)`)
    }

    if (keep) {
      const chunkEnd = dataStart + size // header + data only — source pad byte never copied
      if (type === 'VP8X' && vp8xIndex === -1) {
        // Only the first VP8X is patched; duplicate VP8X chunks are spec-invalid.
        vp8xIndex = parts.length
        parts.push(input.slice(i, chunkEnd)) // mutable copy — flags get patched below
      } else {
        parts.push(input.subarray(i, chunkEnd)) // byte-identical copy
      }
      if (size & 1) parts.push(PAD) // emit our own 0x00 pad byte
    }
    i = end
  }

  // Leftover bytes inside the RIFF area too short for a chunk header, or any
  // bytes appended beyond the declared RIFF size, are trailer data: truncate.
  if (i < input.length) removed.add('Trailer data')

  // Patch VP8X flags to reflect the output: EXIF/XMP always stripped; ICC bit
  // mirrors whether an ICCP chunk survived. Alpha/animation bits untouched.
  if (vp8xIndex !== -1) {
    const vp8x = parts[vp8xIndex]
    if (vp8x.length >= 9) {
      let flags = vp8x[8] & ~(F_EXIF | F_XMP)
      if (iccpKept) flags |= F_ICC
      else flags &= ~F_ICC
      vp8x[8] = flags
    }
  }

  const bodyLen = parts.reduce((n, c) => n + c.length, 0)
  const bytes = new Uint8Array(12 + bodyLen)
  // RIFF header with recomputed size field (= total length − 8)
  bytes[0] = 0x52; bytes[1] = 0x49; bytes[2] = 0x46; bytes[3] = 0x46 // RIFF
  const riffSize = bytes.length - 8
  bytes[4] = riffSize & 0xff
  bytes[5] = (riffSize >> 8) & 0xff
  bytes[6] = (riffSize >> 16) & 0xff
  bytes[7] = (riffSize >> 24) & 0xff
  bytes[8] = 0x57; bytes[9] = 0x45; bytes[10] = 0x42; bytes[11] = 0x50 // WEBP
  let off = 12
  for (const c of parts) {
    bytes.set(c, off)
    off += c.length
  }
  return { bytes, removed: [...removed], kept: [...kept] }
}
