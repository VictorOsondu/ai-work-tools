/**
 * Shared DOM helpers for the tool pages — one canonical `el` and one
 * canonical copy-button wiring instead of per-page copies.
 */

import { ICONS, icon, type IconName } from './icons'

/** Canonical host for verdict-card attribution URLs. */
export const SITE_HOST = 'tools.aitutorium.com'

/** Create an element with an optional class and optional text content. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/**
 * Wire a copy-to-clipboard button with the shared behaviour: on success the
 * button label flips to "Copied" and the status element announces it; on
 * failure the status gets `.is-error` plus a page-specific hint; both reset
 * after 2 s (timer cleared first so rapid clicks don't race the reset).
 *
 * The idle button label is captured at wire time, so wire AFTER setting the
 * button's text.
 */
export function wireCopyButton(
  btn: HTMLButtonElement,
  status: HTMLElement,
  getText: () => string,
  failMessage = 'Copy failed — select the text and copy it manually',
): void {
  const idleLabel = btn.textContent
  let resetTimer: ReturnType<typeof setTimeout> | undefined
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(getText())
      btn.textContent = 'Copied'
      status.classList.remove('is-error')
      status.textContent = 'Copied to clipboard'
    } catch {
      status.classList.add('is-error')
      status.textContent = failMessage
    }
    clearTimeout(resetTimer)
    resetTimer = setTimeout(() => {
      btn.textContent = idleLabel
      status.classList.remove('is-error')
      status.textContent = ''
    }, 2000)
  })
}

/**
 * Wire single-file drag-and-drop for a page with one drop zone.
 *
 * - `zone` gets `.is-dragover` while a drag hovers it; the class clears only
 *   when the drag actually leaves (moving over a CHILD fires dragleave too,
 *   so `relatedTarget` is checked to avoid highlight flicker).
 * - Window-level guards stop a drop that misses the zone from navigating the
 *   page away to the file; drops anywhere on the page are accepted (events
 *   bubble to window, which also covers drops ON the zone).
 *
 * Call once per page. `onFile` receives the first dropped file.
 */
export function wireFileDrop(zone: HTMLElement, onFile: (file: File) => void): void {
  zone.addEventListener('dragover', (e) => {
    e.preventDefault()
    zone.classList.add('is-dragover')
  })
  zone.addEventListener('dragleave', (e) => {
    if (!zone.contains(e.relatedTarget as Node | null)) {
      zone.classList.remove('is-dragover')
    }
  })
  window.addEventListener('dragover', (e) => e.preventDefault())
  window.addEventListener('drop', (e) => {
    e.preventDefault()
    zone.classList.remove('is-dragover')
    const file = e.dataTransfer?.files?.[0]
    if (file) onFile(file)
  })
}

/**
 * Replaces every `[data-icon="name"]` placeholder in `scope` with the vendored
 * Lucide glyph of that name.
 *
 * Static HTML keeps the structure and the copy; icons are injected here so the
 * SVG path data has exactly one home (src/shared/icons.ts). Unknown names are
 * skipped rather than throwing — a typo costs an icon, not the page. `size`
 * comes from the CSS box, so the glyph scales with its container.
 */
export function hydrateIcons(scope: ParentNode): void {
  for (const el of scope.querySelectorAll<HTMLElement>('[data-icon]')) {
    const name = el.dataset.icon
    if (name && name in ICONS) el.innerHTML = icon(name as IconName, { size: 24 })
  }
}
