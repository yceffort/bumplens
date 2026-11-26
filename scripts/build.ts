import {build} from 'esbuild'

// CommonJS dependencies (typescript) expect require, __filename and __dirname, which ESM lacks.
const banner = [
  "import {createRequire as __bumplensCreateRequire} from 'node:module'",
  "import {fileURLToPath as __bumplensFileURLToPath} from 'node:url'",
  "import {dirname as __bumplensDirname} from 'node:path'",
  'const require = __bumplensCreateRequire(import.meta.url)',
  'const __filename = __bumplensFileURLToPath(import.meta.url)',
  'const __dirname = __bumplensDirname(__filename)',
].join('\n')

await build({
  entryPoints: {cli: 'src/bin.ts', action: 'src/action-entry.ts'},
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  banner: {js: banner},
  minify: true,
  keepNames: true,
  legalComments: 'eof',
  logLevel: 'info',
})
