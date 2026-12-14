// Construit public/data/sony-serials.json : code produit Sony (SLES-02688…) → [titre, console].
// Source : libretro-database (fichiers Redump), licence CC BY-SA 4.0 — voir public/data/sony-serials.NOTICE.txt.
// Usage : node scripts/build-sony-serials.mjs
import { writeFileSync } from 'node:fs'

const BASE = 'https://raw.githubusercontent.com/libretro/libretro-database/master/metadat/redump/'
const FILES = {
  ps1: 'Sony - PlayStation.dat',
  ps2: 'Sony - PlayStation 2.dat',
  ps3: 'Sony - PlayStation 3.dat',
  psp: 'Sony - PlayStation Portable.dat',
}

/** « Sims 3, The (Europe) (En,Fr) (Disc 1) » → « The Sims 3 ». */
function cleanName(name) {
  let t = name.replace(/\s*\([^)]*\)/g, '').trim()
  const m = /^(.*), (The|A|An|Les|Le|La|L')(\b.*)?$/.exec(t)
  if (m) t = `${m[2]} ${m[1]}${m[3] ?? ''}`
  return t.replace(/ - /g, ': ')
}

const out = {}
for (const [platform, file] of Object.entries(FILES)) {
  const res = await fetch(BASE + encodeURIComponent(file))
  if (!res.ok) throw new Error(`${file} : ${res.status}`)
  const text = await res.text()
  for (const m of text.matchAll(/game \(\s*name "([^"]+)"([\s\S]*?)\n\)/g)) {
    const serial = /^\s*serial "([^"]+)"/m.exec(m[2])
    if (!serial) continue
    for (const s of serial[1].split(/[,\s]+/)) {
      const code = /^([A-Z]{4})-?(\d{5})/.exec(s)
      const key = code && code[1] + code[2]
      if (key && !out[key]) out[key] = [cleanName(m[1]), platform]
    }
  }
}
writeFileSync('public/data/sony-serials.json', JSON.stringify(out))
console.log(Object.keys(out).length, 'codes')
