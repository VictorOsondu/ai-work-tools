/**
 * PDF ↔ Markdown page — two tabs, both fully client-side.
 *
 * Tab 1 (PDF → Markdown): pick/drop one file → validate by MAGIC BYTES
 * (`%PDF`, never extension or MIME) → pdf.js extracts the text layer page by
 * page (worker bundled locally — no CDN) → positioned runs are adapted into
 * pdf-to-md's TextItem shape → heuristic Markdown lands in an editable
 * textarea with Copy and Download.
 *
 * Tab 2 (Markdown → PDF): textarea → renderPrintHtml() → new same-origin
 * window → the browser's own print dialogue ("Save as PDF"). No data leaves
 * the browser in either direction.
 */
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerCode from 'pdfjs-dist/build/pdf.worker.min.mjs?raw'
import { initPage } from '../../shared/page'
import { wireCopyButton, wireFileDrop } from '../../shared/dom'
import { itemsToMarkdown, type TextItem } from './pdf-to-md'
import { renderPrintHtml } from './md-print'
import '../../shared/tokens.css'
import '../../shared/base.css'
import './style.css'

// The whole page is a single inlined file, so the worker ships as source
// text and boots from a blob: URL — this keeps PDF parsing off the main
// thread even when the page is opened straight from disk (file://).
pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(
  new Blob([workerCode], { type: 'text/javascript' }),
)

initPage({ live: 'https://tools.aitutorium.com/pdf-markdown/' })

/* ---- Tabs (ARIA tablist with roving tabindex + arrow keys) ----------------- */

const tabs = [...document.querySelectorAll<HTMLButtonElement>('.pm-tab')]
const panels = tabs.map(
  (tab) => document.getElementById(tab.getAttribute('aria-controls')!)!,
)

function selectTab(index: number, focus = false): void {
  tabs.forEach((tab, i) => {
    const selected = i === index
    tab.setAttribute('aria-selected', String(selected))
    tab.tabIndex = selected ? 0 : -1
    panels[i].hidden = !selected
  })
  if (focus) tabs[index].focus()
}

tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => selectTab(i))
  tab.addEventListener('keydown', (e) => {
    const last = tabs.length - 1
    let next: number | null = null
    if (e.key === 'ArrowRight') next = i === last ? 0 : i + 1
    else if (e.key === 'ArrowLeft') next = i === 0 ? last : i - 1
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = last
    if (next !== null) {
      e.preventDefault()
      selectTab(next, true)
    }
  })
})

/* ---- Tab 1: PDF → Markdown ------------------------------------------------- */

const dropZone = document.querySelector<HTMLElement>('#pm-drop')!
const pickBtn = document.querySelector<HTMLButtonElement>('#pm-pick')!
const fileInput = document.querySelector<HTMLInputElement>('#pm-file')!
const errorLine = document.querySelector<HTMLElement>('#pm-error')!
const progress = document.querySelector<HTMLElement>('#pm-progress')!
const outputSection = document.querySelector<HTMLElement>('#pm-output-section')!
const output = document.querySelector<HTMLTextAreaElement>('#pm-md-output')!
const copyBtn = document.querySelector<HTMLButtonElement>('#pm-copy')!
const copyStatus = document.querySelector<HTMLElement>('#pm-copy-status')!
const downloadLink = document.querySelector<HTMLAnchorElement>('#pm-download')!
const sparseNote = document.querySelector<HTMLElement>('#pm-sparse')!

const MAX_PAGES = 200
const SPARSE_CHARS_PER_PAGE = 20

let loadSeq = 0 // guards against a slow conversion finishing after a newer one
let objectUrl: string | null = null

function resetOutput(): void {
  errorLine.hidden = true
  errorLine.textContent = ''
  progress.textContent = ''
  outputSection.hidden = true
  output.value = ''
  sparseNote.hidden = true
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl)
    objectUrl = null
  }
  downloadLink.removeAttribute('href')
  downloadLink.removeAttribute('download')
}

function showError(message: string): void {
  progress.textContent = ''
  // Unhide BEFORE setting the text: content written into a hidden
  // role="alert" region is not reliably announced by screen readers.
  errorLine.hidden = false
  errorLine.textContent = message
}

async function handleFile(file: File): Promise<void> {
  const seq = ++loadSeq
  resetOutput()
  let task: ReturnType<typeof pdfjs.getDocument> | null = null
  try {
    progress.textContent = 'Reading file…'
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (seq !== loadSeq) return

    // Magic-byte check: the PDF spec allows the "%PDF" marker anywhere in
    // the first 1024 bytes (pdf.js tolerates the same), not only at offset 0.
    let isPdf = false
    const scanEnd = Math.min(bytes.length, 1024) - 3
    for (let i = 0; i < scanEnd; i++) {
      // % P D F
      if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46) {
        isPdf = true
        break
      }
    }
    if (!isPdf) {
      showError(
        "This doesn't look like a PDF — the file doesn't start with the %PDF marker. Nothing was uploaded — the check happened on your device.",
      )
      return
    }

    task = pdfjs.getDocument({ data: bytes })
    const doc: PDFDocumentProxy = await task.promise
    if (seq !== loadSeq) return

    if (doc.numPages > MAX_PAGES) {
      showError(
        `This PDF has ${doc.numPages} pages — more than the ${MAX_PAGES} this tool can comfortably handle in browser memory. Split it into smaller parts and convert those instead.`,
      )
      return
    }

    const pages: TextItem[][] = []
    let totalChars = 0
    for (let n = 1; n <= doc.numPages; n++) {
      if (seq !== loadSeq) return // superseded — stop before touching the DOM
      progress.textContent = `Converting page ${n} of ${doc.numPages}…`
      const page = await doc.getPage(n)
      const content = await page.getTextContent()
      if (seq !== loadSeq) return
      const items: TextItem[] = []
      for (const item of content.items) {
        if (!('str' in item) || item.str.trim().length === 0) continue
        items.push({
          str: item.str,
          x: item.transform[4],
          y: item.transform[5],
          size: Math.abs(item.transform[3]), // abs: rotated/flipped runs have negative scale
        })
        totalChars += item.str.length
      }
      pages.push(items)
      page.cleanup()
    }

    if (totalChars === 0) {
      showError(
        "This PDF has no text layer, so it's probably scanned. This tool doesn't do OCR — a heavyweight offline converter such as marker can handle scans.",
      )
      return
    }

    output.value = itemsToMarkdown(pages)
    sparseNote.hidden = totalChars / doc.numPages >= SPARSE_CHARS_PER_PAGE

    const blob = new Blob([output.value], { type: 'text/markdown' })
    objectUrl = URL.createObjectURL(blob)
    const basename = file.name.replace(/\.pdf$/i, '').trim() || 'document'
    downloadLink.href = objectUrl
    downloadLink.download = `${basename}.md`

    outputSection.hidden = false
    progress.textContent =
      doc.numPages === 1 ? 'Converted 1 page.' : `Converted ${doc.numPages} pages.`
  } catch {
    if (seq !== loadSeq) return
    showError(
      "This PDF couldn't be read — it may be corrupt or password-protected. Nothing was uploaded — everything happened on your device.",
    )
  } finally {
    // Frees the worker's copy of the document; destroy() of an already-failed
    // task can itself reject — swallow that, there is nothing left to free.
    if (task) task.destroy().catch(() => {})
  }
}

pickBtn.addEventListener('click', () => fileInput.click())

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  if (file) void handleFile(file)
  fileInput.value = '' // re-selecting the same file must fire change again
})

// Drops anywhere on the page are accepted; if the Markdown → PDF tab is
// showing, switch back to the PDF tab so the result is visible.
wireFileDrop(dropZone, (file) => {
  selectTab(0)
  void handleFile(file)
})

wireCopyButton(copyBtn, copyStatus, () => output.value)

/* ---- Tab 2: Markdown → PDF ------------------------------------------------- */

const mdInput = document.querySelector<HTMLTextAreaElement>('#pm-md-input')!
const printBtn = document.querySelector<HTMLButtonElement>('#pm-print')!
const printStatus = document.querySelector<HTMLElement>('#pm-print-status')!

printBtn.addEventListener('click', () => {
  const md = mdInput.value
  if (!md.trim()) {
    printStatus.textContent = 'Nothing to convert — write some Markdown first.'
    return
  }
  // renderPrintHtml returns a script-free document; the auto-print trigger is
  // appended here so the pure function stays a pure value. Guard the anchor:
  // a silent no-op replace would ship a print view that never prints.
  const html = renderPrintHtml(md)
  const withPrint = html.replace(
    '</body></html>',
    '<script>addEventListener("load",function(){setTimeout(function(){window.print()},200)})<\/script></body></html>',
  )
  if (withPrint === html) {
    throw new Error('renderPrintHtml output lost its </body></html> anchor — auto-print not injected')
  }
  const printWindow = window.open('', '_blank')
  if (!printWindow) {
    printStatus.textContent =
      'Your browser blocked the new tab — allow pop-ups for this page and try again.'
    return
  }
  printWindow.opener = null // the print window must not hold a handle on us
  printStatus.textContent = ''
  printWindow.document.open()
  printWindow.document.write(withPrint)
  printWindow.document.close()
})

/*
 * The explanatory copy, the collapsibles and the FAQ live in
 * pdf-markdown/index.html as static HTML — not injected here — so crawlers that
 * never run this module can still read them.
 */
