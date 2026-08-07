// Lossless PNG metadata stripper.
// Removes privacy-sensitive metadata chunks (tEXt/zTXt/iTXt, eXIf, tIME and
// any unknown/private chunk) and post-IEND trailer data while leaving image
// data untouched. Keep policy is an ALLOWLIST: structural/display chunks are
// always kept; iCCP/cICP colour-profile chunks only in keepDisplay mode.
// Kept chunks are copied byte-identically (CRC preserved, no recompute).
// Pure typed-array module: only a type-only import (erased at compile).
//
// Orientation note: unlike the JPEG stripper, PNG eXIf is dropped in BOTH
// modes, including any EXIF Orientation tag it carries. Rebuilding a minimal
// eXIf chunk here would require computing a CRC32, and PNGs with a non-1
// orientation are rare in practice (encoders bake rotation into the pixels).
// Decision: document-and-accept — the UI should mention this if relevant.

import type { StripResult } from './index'

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

// Always kept: structural + display-critical (incl. APNG animation chunks).
const ALWAYS_KEEP = new Set([
  'IHDR', 'PLTE', 'IDAT', 'IEND',
  'tRNS', 'gAMA', 'cHRM', 'sRGB', 'sBIT', 'bKGD', 'pHYs', 'hIST', 'sPLT',
  'acTL', 'fcTL', 'fdAT',
])

// Kept only in keepDisplay mode, reported as 'Colour profile'.
const DISPLAY_KEEP = new Set(['iCCP', 'cICP'])

const XMP_KEYWORD = 'XML:com.adobe.xmp'

function checkSignature(input: Uint8Array): void {
  if (input.length < 8) throw new Error('Not a PNG: too short')
  for (let i = 0; i < 8; i++) {
    if (input[i] !== SIGNATURE[i]) throw new Error('Not a PNG: bad signature')
  }
}

/** Read one chunk header at offset i; returns type + end offset (exclusive of CRC). */
function readChunk(input: Uint8Array, i: number): { type: string; dataStart: number; end: number } {
  if (i + 8 > input.length) throw new Error(`Corrupt PNG: truncated chunk header at offset ${i}`)
  const len = ((input[i] << 24) | (input[i + 1] << 16) | (input[i + 2] << 8) | input[i + 3]) >>> 0
  if (len > 0x7fffffff) throw new Error(`Corrupt PNG: bad chunk length at offset ${i}`)
  for (let k = i + 4; k < i + 8; k++) {
    const c = input[k]
    if (!((c >= 65 && c <= 90) || (c >= 97 && c <= 122))) {
      throw new Error(`Corrupt PNG: invalid chunk type at offset ${i}`)
    }
  }
  const end = i + 12 + len
  if (end > input.length) throw new Error(`Corrupt PNG: truncated chunk at offset ${i}`)
  const type = String.fromCharCode(input[i + 4], input[i + 5], input[i + 6], input[i + 7])
  return { type, dataStart: i + 8, end }
}

/** Ordered list of chunk types in a PNG (stops after IEND). Used by tests/UI. */
export function pngChunkTypes(input: Uint8Array): string[] {
  checkSignature(input)
  const types: string[] = []
  let i = 8
  while (i < input.length) {
    const { type, end } = readChunk(input, i)
    types.push(type)
    i = end
    if (type === 'IEND') break
  }
  return types
}

/** True when an iTXt chunk's keyword is the XMP container keyword. */
function isXmpItxt(input: Uint8Array, dataStart: number, end: number): boolean {
  const dataEnd = end - 4 // exclude CRC
  if (dataStart + XMP_KEYWORD.length > dataEnd) return false
  for (let k = 0; k < XMP_KEYWORD.length; k++) {
    if (input[dataStart + k] !== XMP_KEYWORD.charCodeAt(k)) return false
  }
  // keyword must be null-terminated exactly here
  return dataStart + XMP_KEYWORD.length < dataEnd && input[dataStart + XMP_KEYWORD.length] === 0
}

export function stripPng(input: Uint8Array, opts: { keepDisplay: boolean }): StripResult {
  checkSignature(input)

  const parts: Uint8Array[] = [input.subarray(0, 8)]
  const removed = new Set<string>()
  const kept = new Set<string>()
  let sawIend = false

  let i = 8
  while (i < input.length) {
    const { type, dataStart, end } = readChunk(input, i)

    let keep: boolean
    if (ALWAYS_KEEP.has(type)) {
      keep = true
    } else if (DISPLAY_KEEP.has(type)) {
      keep = opts.keepDisplay
      if (keep) kept.add('Colour profile')
      else removed.add('Colour profile')
    } else {
      keep = false
      if (type === 'tEXt' || type === 'zTXt') removed.add('Comments')
      else if (type === 'iTXt') removed.add(isXmpItxt(input, dataStart, end) ? 'XMP' : 'Comments')
      else if (type === 'eXIf') removed.add('EXIF')
      else if (type === 'tIME') removed.add('Timestamps')
      else removed.add(`${type} (vendor data)`)
    }

    if (keep) parts.push(input.subarray(i, end)) // byte-identical copy, CRC preserved
    i = end
    if (type === 'IEND') {
      sawIend = true
      if (i < input.length) removed.add('Trailer data') // truncate post-IEND trailers
      break
    }
  }
  if (!sawIend) throw new Error('Corrupt PNG: missing IEND')

  const total = parts.reduce((n, c) => n + c.length, 0)
  const bytes = new Uint8Array(total)
  let off = 0
  for (const c of parts) {
    bytes.set(c, off)
    off += c.length
  }
  return { bytes, removed: [...removed], kept: [...kept] }
}
