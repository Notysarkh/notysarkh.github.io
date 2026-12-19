import { normalizeText } from './text'

// Recherche « tolérante » : ignore les majuscules et les accents, et accepte une petite faute de frappe.
// Ex. « beatls » trouve « The Beatles », « brasens copain » trouve « Brassens — Les Copains d'abord ».

/** Nombre de modifications (lettre ajoutée, retirée ou changée) pour passer d'un mot à l'autre. */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let rowMin = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      rowMin = Math.min(rowMin, cur[j])
    }
    if (rowMin > max) return max + 1
    prev = cur
  }
  return prev[b.length]
}

/** Fautes tolérées selon la longueur du mot tapé : aucune sous 4 lettres, 1 jusqu'à 6, 2 au-delà. */
const allowed = (len: number) => (len < 4 ? 0 : len < 7 ? 1 : 2)

/** Score d'un mot tapé contre un mot du texte (plus petit = meilleur), ou Infinity si ça ne correspond pas. */
function termScore(term: string, w: string): number {
  if (w.startsWith(term)) return 0
  if (w.includes(term)) return 1
  if (term.length < 4) return Infinity
  // Faute de frappe : on compare au mot entier, ou à son début (recherche en cours de frappe).
  // Le calcul s'arrête dès que la faute dépasse ce qui est toléré.
  const max = allowed(term.length)
  const d = Math.min(editDistance(term, w, max), editDistance(term, w.slice(0, term.length), max))
  return d <= max ? 2 + d : Infinity
}

// Mots de chaque texte, découpés une seule fois (et non à chaque lettre tapée). Taille bornée.
const wordsCache = new Map<string, string[]>()
function wordsOf(text: string): string[] {
  let words = wordsCache.get(text)
  if (!words) {
    words = [...new Set(normalizeText(text).split(' ').filter(Boolean))]
    if (wordsCache.size >= 20_000) wordsCache.clear()
    wordsCache.set(text, words)
  }
  return words
}

/**
 * Prépare une recherche : renvoie une fonction de score (plus petit = meilleur, null si ça ne correspond pas).
 * Chaque mot tapé doit se retrouver dans le texte : au début d'un mot (« beat » → « beatles »),
 * à l'intérieur d'un mot, ou avec une petite faute. Le score de chaque mot rencontré est retenu :
 * dans une collection, les mêmes mots reviennent souvent (5 000 fiches, quelques milliers de mots différents).
 */
function scorer(query: string): (text: string) => number | null {
  const terms = [...new Set(normalizeText(query).split(' ').filter(Boolean))]
  const memo = terms.map(() => new Map<string, number>())
  return (text) => {
    if (!terms.length) return 0
    const words = wordsOf(text)
    let score = 0
    for (let k = 0; k < terms.length; k++) {
      const seen = memo[k]
      let best = Infinity
      for (const w of words) {
        let s = seen.get(w)
        if (s === undefined) {
          s = termScore(terms[k], w)
          seen.set(w, s)
        }
        if (s < best) best = s
        if (best === 0) break
      }
      if (best === Infinity) return null
      score += best
    }
    return score
  }
}

/** Score de ressemblance entre une recherche et un texte (plus petit = meilleur), ou null si ça ne correspond pas. */
export function fuzzyScore(query: string, text: string): number | null {
  return scorer(query)(text)
}

/** Filtre et trie une liste selon la recherche (les meilleures correspondances d'abord). */
export function fuzzyFilter<T>(items: T[], query: string, textOf: (item: T) => string): T[] {
  if (!normalizeText(query)) return items
  const score = scorer(query)
  return items
    .map((item, i) => ({ item, i, score: score(textOf(item)) }))
    .filter((x): x is { item: T; i: number; score: number } => x.score !== null)
    .sort((a, b) => a.score - b.score || a.i - b.i)
    .map((x) => x.item)
}

/**
 * Mots d'une recherche « avec fautes » pour les bases en ligne qui comprennent l'opérateur « ~ »
 * (Wikidata, MusicBrainz, Open Library) : chaque mot de 4 lettres ou plus accepte jusqu'à 2 lettres de différence.
 * Les signes spéciaux tapés (guillemets, deux-points…) sont retirés, pour ne jamais casser la requête.
 */
export function fuzzyTerms(text: string, maxWords = 8): string[] {
  return text
    .normalize('NFC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, maxWords)
    .map((w) => (w.length >= 4 ? `${w}~` : w))
}
