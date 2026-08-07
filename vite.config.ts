/**
 * One tool per build: scripts/build-tools.mjs sets TOOL (slug in src/tools/)
 * and OUT_DIR (the committed tool-N-<name>/ folder). `npm run dev` serves the
 * whole src/tools/ tree for local development.
 */
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { resolve } from 'node:path'

const tool = process.env.TOOL
const outDir = process.env.OUT_DIR

export default defineConfig(({ command }) => {
  if (command === 'build') {
    if (!tool || !outDir) throw new Error('TOOL and OUT_DIR must be set — run via npm run build')
    return {
      root: resolve(__dirname, 'src/tools', tool),
      base: './',
      plugins: [viteSingleFile()],
      build: {
        outDir,
        emptyOutDir: true,
        chunkSizeWarningLimit: 6000,
      },
    }
  }
  return { root: resolve(__dirname, 'src') }
})
