import type { Cd } from '../db/types'
import { digitsOnly } from '../lib/barcode'
import { fuzzyFilter } from '../lib/fuzzy'
import { universesByCount, mediaOf, type MediaKind } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { normalizeText } from '../lib/text'

// Recherche dans toute la collection, tous univers confondus (2.0, lot C) : champ « Chercher dans tout » de l'accueil.
// Même recherche tolérante que l'écran Collection (fautes de frappe, accents), et code-barres tapé.

// Texte de recherche de chaque objet, préparé une seule fois par fiche (et non à chaque lettre tapée).
const cache = new WeakMap<Cd, string>()

/** Ce sur quoi porte la recherche : artiste ou auteur, titre, série, label, genres, année, contenu, acteurs, console. */
export function searchText(cd: Cd): string {
  let text = cache.get(cd)
  if (text === undefined) {
    text = normalizeText(
      [
        cd.artist,
        cd.artistSort,
        cd.title,
        cd.series,
        cd.label,
        ...cd.genres,
        ...cd.styles,
        cd.year,
        ...(cd.contents ?? []),
        ...(cd.actors ?? []),
        ...(cd.tags ?? []),
        cd.platform ? platformLabel(cd.platform) : '',
      ].join(' '),
    )
    cache.set(cd, text)
  }
  return text
}

/** Les objets qui correspondent à la recherche, les meilleurs d'abord ; un code-barres tapé (5 chiffres ou plus) cherche le code. */
export function searchItems(items: Cd[], query: string): Cd[] {
  if (!normalizeText(query)) return []
  const digits = digitsOnly(query)
  if (digits.length >= 5) {
    const byCode = items.filter((cd) => cd.barcode?.includes(digits))
    if (byCode.length) return byCode
  }
  return fuzzyFilter(items, query, searchText)
}

export interface SearchGroup {
  media: MediaKind
  /** Les premiers résultats de l'univers (au plus `perGroup`). */
  items: Cd[]
  total: number
}

/** Résultats regroupés par univers, le plus rempli de la collection d'abord (comme l'accueil) ; les univers sans résultat sont omis. */
export function searchAll(items: Cd[], query: string, perGroup = 5): SearchGroup[] {
  const found = searchItems(items, query)
  return universesByCount(items)
    .map((m) => {
      const list = found.filter((cd) => mediaOf(cd) === m.id)
      return { media: m.id, items: list.slice(0, perGroup), total: list.length }
    })
    .filter((g) => g.total > 0)
}
