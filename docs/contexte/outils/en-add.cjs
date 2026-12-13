// Ajoute à src/i18n/en.ts les traductions manquantes (fichier JSON en argument), sans doublons.
const fs = require('fs')
const add = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const f = 'src/i18n/en.ts'
let s = fs.readFileSync(f, 'utf8')
const norm = (k) => k.replace(/\s+/g, ' ').trim().replace(/[’‘]/g, "'")
const existing = new Set()
const re = /^\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|([A-Za-zÀ-ÿ_$][\wÀ-ÿ$]*))\s*:/gm
let m
while ((m = re.exec(s))) existing.add(norm((m[1] ?? m[2] ?? m[3]).replace(/\\'/g, "'").replace(/\\"/g, '"')))
const lines = []
const skipped = []
for (const [k, v] of Object.entries(add)) {
  if (existing.has(norm(k))) {
    skipped.push(k)
    continue
  }
  lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)},`)
}
s = s.replace(/\n}\s*$/, '\n' + lines.join('\n') + '\n}\n')
fs.writeFileSync(f, s)
console.log('ajoutées', lines.length, 'déjà là', skipped)
