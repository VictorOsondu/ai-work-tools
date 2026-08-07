// Lossless JPEG metadata stripper.
// Removes privacy-sensitive metadata segments (EXIF, XMP, IPTC, comments,
// vendor APPn) and any post-EOI trailer data (e.g. Motion Photo MP4s) while
// leaving compressed image data untouched. Keep policy is an ALLOWLIST:
// APP0 only when it is a JFIF header, and then truncated to its 16-byte
// thumbnail-free core (JFXX/vendor APP0 dropped); APP14 (Adobe colour
// transform) always; APP2 only when its payload is an ICC profile AND
// keepDisplay is set. Everything else in the APPn range is dropped. In keepDisplay mode a minimal EXIF block carrying
// only the Orientation tag is rebuilt so images still display the right way
// up. Pure typed-array module: only a type-only import (erased at compile).

import type { StripResult } from './index'

const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00] // "Exif\0\0"
const JFIF_ID = 'JFIF\0'
const JFXX_ID = 'JFXX\0' // JFIF extension APP0 — thumbnails (can embed a full JPEG with EXIF)
const XMP_HEADER = 'http://ns.adobe.com/xap/1.0/'
const XMP_EXT_HEADER = 'http://ns.adobe.com/xmp/extension/'
const ICC_HEADER = 'ICC_PROFILE\0'

function payloadStartsWith(b: Uint8Array, off: number, ascii: string): boolean {
  if (off + ascii.length > b.length) return false
  for (let i = 0; i < ascii.length; i++) if (b[off + i] !== ascii.charCodeAt(i)) return false
  return true
}

function payloadStartsWithBytes(b: Uint8Array, off: number, sig: number[]): boolean {
  if (off + sig.length > b.length) return false
  for (let i = 0; i < sig.length; i++) if (b[off + i] !== sig[i]) return false
  return true
}

/** Read Orientation (tag 0x0112) from an EXIF APP1 payload's IFD0. Returns 0 if absent/unparseable. */
function readOrientation(b: Uint8Array, payloadStart: number, payloadEnd: number): number {
  const tiff = payloadStart + 6 // skip "Exif\0\0"
  if (tiff + 8 > payloadEnd) return 0
  const b0 = b[tiff], b1 = b[tiff + 1]
  let little: boolean
  if (b0 === 0x49 && b1 === 0x49) little = true // "II"
  else if (b0 === 0x4d && b1 === 0x4d) little = false // "MM"
  else return 0
  const u16 = (off: number) => (little ? b[off] | (b[off + 1] << 8) : (b[off] << 8) | b[off + 1])
  const u32 = (off: number) =>
    little
      ? (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0
      : ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0
  if (u16(tiff + 2) !== 42) return 0
  const ifd0 = tiff + u32(tiff + 4)
  if (ifd0 + 2 > payloadEnd) return 0
  const count = u16(ifd0)
  for (let i = 0; i < count; i++) {
    const entry = ifd0 + 2 + i * 12
    if (entry + 12 > payloadEnd) return 0
    if (u16(entry) === 0x0112 && u16(entry + 2) === 3 && u32(entry + 4) >= 1) {
      return u16(entry + 8) // SHORT value lives in the first 2 bytes of the value field
    }
  }
  return 0
}

/** Build a minimal EXIF APP1 segment containing only IFD0 with Orientation. */
function buildOrientationSegment(orientation: number): Uint8Array {
  // payload: Exif\0\0 (6) + TIFF header II*\0 + offset 8 (8) + IFD0: count 1 (2) + entry (12) + next-IFD 0 (4) = 32
  const payloadLen = 32
  const seg = new Uint8Array(2 + 2 + payloadLen)
  let o = 0
  seg[o++] = 0xff; seg[o++] = 0xe1
  const len = payloadLen + 2
  seg[o++] = (len >> 8) & 0xff; seg[o++] = len & 0xff
  for (const c of EXIF_HEADER) seg[o++] = c
  // TIFF header, little-endian
  seg[o++] = 0x49; seg[o++] = 0x49; seg[o++] = 0x2a; seg[o++] = 0x00
  seg[o++] = 0x08; seg[o++] = 0x00; seg[o++] = 0x00; seg[o++] = 0x00 // IFD0 at offset 8
  seg[o++] = 0x01; seg[o++] = 0x00 // 1 entry
  seg[o++] = 0x12; seg[o++] = 0x01 // tag 0x0112
  seg[o++] = 0x03; seg[o++] = 0x00 // type SHORT
  seg[o++] = 0x01; seg[o++] = 0x00; seg[o++] = 0x00; seg[o++] = 0x00 // count 1
  seg[o++] = orientation & 0xff; seg[o++] = (orientation >> 8) & 0xff; seg[o++] = 0x00; seg[o++] = 0x00
  seg[o++] = 0x00; seg[o++] = 0x00; seg[o++] = 0x00; seg[o++] = 0x00 // next IFD: none
  return seg
}

/**
 * Find the end (exclusive) of the JPEG proper, starting at an SOS/EOI marker.
 * Walks entropy-coded data (where 0xFF is followed by 0x00 stuffing or RST
 * markers 0xD0-0xD7) and any interleaved segments (progressive scans, DHT,
 * DNL) until EOI (0xFFD9). Returns input.length if no EOI is found.
 */
function findJpegEnd(b: Uint8Array, sosStart: number): number {
  let pos = sosStart
  while (pos < b.length) {
    // pos is at a marker (0xFF ...). Skip fill bytes.
    let j = pos
    while (j < b.length && b[j] === 0xff) j++
    if (j >= b.length) return b.length
    const m = b[j]
    if (m === 0xd9) return j + 1 // EOI
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xd8) {
      pos = j + 1
      continue
    }
    // Length-bearing segment (SOS, DHT, DNL, ... — be permissive here).
    if (j + 3 > b.length) return b.length
    const len = (b[j + 1] << 8) | b[j + 2]
    pos = j + 1 + len
    if (m === 0xda) {
      // Entropy-coded data follows: scan for a real marker.
      let k = pos
      let found = -1
      while (k + 1 < b.length) {
        if (b[k] !== 0xff) { k++; continue }
        const nb = b[k + 1]
        if (nb === 0x00 || (nb >= 0xd0 && nb <= 0xd7)) { k += 2; continue }
        if (nb === 0xff) { k++; continue }
        found = k
        break
      }
      if (found === -1) return b.length
      pos = found
    }
  }
  return b.length
}

export function stripJpeg(input: Uint8Array, opts: { keepDisplay: boolean }): StripResult {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) {
    throw new Error('Not a JPEG: missing SOI marker')
  }

  const chunks: Uint8Array[] = [input.subarray(0, 2)] // SOI
  const removed = new Set<string>()
  const kept = new Set<string>()
  let orientation = 0
  let exifInsertIndex = -1 // chunk index where the first dropped EXIF APP1 sat

  let i = 2
  while (i < input.length) {
    if (input[i] !== 0xff) throw new Error(`Corrupt JPEG: expected marker at offset ${i}`)
    let j = i
    while (j < input.length && input[j] === 0xff) j++ // skip fill bytes
    if (j >= input.length) throw new Error('Corrupt JPEG: truncated marker')
    const marker = input[j]

    // 0x00 (stuffed-byte artefact) and reserved markers are invalid in the header area.
    if (marker === 0x00 || (marker >= 0x02 && marker <= 0xbf)) {
      throw new Error(`Corrupt JPEG: invalid marker 0x${marker.toString(16)} at offset ${j}`)
    }

    // Standalone markers (no length field)
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xd8) {
      chunks.push(input.subarray(i, j + 1))
      i = j + 1
      continue
    }
    if (marker === 0xd9 || marker === 0xda) { // EOI / SOS — copy through true EOI, drop trailers
      const end = findJpegEnd(input, i)
      chunks.push(input.subarray(i, end))
      if (end < input.length) removed.add('Trailer data')
      i = input.length
      break
    }

    if (j + 3 > input.length) throw new Error('Corrupt JPEG: truncated segment length')
    const len = (input[j + 1] << 8) | input[j + 2]
    if (len < 2 || j + 1 + len > input.length) throw new Error('Corrupt JPEG: bad segment length')
    const segEnd = j + 1 + len
    const payload = j + 3

    // Allowlist policy: APP0 kept only when it is a JFIF header (truncated to
    // its thumbnail-free 16-byte core); APP14 (Adobe) always kept; APP2 kept
    // only for ICC in keepDisplay mode; every other APPn and COM dropped.
    // Non-APP segments (DQT, DHT, SOF, DRI, ...) are structural and always kept.
    let drop = false
    let replacement: Uint8Array | null = null
    if (marker >= 0xe0 && marker <= 0xef) {
      if (marker === 0xe0) {
        if (payloadStartsWith(input, payload, JFIF_ID)) {
          // Keep, but rebuild as the 16-byte core (identifier + version +
          // units + densities + zeroed Xthumbnail/Ythumbnail). JFIF APP0 can
          // carry an uncompressed RGB thumbnail after byte 14 — drop it.
          const core = new Uint8Array(18) // FF E0 + len(2) + 14 payload bytes
          core[0] = 0xff
          core[1] = 0xe0
          core[2] = 0x00
          core[3] = 0x10 // segment length 16
          for (let k = 0; k < 12; k++) core[4 + k] = payload + k < segEnd ? input[payload + k] : 0
          // core[16]/core[17] (Xthumbnail/Ythumbnail) stay 0
          const declaredThumb =
            len >= 16 && (input[payload + 12] !== 0 || input[payload + 13] !== 0)
          if (len > 16 || declaredThumb) removed.add('Thumbnail')
          replacement = core
        } else if (payloadStartsWith(input, payload, JFXX_ID)) {
          drop = true
          removed.add('Thumbnail')
        } else {
          drop = true
          removed.add('APP0 (vendor data)')
        }
      } else if (marker === 0xee) {
        // APP14 (Adobe colour transform) — keep
      } else if (marker === 0xe1 && payloadStartsWithBytes(input, payload, EXIF_HEADER)) {
        drop = true
        removed.add('EXIF')
        const o = readOrientation(input, payload, segEnd)
        if (o) orientation = o
        if (exifInsertIndex === -1) exifInsertIndex = chunks.length
      } else if (
        marker === 0xe1 &&
        (payloadStartsWith(input, payload, XMP_HEADER) || payloadStartsWith(input, payload, XMP_EXT_HEADER))
      ) {
        drop = true
        removed.add('XMP')
      } else if (marker === 0xe2 && payloadStartsWith(input, payload, ICC_HEADER)) {
        if (opts.keepDisplay) kept.add('Colour profile')
        else {
          drop = true
          removed.add('Colour profile')
        }
      } else if (marker === 0xed) {
        drop = true
        removed.add('IPTC')
      } else {
        drop = true
        removed.add(`APP${marker - 0xe0} (vendor data)`)
      }
    } else if (marker === 0xfe) {
      drop = true
      removed.add('Comments')
    }

    if (!drop) chunks.push(replacement ?? input.subarray(i, segEnd))
    i = segEnd
  }

  if (opts.keepDisplay && orientation !== 0 && orientation !== 1) {
    const seg = buildOrientationSegment(orientation)
    // Prefer the original EXIF position; fall back to right after APP0/SOI.
    let at = exifInsertIndex
    if (at === -1) {
      at = 1
      if (chunks.length > 1) {
        const c = chunks[1]
        let f = 0
        while (f < c.length && c[f] === 0xff) f++ // skip fill bytes to the marker byte
        if (f < c.length && c[f] === 0xe0) at = 2
      }
    }
    chunks.splice(at, 0, seg)
    kept.add('Orientation')
  }

  const total = chunks.reduce((n, c) => n + c.length, 0)
  const bytes = new Uint8Array(total)
  let off = 0
  for (const c of chunks) {
    bytes.set(c, off)
    off += c.length
  }
  return { bytes, removed: [...removed], kept: [...kept] }
}
