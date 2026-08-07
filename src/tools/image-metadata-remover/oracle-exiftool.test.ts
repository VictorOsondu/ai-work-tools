// exiftool oracle: the reference metadata reader must see NOTHING we claim
// to remove. Integration test — skipped when exiftool is not installed.
//
// For each fixture × keepDisplay mode we strip, write to a temp dir, then run
//   exiftool -j -a -G -ee -n <file>
// (-a duplicates, -G group prefixes, -ee embedded/trailer extraction, -n raw
// values) and classify every reported key as allowed-structural or a leak.

import { describe, it, expect, afterAll } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { stripJpeg } from './strip/jpeg'
import { stripPng } from './strip/png'
import { stripWebp } from './strip/webp'

const hasExiftool = (() => {
  try {
    execFileSync('exiftool', ['-ver']) // probe the binary itself, not `which`
    return true
  } catch {
    return false
  }
})()

type ExiftoolEntry = Record<string, unknown>

function exiftoolRead(file: string): ExiftoolEntry {
  const json = execFileSync('exiftool', ['-j', '-a', '-G', '-ee', '-n', file], {
    encoding: 'utf8',
  })
  const parsed = JSON.parse(json) as ExiftoolEntry[]
  expect(parsed).toHaveLength(1)
  return parsed[0]
}

// Group prefixes that must be absent entirely (family-0 groups from -G).
const BANNED_GROUPS = ['EXIF', 'XMP', 'IPTC', 'Photoshop', 'GPS', 'MakerNotes', 'QuickTime']

// Fragments that must not appear in any surviving key or stringified value.
const BANNED_FRAGMENTS = [
  'GPS',
  'Creator',
  'Artist',
  'Make',
  'Model',
  'DateTimeOriginal',
  'Comment',
  'secret note',
  'TestCam',
  'T1000',
]

// Structural PNG tag names (IHDR/palette/colour-rendering/animation data).
const PNG_STRUCTURAL = new Set([
  'ImageWidth',
  'ImageHeight',
  'BitDepth',
  'ColorType',
  'Compression',
  'Filter',
  'Interlace',
  'Palette',
  'Transparency',
  'TransparentColor',
  'Gamma',
  'WhitePointX',
  'WhitePointY',
  'RedX',
  'RedY',
  'GreenX',
  'GreenY',
  'BlueX',
  'BlueY',
  'SRGBRendering',
  'SignificantBits',
  'BackgroundColor',
  'PixelsPerUnitX',
  'PixelsPerUnitY',
  'PixelUnits',
  'PaletteHistogram',
  'SuggestedPalette',
  'AnimationFrames',
  'AnimationPlays',
])

// JFIF APP0 core tags — anything else in the JFIF group (ThumbnailImage,
// ThumbnailWidth/Height from JFXX or an inline RGB thumbnail) is a leak.
const JFIF_STRUCTURAL = new Set(['JFIFVersion', 'ResolutionUnit', 'XResolution', 'YResolution'])

// Structural Composite tags derived from image geometry only.
const COMPOSITE_STRUCTURAL = new Set(['ImageSize', 'Megapixels', 'ImageWidth', 'ImageHeight'])

interface ClassifyOpts {
  keepDisplay: boolean
  format: 'jpeg' | 'png' | 'webp'
}

/** Return a list of human-readable leak descriptions (empty = clean). */
function classifyLeaks(entry: ExiftoolEntry, opts: ClassifyOpts): string[] {
  const leaks: string[] = []
  for (const [key, value] of Object.entries(entry)) {
    if (key === 'SourceFile') continue
    const colon = key.indexOf(':')
    const group = colon === -1 ? '' : key.slice(0, colon)
    const name = colon === -1 ? key : key.slice(colon + 1)

    // 1) Banned groups (XMP covers subgroups like XMP-dc via family-0 -G).
    const banned = BANNED_GROUPS.find((g) => group === g || group.startsWith(`${g}-`))
    if (banned) {
      const orientationOk =
        key === 'EXIF:Orientation' && opts.keepDisplay && opts.format === 'jpeg'
      if (!orientationOk) {
        leaks.push(`${key} = ${JSON.stringify(value)} (banned group ${banned})`)
        continue
      }
    }

    // 2) Group allowlist — anything not explicitly allowed is a leak.
    let groupAllowed = false
    switch (group) {
      case 'ExifTool': // version noise
      case 'File': // filesystem + basic format facts
      case 'RIFF': // WebP container structure
      case 'Adobe': // APP14 structural colour-transform hint, kept by stripper design
        groupAllowed = true
        break
      case 'JFIF':
        groupAllowed = JFIF_STRUCTURAL.has(name)
        if (!groupAllowed)
          leaks.push(`${key} = ${JSON.stringify(value)} (non-structural JFIF tag)`)
        break
      case 'PNG':
        groupAllowed = PNG_STRUCTURAL.has(name)
        if (!groupAllowed) leaks.push(`${key} = ${JSON.stringify(value)} (non-structural PNG tag)`)
        break
      case 'Composite':
        groupAllowed = COMPOSITE_STRUCTURAL.has(name)
        if (!groupAllowed)
          leaks.push(`${key} = ${JSON.stringify(value)} (non-structural Composite tag)`)
        break
      case 'ICC_Profile':
      case 'ICC-header': // exiftool splits ICC into header/profile subgroups
      case 'ICC-view':
      case 'ICC-meas':
        groupAllowed = opts.keepDisplay
        if (!groupAllowed)
          leaks.push(`${key} = ${JSON.stringify(value)} (ICC profile without keepDisplay)`)
        break
      case 'EXIF':
        groupAllowed = true // only reachable for the allowed Orientation exception
        break
      default:
        leaks.push(`${key} = ${JSON.stringify(value)} (unexpected group "${group}")`)
        break
    }
    if (!groupAllowed) continue

    // 3) Fragment scan over surviving keys and stringified values.
    // ICC groups: exempt the KEY NAME from fragment matching — standard ICC
    // tag names like ProfileCreator/DeviceModel would false-positive on
    // "Creator"/"Model" even for a clean profile. Values are still scanned.
    const haystack = group.startsWith('ICC')
      ? JSON.stringify(value)
      : `${key} ${JSON.stringify(value)}`
    for (const frag of BANNED_FRAGMENTS) {
      if (haystack.includes(frag)) {
        leaks.push(`${key} = ${JSON.stringify(value)} (contains banned fragment "${frag}")`)
      }
    }
  }
  return leaks
}

interface Case {
  format: 'jpeg' | 'png' | 'webp'
  fixture: string
  ext: string
  strip: (input: Uint8Array, opts: { keepDisplay: boolean }) => { bytes: Uint8Array }
  /** Fragments the positive control must find in the ORIGINAL fixture's leaks. */
  expectedLeakFragments: string[]
}

const CASES: Case[] = [
  {
    format: 'jpeg',
    fixture: 'src/fixtures/gps.jpg',
    ext: '.jpg',
    strip: stripJpeg,
    expectedLeakFragments: ['TestCam', 'GPS', 'Artist', 'T1000', 'DateTimeOriginal'],
  },
  {
    format: 'png',
    fixture: 'src/fixtures/meta.png',
    ext: '.png',
    strip: stripPng,
    expectedLeakFragments: ['TestCam', 'Creator', 'secret note'],
  },
  {
    format: 'webp',
    fixture: 'src/fixtures/meta.webp',
    ext: '.webp',
    strip: stripWebp,
    expectedLeakFragments: ['TestCam', 'Creator'],
  },
]

describe.skipIf(!hasExiftool)('exiftool oracle', () => {
  // Output filenames deliberately avoid banned fragments (no "gps" etc.)
  // because File:FileName participates in the fragment scan.
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'oracle-'))

  afterAll(() => {
    rmSync(tmpDir, { recursive: true, force: true })
  })

  for (const c of CASES) {
    for (const keepDisplay of [true, false]) {
      const label = `${c.format} keepDisplay=${keepDisplay}`

      it(`${label}: no privacy metadata survives`, () => {
        const input = new Uint8Array(readFileSync(c.fixture))
        const out = path.join(tmpDir, `${c.format}-${keepDisplay ? 'keep' : 'strict'}${c.ext}`)
        writeFileSync(out, c.strip(input, { keepDisplay }).bytes)

        const entry = exiftoolRead(out)
        const leaks = classifyLeaks(entry, { keepDisplay, format: c.format })
        expect(leaks, `exiftool still sees metadata in ${label}:\n  ${leaks.join('\n  ')}`).toEqual(
          [],
        )

        // Still a valid 8x8 image.
        expect(entry['Composite:ImageSize'], `${label}: ImageSize`).toBe('8 8')
      })
    }
  }

  // Positive control: the oracle DOES catch the original fixtures' metadata,
  // proving the assertions above would fail on a leak.
  for (const c of CASES) {
    it(`positive control: original ${c.format} fixture is flagged`, () => {
      const entry = exiftoolRead(path.resolve(c.fixture))
      const leaks = classifyLeaks(entry, { keepDisplay: false, format: c.format })
      expect(leaks.length).toBeGreaterThan(0)
      const blob = leaks.join('\n')
      for (const frag of c.expectedLeakFragments) {
        expect(blob, `positive control missing "${frag}" for ${c.format}`).toContain(frag)
      }
    })
  }
})
