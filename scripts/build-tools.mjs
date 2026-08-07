/**
 * Builds every tool in src/tools/ into its committed tool-N-<name>/ folder as
 * a self-contained page (vite-plugin-singlefile inlines JS and CSS, so
 * double-clicking index.html works with no server and no network).
 *
 * The folder numbers continue the repo's existing scheme (tools 6-9 are
 * hand-written single-file HTML; they are not built by this script).
 */
import { execSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** slug in src/tools/ → committed output folder. Keep in numeric order. */
export const TOOL_FOLDERS = {
  'task-decision': 'tool-7-task-decision',
  'pdf-markdown': 'tool-10-pdf-markdown',
  'markdown-to-linkedin': 'tool-11-markdown-to-linkedin',
  'image-metadata-remover': 'tool-12-image-metadata-remover',
  'document-metadata-remover': 'tool-13-document-metadata-remover',
  'pii-scrubber': 'tool-14-pii-scrubber',
  'text-inspector': 'tool-15-text-inspector',
  'data-classifier': 'tool-16-data-classifier',
  'token-counter': 'tool-17-token-counter',
}

const only = process.argv[2]
const slugs = readdirSync(resolve(root, 'src/tools')).filter(
  (s) => TOOL_FOLDERS[s] && (!only || s === only),
)
if (only && slugs.length === 0) {
  console.error(`unknown tool "${only}" — expected one of: ${Object.keys(TOOL_FOLDERS).join(', ')}`)
  process.exit(1)
}

for (const slug of slugs) {
  console.log(`\n=== ${slug} → ${TOOL_FOLDERS[slug]} ===`)
  execSync('npx vite build', {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, TOOL: slug, OUT_DIR: resolve(root, TOOL_FOLDERS[slug]) },
  })
}
