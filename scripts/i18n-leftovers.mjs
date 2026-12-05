// Cherche le français qui n'est pas encore passé par t() : texte visible des écrans (.vue) et attributs
// (placeholder, aria-label, title, alt), puis chaînes du code (.ts et <script>) qui ressemblent à du français.
// Usage : node scripts/i18n-leftovers.mjs [--detail] [fichier…]
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const detail = process.argv.includes('--detail')
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'))

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return name === 'i18n' || name === 'fixtures' || name === '__fixtures__' ? [] : files(p)
    return /\.(ts|vue)$/.test(name) && !/\.test\.ts$|\.d\.ts$/.test(name) ? [p] : []
  })
}

const FRENCH = /[àâçéèêëîïôûùüÿœÀÂÇÉÈÊÎÔÛ«»]|\b(le|la|les|des|une|un|du|de|ton|ta|tes|mes|mon|ma|pour|avec|sans|dans|sur|est|pas|aucun|ajout|choisi|trouv|recherch|erreur|impossible|vérifi|rang|meuble|réglage|clé)\b/i

/** Lignes de texte visible d'un gabarit Vue (expressions {{ }} et balises retirées). */
function templateLeftovers(src) {
  const start = src.indexOf('<template>')
  const end = src.lastIndexOf('</template>')
  if (start < 0) return []
  const lines = src.slice(start, end).split('\n')
  const out = []
  let inComment = false
  lines.forEach((line, i) => {
    let l = line
    if (inComment) {
      if (!l.includes('-->')) return
      l = l.slice(l.indexOf('-->') + 3)
      inComment = false
    }
    l = l.replace(/<!--.*?-->/g, '')
    if (l.includes('<!--')) {
      inComment = true
      l = l.slice(0, l.indexOf('<!--'))
    }
    // Attributs statiques visibles.
    for (const m of l.matchAll(/\s(placeholder|aria-label|title|alt|label|empty-label)="([^"]*[A-Za-zÀ-ÿ][^"]*)"/g)) out.push(`${m[1]}="${m[2]}"`)
    const text = l
      .replace(/\{\{[\s\S]*?\}\}/g, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/^[^<]*?>/, ' ') // fin d'une balise ouverte sur la ligne précédente
      .replace(/<[^>]*$/, ' ') // début d'une balise qui continue à la ligne suivante
      .replace(/&[a-z]+;/g, ' ')
      .trim()
    // Lignes de suite d'une balise sur plusieurs lignes (attributs liés : :prop="…", @event="…", v-…).
    if (/^[:@#]?[\w.-]+=/.test(text) || /^(v-|:|@)/.test(text)) return
    if (/[A-Za-zÀ-ÿ]{2,}/.test(text) && !/^[\w.-]+="/.test(text)) out.push(text)
  })
  return out
}

/** Chaînes du code qui ressemblent à du français et ne sont pas dans t(), plural() ou un commentaire. */
function codeLeftovers(code) {
  const out = []
  const noComments = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  for (const line of noComments.split('\n')) {
    if (/^\s*import\b/.test(line) || /console\.(log|warn|error)/.test(line)) continue
    for (const m of line.matchAll(/(?<![\w$])(t|plural)?\(?\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)/g)) {
      const s = m[2].slice(1, -1)
      if (m[1]) continue
      const before = line.slice(0, m.index)
      if (/\b(t|plural)\(\s*$|\bplural\([^)]*,\s*$/.test(before)) continue
      if (/^[a-z_]+$/.test(s) || /^[\w./:-]+$/.test(s)) continue // identifiants, chemins, adresses
      if (s.length > 2 && FRENCH.test(s) && /\s/.test(s)) out.push(s.slice(0, 90))
    }
  }
  return out
}

let total = 0
const rows = []
for (const f of only.length ? only : files('src')) {
  const src = readFileSync(f, 'utf8')
  const tpl = f.endsWith('.vue') ? templateLeftovers(src) : []
  const script = f.endsWith('.vue') ? (src.match(/<script[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? '') : src
  // Gabarit : chaînes dans les expressions {{ … }} et les attributs liés (:attr="…", @event="…").
  const tplSrc = f.endsWith('.vue') ? src.slice(src.indexOf('<template>'), src.lastIndexOf('</template>')) : ''
  const exprs = [
    ...[...tplSrc.matchAll(/\{\{([\s\S]*?)\}\}/g)].map((m) => m[1]),
    ...[...tplSrc.matchAll(/\s[:@][\w.:-]+="([^"]*)"/g)].map((m) => m[1]),
  ].join('\n')
  const code = [...codeLeftovers(script), ...codeLeftovers(exprs)]
  const n = tpl.length + code.length
  if (!n) continue
  total += n
  rows.push([n, f, tpl, code])
}
rows.sort((a, b) => b[0] - a[0])
for (const [n, f, tpl, code] of rows) {
  console.log(`${String(n).padStart(4)}  ${f}`)
  if (detail) for (const x of [...tpl, ...code]) console.log(`        ${x}`)
}
console.log(`TOTAL ${total}`)
