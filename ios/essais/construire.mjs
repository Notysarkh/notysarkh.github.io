// Fabrique sonde.js, captures.js et pliant.js (dans ios/essais/sortie), à partir du vrai code de l'appli (src/).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'

const root = resolve(import.meta.dirname, '../..')
const out = resolve(import.meta.dirname, 'sortie')
mkdirSync(out, { recursive: true })

// La collection fictive de la fiche Google Play, telle quelle : une seule source pour les deux magasins.
const seed = /<script type="module">([\s\S]*?)<\/script>/.exec(
  readFileSync(resolve(root, 'docs/contexte/outils/seed-play.html'), 'utf8'),
)[1]
writeFileSync(
  resolve(out, 'collection-fictive.ts'),
  `// @ts-nocheck\n${seed
    .replaceAll("'/src/", `'${root}/src/`)
    .replace('new URLSearchParams(location.search)', 'new URLSearchParams(window.__fictive)')
    .replace(/document\.getElementById\('s'\)[^\n]*/, '')}\nexport {}\n`,
)

for (const name of ['sonde', 'captures', 'pliant']) {
  await build({
    configFile: false,
    root,
    logLevel: 'warn',
    publicDir: false,
    define: { __APP_VERSION__: '"essai"' },
    build: {
      outDir: resolve(out, name),
      emptyOutDir: true,
      minify: false,
      assetsInlineLimit: 0,
      rollupOptions: {
        input: resolve(import.meta.dirname, `${name}.ts`),
        output: { entryFileNames: `${name}.js`, assetFileNames: 'essais/[name][extname]', chunkFileNames: 'essais/[name]-[hash].js' },
      },
    },
  })
}
