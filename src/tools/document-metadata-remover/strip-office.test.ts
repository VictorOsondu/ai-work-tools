import { describe, it, expect } from 'vitest'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import {
  inspectOffice,
  stripOffice,
  detectOfficeFormat,
  type OfficeFormat,
} from './strip/office'

const CORE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/">
<dc:title>Q3 board pack</dc:title>
<dc:creator>Sarah Okafor</dc:creator>
<cp:lastModifiedBy>Victor Osondu</cp:lastModifiedBy>
<cp:revision>17</cp:revision>
<dcterms:created>2026-06-01T09:12:00Z</dcterms:created>
</cp:coreProperties>`

const APP = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
<Application>Microsoft Office Word</Application>
<Company>Arnet Digital</Company>
<Manager>A Manager</Manager>
<TotalTime>384</TotalTime>
</Properties>`

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`

const DOCUMENT = '<?xml version="1.0"?><w:document><w:body><w:p>The actual content.</w:p></w:body></w:document>'

const MAIN_PART: Record<OfficeFormat, string> = {
  docx: 'word/document.xml',
  xlsx: 'xl/workbook.xml',
  pptx: 'ppt/presentation.xml',
}

function makeFile(format: OfficeFormat = 'docx', extra: Record<string, string> = {}): Uint8Array {
  const entries: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(CONTENT_TYPES),
    '_rels/.rels': strToU8(RELS),
    'docProps/core.xml': strToU8(CORE),
    'docProps/app.xml': strToU8(APP),
    [MAIN_PART[format]]: strToU8(DOCUMENT),
  }
  for (const [name, content] of Object.entries(extra)) entries[name] = strToU8(content)
  return zipSync(entries)
}

describe('format detection', () => {
  it.each(['docx', 'xlsx', 'pptx'] as const)('detects %s from its main part', (format) => {
    expect(detectOfficeFormat(unzipSync(makeFile(format)))).toBe(format)
  })

  it('rejects a zip that is not an Office document', () => {
    const notOffice = zipSync({ 'hello.txt': strToU8('hi') })
    expect(detectOfficeFormat(unzipSync(notOffice))).toBeUndefined()
    expect(() => inspectOffice(notOffice)).toThrow(/Word, Excel or PowerPoint/)
    expect(() => stripOffice(notOffice)).toThrow(/Word, Excel or PowerPoint/)
  })
})

describe('inspection', () => {
  it('reads the fields people actually leak', () => {
    const { fields } = inspectOffice(makeFile())
    const byLabel = Object.fromEntries(fields.map((f) => [f.label, f.value]))
    expect(byLabel.Author).toBe('Sarah Okafor')
    expect(byLabel['Last modified by']).toBe('Victor Osondu')
    expect(byLabel.Company).toBe('Arnet Digital')
    expect(byLabel.Manager).toBe('A Manager')
    expect(byLabel['Revision number']).toBe('17')
    expect(byLabel['Total editing time (minutes)']).toBe('384')
  })

  it('reports which metadata parts are present', () => {
    expect(inspectOffice(makeFile()).parts).toEqual([
      'docProps/core.xml',
      'docProps/app.xml',
    ])
  })

  it('reports nothing for a file with no metadata parts', () => {
    const bare = zipSync({
      '[Content_Types].xml': strToU8(CONTENT_TYPES),
      'word/document.xml': strToU8(DOCUMENT),
    })
    const { fields, parts } = inspectOffice(bare)
    expect(fields).toEqual([])
    expect(parts).toEqual([])
  })

  it('skips empty values rather than reporting a blank field', () => {
    const withEmpty = makeFile('docx', {
      'docProps/core.xml': CORE.replace('<dc:title>Q3 board pack</dc:title>', '<dc:title></dc:title>'),
    })
    expect(inspectOffice(withEmpty).fields.some((f) => f.label === 'Title')).toBe(false)
  })
})

describe('stripping', () => {
  it('removes the metadata parts', () => {
    const { bytes, removed } = stripOffice(makeFile())
    expect(removed).toEqual(['docProps/core.xml', 'docProps/app.xml'])
    const entries = unzipSync(bytes)
    expect(Object.keys(entries)).not.toContain('docProps/core.xml')
    expect(Object.keys(entries)).not.toContain('docProps/app.xml')
  })

  /** The whole point: the output must inspect clean. */
  it('produces a file with no metadata left to find', () => {
    const { bytes } = stripOffice(makeFile())
    expect(inspectOffice(bytes).fields).toEqual([])
  })

  it('leaves the document content byte-for-byte identical', () => {
    const { bytes } = stripOffice(makeFile())
    expect(strFromU8(unzipSync(bytes)['word/document.xml'])).toBe(DOCUMENT)
  })

  it('keeps every non-metadata part, including media', () => {
    const original = makeFile('docx', { 'word/media/image1.png': 'not really a png' })
    const entries = unzipSync(stripOffice(original).bytes)
    expect(Object.keys(entries).sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'word/document.xml',
      'word/media/image1.png',
    ])
  })

  it('drops the content-type overrides for the parts it removed', () => {
    const types = strFromU8(unzipSync(stripOffice(makeFile()).bytes)['[Content_Types].xml'])
    expect(types).not.toContain('docProps/core.xml')
    expect(types).not.toContain('docProps/app.xml')
    // …and keeps the one for the document itself.
    expect(types).toContain('/word/document.xml')
  })

  it('drops the relationships pointing at the parts it removed', () => {
    const rels = strFromU8(unzipSync(stripOffice(makeFile()).bytes)['_rels/.rels'])
    expect(rels).not.toContain('docProps/core.xml')
    expect(rels).not.toContain('docProps/app.xml')
    expect(rels).toContain('word/document.xml')
  })

  it('is idempotent — stripping a clean file changes nothing', () => {
    const once = stripOffice(makeFile()).bytes
    const twice = stripOffice(once)
    expect(twice.removed).toEqual([])
    expect(inspectOffice(twice.bytes).fields).toEqual([])
  })

  it('handles a file that has custom properties too', () => {
    const withCustom = makeFile('docx', {
      'docProps/custom.xml': '<Properties><property name="ClientRef"><vt:lpwstr>ACME-2026</vt:lpwstr></property></Properties>',
    })
    const { removed, bytes } = stripOffice(withCustom)
    expect(removed).toContain('docProps/custom.xml')
    expect(Object.keys(unzipSync(bytes))).not.toContain('docProps/custom.xml')
  })
})
