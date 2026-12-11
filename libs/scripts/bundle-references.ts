import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

await build({
  entryPoints: [fileURLToPath(new URL('../source/references/index.ts', import.meta.url))],
  outfile: fileURLToPath(new URL('../dist/references/index.js', import.meta.url)),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  sourcemap: true,
  packages: 'bundle'
})
