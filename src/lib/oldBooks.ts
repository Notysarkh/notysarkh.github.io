import { normalizeText } from './text'

// Livres anciens (sans ISBN) : l'année et l'éditeur imprimés sur la page de titre disent quelle édition on a en main.
// Une même œuvre a souvent dix éditions dans le catalogue de la BnF : le titre et l'auteur ne suffisent pas.

/** Édition lue sur la photo. */
export interface Edition {
  year?: number
  publisher?: string
}

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }

/** « M. DCC. LXIX. » → 1769, « MDCCCCXXXIX » → 1939. Rien si ce n'est pas une année plausible. */
export function romanYear(text: string): number | undefined {
  const s = text.toLowerCase().replace(/[\s.,·]/g, '')
  if (!/^m[mdclxvi]*$/.test(s)) return undefined
  const n = [...s].map((c) => ROMAN[c])
  return plausible(n.reduce((sum, v, i) => sum + (v < (n[i + 1] ?? 0) ? -v : v), 0))
}

const plausible = (year: number) => (year >= 1450 && year <= new Date().getFullYear() + 1 ? year : undefined)

/** « annee=1769 ; editeur=Durand » (réponse de Claude) → l'édition lue. */
export function parseEdition(text: string): Edition {
  const out: Edition = {}
  for (const part of text.split(/[;\n]/)) {
    const m = /^\s*([a-zé]+)\s*[=:]\s*(.+?)\s*$/i.exec(part)
    if (!m) continue
    const name = normalizeText(m[1])
    if (name === 'annee') {
      const digits = /^\D*(\d{4})\D*$/.exec(m[2])
      const year = digits ? plausible(Number(digits[1])) : romanYear(m[2])
      if (year) out.year = year
    } else if (name === 'editeur') out.publisher = m[2]
  }
  return out
}

/** Lettres d'autrefois que les catalogues écrivent autrement : « conſcience » → « conscience », « Concordantiæ » → « Concordantiae ». */
export const plainLetters = (text: string): string =>
  text.replace(/ſ/g, 's').replace(/æ/g, 'ae').replace(/Æ/g, 'AE').replace(/œ/g, 'oe').replace(/Œ/g, 'OE')

/**
 * Écriture actuelle d'un titre recopié lettre à lettre : V mis pour U (« BIBLIORVM VTRIVSQVE » → « BIBLIORUM UTRIUSQUE »)
 * et s long lu comme un f (« confcience » → « conscience »). Seulement en 2e essai, quand le titre tel quel ne donne
 * rien : la règle abîme les mots français (« LIVRE » → « LIURE »).
 */
export function modernSpelling(title: string): string {
  return plainLetters(title)
    .replace(/v(?=[^aeiouyàâäéèêëîïôöùûü]|$)|(?<=q)v/giu, (v) => (v === 'V' ? 'U' : 'u'))
    .replace(/f(?=[bcdghkmnpqtv])/g, 's')
}

/** Mots qui entourent un nom de libraire sans le distinguer. */
const TRADE =
  /\b(chez|apud|sumptibus|typis|ex|officina|libraires?|imprimeurs?|imprimerie|impr|editions?|editeurs?|ed|librairie|freres?|fils|veuve|vve|paris|parisiis|et|and|de|du|des|la|le|les|l|d)\b/g

const nameWords = (publisher: string) => [
  ...new Set(
    normalizeText(plainLetters(publisher))
      .replace(TRADE, ' ')
      .split(' ')
      .filter((w) => w.length > 2),
  ),
]

/** Part des mots de l'éditeur lu retrouvés dans celui de la notice (0 à 1) ; rien si l'un des deux manque. */
export function publisherMatch(read: string | undefined, found: string | undefined): number | undefined {
  const mine = nameWords(read ?? '')
  const theirs = new Set(nameWords(found ?? ''))
  if (!mine.length || !theirs.size) return undefined
  return mine.filter((w) => theirs.has(w)).length / mine.length
}

/** Avant 1900, une même année a souvent plusieurs libraires : l'éditeur compte autant que l'année. */
const OLD = 1900

/** La fiche trouvée est-elle peut-être une autre édition que celle lue sur la photo ? */
export function editionDoubt(read: Edition, found: { year?: number; label?: string }): boolean {
  if (!read.year) return false
  if (found.year !== read.year) return true
  if (read.year >= OLD || !read.publisher) return false
  // Libraire absent de la notice, ou un autre : la même année ne suffit pas.
  return !publisherMatch(read.publisher, found.label)
}
