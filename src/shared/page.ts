/**
 * Standalone page chrome for the built tool folders — a slim header with the
 * repo link, an optional link to the hosted version, and a theme toggle.
 * (The versions on tools.aitutorium.com carry the full site chrome instead.)
 */
import { initTheme, toggleTheme, currentTheme } from './theme'
import { icon } from './icons'
import { el, hydrateIcons } from './dom'

const REPO_URL = 'https://github.com/VictorOsondu/ai-work-tools'

export interface PageOptions {
  /** URL of the hosted version of this tool, if one exists. */
  live?: string
}

function themeButton(): HTMLButtonElement {
  const btn = el('button', 'theme-toggle')
  btn.type = 'button'
  const paint = () => {
    const dark = currentTheme() === 'dark'
    btn.innerHTML = icon(dark ? 'sun' : 'moon', { size: 18 })
    btn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme')
  }
  btn.addEventListener('click', () => {
    toggleTheme()
    paint()
  })
  paint()
  return btn
}

export function initPage(opts: PageOptions = {}): void {
  initTheme()

  const header = el('header', 'tool-chrome')
  const left = el('div', 'tool-chrome-left')
  const repo = el('a', 'tool-chrome-brand', 'AI Work Tools')
  repo.href = REPO_URL
  repo.rel = 'noopener noreferrer'
  left.append(repo)

  const right = el('div', 'tool-chrome-right')
  if (opts.live) {
    const live = el('a', 'tool-chrome-live', 'Hosted version')
    live.href = opts.live
    live.rel = 'noopener noreferrer'
    right.append(live)
  }
  right.append(themeButton())
  header.append(left, right)
  document.body.prepend(header)

  const footer = el('footer', 'tool-chrome-footer')
  const p = el('p')
  p.append(
    'Runs entirely in your browser — nothing you put in leaves your device. ',
    'Open the network tab, or switch off Wi-Fi and keep using it. ',
  )
  const src = el('a', undefined, 'Source on GitHub')
  src.href = REPO_URL
  src.rel = 'noopener noreferrer'
  p.append(src, '.')
  footer.append(p)
  document.body.append(footer)

  hydrateIcons(document)
}
