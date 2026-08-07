/**
 * Theme handling — mirrors the aitutorium.com convention exactly:
 * dark tokens live on `:root` (dark is the default design), light overrides
 * on `:root:not(.dark)`. JS toggles the `dark` class on <html> and persists
 * the choice under localStorage key `theme` ('light' | 'dark').
 */
export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'theme'

/**
 * Canonical pre-paint theme snippet. It must be INLINED in a plain (non-module)
 * `<script>` in each page's `<head>` so the `dark` class is on `<html>` before
 * first paint — module scripts run too late and cause a theme flash. It mirrors
 * `resolveTheme` exactly (stored preference wins, else system preference).
 * tests/theme-preload.test.ts mechanically enforces that every page's inline
 * pre-paint script body equals this constant — edit both together.
 */
export const THEME_PRELOAD_SNIPPET =
  "(function(){try{var t=localStorage.getItem('theme');var dark=t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',dark)}catch(e){}})()"

export function resolveTheme(stored: string | null, systemDark: boolean): Theme {
  if (stored === 'light' || stored === 'dark') return stored
  return systemDark ? 'dark' : 'light'
}

export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark')
}

export function currentTheme(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

export function initTheme(): void {
  let stored: string | null = null
  try {
    stored = localStorage.getItem(STORAGE_KEY)
  } catch {
    /* storage unavailable (private mode etc.) — fall back to system */
  }
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  applyTheme(resolveTheme(stored, systemDark))
}

export function toggleTheme(): Theme {
  const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark'
  applyTheme(next)
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    /* persistence is best-effort */
  }
  return next
}
