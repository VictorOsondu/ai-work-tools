// Format dispatcher for the metadata strippers.
// Detects the image format by MAGIC BYTES (never extension or MIME type) and
// routes to the matching stripper. Anything that isn't a JPEG, PNG or WebP
// gets a typed UnsupportedFormatError so callers can show an honest
// "not supported" message rather than a generic failure.
//
// Also home of the shared StripResult shape returned by all three strippers
// (they import it back as a type-only import — erased at compile time, so the
// module cycle is harmless).

export interface StripResult {
  bytes: Uint8Array<ArrayBuffer> // freshly allocated by the strippers — safe to hand to Blob etc.
  removed: string[]
  kept: string[]
}

export type ImageFormat = 'jpeg' | 'png' | 'webp'

export interface StripImageResult extends StripResult {
  format: ImageFormat
}

export class UnsupportedFormatError extends Error {
  constructor(message = 'Unsupported image format — only JPEG, PNG and WebP are supported') {
    super(message)
    this.name = 'UnsupportedFormatError'
  }
}

import { stripJpeg } from './jpeg'
import { stripPng } from './png'
import { stripWebp } from './webp'

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function bytesAt(b: Uint8Array, off: number, ascii: string): boolean {
  if (off + ascii.length > b.length) return false
  for (let i = 0; i < ascii.length; i++) if (b[off + i] !== ascii.charCodeAt(i)) return false
  return true
}

/** Detect the image format by magic bytes; null when unrecognised. */
export function detectFormat(input: Uint8Array): ImageFormat | null {
  if (input.length >= 2 && input[0] === 0xff && input[1] === 0xd8) return 'jpeg'
  if (input.length >= 8 && PNG_SIG.every((v, i) => input[i] === v)) return 'png'
  if (input.length >= 12 && bytesAt(input, 0, 'RIFF') && bytesAt(input, 8, 'WEBP')) return 'webp'
  return null
}

/** Strip metadata from a JPEG/PNG/WebP, detected by magic bytes. */
export function stripImage(input: Uint8Array, opts: { keepDisplay: boolean }): StripImageResult {
  const format = detectFormat(input)
  switch (format) {
    case 'jpeg':
      return { format, ...stripJpeg(input, opts) }
    case 'png':
      return { format, ...stripPng(input, opts) }
    case 'webp':
      return { format, ...stripWebp(input, opts) }
    default:
      throw new UnsupportedFormatError()
  }
}
