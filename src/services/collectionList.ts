import { titleSortKey } from '../classification/engine'
import type { Cd, CdStatus, PileStatus, PlayStatus } from '../db/types'
import type { MediaKind } from '../lib/media'
import { isDigitalOnly } from '../lib/digital'
import { externalScore } from '../lib/scores'
import { hasTag } from '../lib/tags'
import { withoutBarcode } from './collection'
import { pileOf } from './pile'
import { estimatedValue } from './prices'

// Filtre et tri de la liste « Collection » (fonctions pures, testées à part de l'écran).

/** Un seul filtre : statut de la fiche, sans code-barres, état du rangement, suivi, « où j'en suis » ou étiquette. */
export type CollectionFilter =
  | CdStatus
  | 'tous'
  | 'sansCode'
  | 'aRanger'
  | 'ranges'
  | 'pretes'
  | 'echange'
  | 'numerique'
  | `jeu:${PlayStatus}`
  | `pile:${PileStatus}`
  | `tag:${string}`

export type CollectionSort = 'titre' | 'artiste' | 'recent' | 'rangement' | 'note' | 'prix' | 'avis'

/**
 * Tri de départ d'un univers (demande du 23/12/2026) : par titre pour les films, les jeux vidéo et les jeux de société
 * (on ne cherche pas un film par son réalisateur) ; par artiste ou auteur pour la musique et les livres.
 */
export const defaultSort = (media: MediaKind): CollectionSort => (media === 'cd' || media === 'livre' ? 'artiste' : 'titre')

export function filterItems(list: Cd[], filter: CollectionFilter): Cd[] {
  switch (filter) {
    case 'tous':
      return list
    case 'sansCode':
      return list.filter(withoutBarcode)
    case 'aRanger':
      return list.filter((cd) => !cd.shelvedAt && !isDigitalOnly(cd))
    case 'ranges':
      return list.filter((cd) => !!cd.shelvedAt)
    case 'pretes':
      return list.filter((cd) => !!cd.loan)
    case 'echange':
      return list.filter((cd) => !!cd.forTrade)
    case 'numerique':
      return list.filter((cd) => !!cd.digital)
  }
  if (filter.startsWith('jeu:')) return list.filter((cd) => `jeu:${cd.playStatus}` === filter)
  if (filter.startsWith('pile:')) return list.filter((cd) => `pile:${pileOf(cd)}` === filter)
  if (filter.startsWith('tag:')) return list.filter((cd) => hasTag(cd, filter.slice(4)))
  return list.filter((cd) => cd.status === filter)
}

/** Ordre alphabétique sans accents ni majuscules ; « Final Fantasy 2 » avant « Final Fantasy 10 ». */
const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true })

/** `shelfOrder` : rang de rangement d'un objet (celui de sa fiche si rien n'est donné ; la Collection donne celui de `useThemes`). */
export function sortItems(list: Cd[], sort: CollectionSort, shelfOrder = (cd: Cd): number | undefined => cd.shelfOrder): Cd[] {
  // Clés préparées une seule fois : sur 5 000 objets, le tri les compare des dizaines de milliers de fois.
  const titles = new Map(list.map((cd) => [cd.id, titleSortKey(cd.title)]))
  const byTitle = (a: Cd, b: Cd) =>
    collator.compare(titles.get(a.id)!, titles.get(b.id)!) ||
    (a.year ?? 0) - (b.year ?? 0) ||
    (a.platform ?? '').localeCompare(b.platform ?? '')
  /** Du plus grand au plus petit ; les objets sans valeur à la fin, par titre. */
  const descending = (valueOf: (cd: Cd) => number | undefined) => {
    const values = new Map(list.map((cd) => [cd.id, valueOf(cd)]))
    return (a: Cd, b: Cd) => {
      const [x, y] = [values.get(a.id), values.get(b.id)]
      if (x === y) return byTitle(a, b)
      return x === undefined ? 1 : y === undefined ? -1 : y - x
    }
  }
  const compare: Record<CollectionSort, () => (a: Cd, b: Cd) => number> = {
    titre: () => byTitle,
    artiste: () => (a, b) => collator.compare(a.artistSort, b.artistSort) || (a.year ?? 0) - (b.year ?? 0) || byTitle(a, b),
    recent: () => (a, b) => b.createdAt - a.createdAt,
    note: () => descending((cd) => cd.rating),
    prix: () => descending((cd) => estimatedValue(cd)?.value),
    avis: () => descending(externalScore),
    rangement: () =>
      descending((cd) => {
        const order = shelfOrder(cd)
        return order === undefined ? undefined : -order
      }),
  }
  return [...list].sort(compare[sort]())
}
