// Vérifie la longueur des textes de FICHE-APP-STORE.md (limites d'Apple ; mots-clés et notes comptés en octets).
import { readFileSync } from 'node:fs'

const text = readFileSync(new URL('FICHE-APP-STORE.md', import.meta.url), 'utf8')
let bad = 0
for (const [, name, max, body] of text.matchAll(/<!-- (\S+):(\d+) -->\n+```\n([\s\S]*?)\n```/g)) {
  const n = /motscles|notes/.test(name) ? Buffer.byteLength(body) : [...body].length
  const forbidden = /android|google (play|drive)|gratuit|\bfree\b/i.exec(name.includes('notes') ? '' : body)
  if (n > +max || forbidden) bad++
  console.log(`${n > +max ? 'TROP LONG' : 'ok'} ${name} ${n}/${max}${forbidden ? ` MOT À ÉVITER : ${forbidden[0]}` : ''}`)
}
process.exitCode = bad ? 1 : 0
