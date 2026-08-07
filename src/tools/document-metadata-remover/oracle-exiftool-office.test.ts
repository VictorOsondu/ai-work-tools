/**
 * exiftool oracle for Office documents.
 *
 * Same discipline as the image oracle: the cleaned file is judged by an
 * independent reader, not by our own. Checking our stripper with our own
 * inspector would only prove the two agree with each other.
 *
 * Integration test — skipped when exiftool is not installed.
 */
import { describe, it, expect, afterAll } from 'vitest'
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { stripOffice } from './strip/office'

const hasExiftool = (() => {
  try {
    execFileSync('exiftool', ['-ver'])
    return true
  } catch {
    return false
  }
})()

const tmp = mkdtempSync(path.join(os.tmpdir(), 'office-oracle-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

const CORE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"><dc:title>Q3 board pack</dc:title><dc:creator>Sarah Okafor</dc:creator><cp:lastModifiedBy>Victor Osondu</cp:lastModifiedBy><cp:revision>17</cp:revision></cp:coreProperties>`

const APP = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office Word</Application><Company>Arnet Digital</Company><Manager>A Manager</Manager><TotalTime>384</TotalTime></Properties>`

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`

const DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>The actual content.</w:t></w:r></w:p></w:body></w:document>`

/** The values that must not survive, whatever key exiftool files them under. */
const LEAKS = [
  'Sarah Okafor',
  'Victor Osondu',
  'Arnet Digital',
  'A Manager',
  'Q3 board pack',
  'Microsoft Office Word',
]

function sampleDocx(): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8(CONTENT_TYPES),
    '_rels/.rels': strToU8(RELS),
    'docProps/core.xml': strToU8(CORE),
    'docProps/app.xml': strToU8(APP),
    'word/document.xml': strToU8(DOCUMENT),
  })
}

function exiftoolJson(file: string): Record<string, unknown> {
  const json = execFileSync('exiftool', ['-j', '-a', '-G', '-ee', file], { encoding: 'utf8' })
  const parsed = JSON.parse(json) as Record<string, unknown>[]
  expect(parsed).toHaveLength(1)
  return parsed[0]
}

describe.skipIf(!hasExiftool)('exiftool oracle — Office documents', () => {
  it('sees the metadata before stripping (the oracle works)', () => {
    const file = path.join(tmp, 'before.docx')
    writeFileSync(file, sampleDocx())
    const reported = JSON.stringify(exiftoolJson(file))
    for (const leak of LEAKS) expect(reported, leak).toContain(leak)
  })

  it('sees none of it afterwards', () => {
    const file = path.join(tmp, 'after.docx')
    writeFileSync(file, stripOffice(sampleDocx()).bytes)
    const reported = JSON.stringify(exiftoolJson(file))
    for (const leak of LEAKS) expect(reported, leak).not.toContain(leak)
  })

  it('still reads it as a Word document afterwards', () => {
    const file = path.join(tmp, 'valid.docx')
    writeFileSync(file, stripOffice(sampleDocx()).bytes)
    const reported = exiftoolJson(file)
    expect(String(reported['File:FileType'] ?? reported.FileType)).toMatch(/DOCX|ZIP/i)
  })
})
