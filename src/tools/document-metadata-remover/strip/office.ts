/**
 * Office document metadata: read it, and rewrite the file without it.
 *
 * DOCX, XLSX and PPTX are ZIP archives. The metadata people leak — author,
 * last editor, company, manager, revision count, total editing time — lives in
 * three parts: `docProps/core.xml` (Dublin Core), `docProps/app.xml`
 * (application data) and `docProps/custom.xml` (whatever the organisation
 * added). Removing those parts and their relationship entries produces a
 * document that opens identically with none of it.
 *
 * The content itself is untouched: this re-packs the same entries, so tracked
 * changes, comments and anything a person actually typed survive — see the
 * limits on the page. Those are content, not metadata, and silently deleting
 * them would be a nastier surprise than leaving them.
 */
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'

export type OfficeFormat = 'docx' | 'xlsx' | 'pptx'

/** Parts holding document metadata. Removed wholesale. */
const METADATA_PARTS = ['docProps/core.xml', 'docProps/app.xml', 'docProps/custom.xml']

/** Content types for the parts above, dropped from `[Content_Types].xml`. */
const METADATA_CONTENT_TYPES = [
  'application/vnd.openxmlformats-package.core-properties+xml',
  'application/vnd.openxmlformats-officedocument.extended-properties+xml',
  'application/vnd.openxmlformats-officedocument.custom-properties+xml',
]

const FORMAT_MARKERS: { format: OfficeFormat; part: string }[] = [
  { format: 'docx', part: 'word/document.xml' },
  { format: 'xlsx', part: 'xl/workbook.xml' },
  { format: 'pptx', part: 'ppt/presentation.xml' },
]

export interface MetadataField {
  /** The XML tag it came from, e.g. `dc:creator`. */
  tag: string
  /** Human-readable name, e.g. "Author". */
  label: string
  value: string
}

export interface OfficeInspection {
  format: OfficeFormat
  fields: MetadataField[]
  /** Metadata parts actually present in this file. */
  parts: string[]
}

const FIELD_LABELS: Record<string, string> = {
  'dc:creator': 'Author',
  'cp:lastModifiedBy': 'Last modified by',
  'dc:title': 'Title',
  'dc:subject': 'Subject',
  'dc:description': 'Description',
  'cp:keywords': 'Keywords',
  'cp:category': 'Category',
  'cp:lastPrinted': 'Last printed',
  'dcterms:created': 'Created',
  'dcterms:modified': 'Modified',
  'cp:revision': 'Revision number',
  Company: 'Company',
  Manager: 'Manager',
  Application: 'Created with',
  AppVersion: 'Application version',
  TotalTime: 'Total editing time (minutes)',
  LastAuthor: 'Last author',
  Template: 'Template',
}

/**
 * Detect the format from the archive's own contents, never the filename — the
 * same discipline the image stripper uses with magic bytes.
 */
export function detectOfficeFormat(entries: Record<string, unknown>): OfficeFormat | undefined {
  return FORMAT_MARKERS.find(({ part }) => part in entries)?.format
}

/** Pull the text out of `<tag>text</tag>`, for the tags we know about. */
function readFields(xml: string): MetadataField[] {
  const fields: MetadataField[] = []
  for (const [tag, label] of Object.entries(FIELD_LABELS)) {
    const match = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`).exec(xml)
    const value = match?.[1]?.trim()
    if (value) fields.push({ tag, label, value })
  }
  return fields
}

export function inspectOffice(bytes: Uint8Array): OfficeInspection {
  const entries = unzipSync(bytes)
  const format = detectOfficeFormat(entries)
  if (!format) {
    throw new Error('Not a Word, Excel or PowerPoint file')
  }

  const parts = METADATA_PARTS.filter((part) => part in entries)
  const fields = parts.flatMap((part) => readFields(strFromU8(entries[part])))

  // A field can appear in both core.xml and app.xml (LastAuthor / creator);
  // report each label once, keeping the first value found.
  const seen = new Set<string>()
  const unique = fields.filter((field) => {
    if (seen.has(field.label)) return false
    seen.add(field.label)
    return true
  })

  return { format, fields: unique, parts }
}

export interface StripResult {
  bytes: Uint8Array
  /** Parts removed from the archive. */
  removed: string[]
}

/** Remove `<Override>` entries pointing at parts we deleted. */
function cleanContentTypes(xml: string): string {
  return xml.replace(/<Override[^>]*\/>/g, (element) =>
    METADATA_CONTENT_TYPES.some((type) => element.includes(type)) ? '' : element,
  )
}

/** Remove `<Relationship>` entries pointing at parts we deleted. */
function cleanRelationships(xml: string): string {
  return xml.replace(/<Relationship[^>]*\/>/g, (element) =>
    /docProps\/(core|app|custom)\.xml/.test(element) ? '' : element,
  )
}

export function stripOffice(bytes: Uint8Array): StripResult {
  const entries = unzipSync(bytes)
  if (!detectOfficeFormat(entries)) {
    throw new Error('Not a Word, Excel or PowerPoint file')
  }

  const removed: string[] = []
  const output: Record<string, Uint8Array> = {}

  for (const [name, content] of Object.entries(entries)) {
    if (METADATA_PARTS.includes(name)) {
      removed.push(name)
      continue
    }
    if (name === '[Content_Types].xml') {
      output[name] = strToU8(cleanContentTypes(strFromU8(content)))
      continue
    }
    if (name === '_rels/.rels') {
      output[name] = strToU8(cleanRelationships(strFromU8(content)))
      continue
    }
    output[name] = content
  }

  return { bytes: zipSync(output), removed }
}
