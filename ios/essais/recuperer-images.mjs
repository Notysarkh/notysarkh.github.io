// Sort d'un journal de GitHub les images que simulateur.sh y a écrites. Usage : node recuperer-images.mjs <journal.txt> <dossier>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [log, out] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
let name = ''
let data = ''
for (const line of readFileSync(log, 'utf8').split(/\r?\n/)) {
  const [, kind, rest] = /^\uFEFF?\S+ (IMAGE DEBUT|IMAGE FIN|IMG64) (\S+)/.exec(line) ?? []
  if (kind === 'IMAGE DEBUT') [name, data] = [rest, '']
  else if (kind === 'IMG64') data += rest
  else if (kind === 'IMAGE FIN') {
    writeFileSync(join(out, `${name.replace(/[^\w-]/g, '_')}.jpg`), Buffer.from(data, 'base64'))
    console.log(name)
  }
}
