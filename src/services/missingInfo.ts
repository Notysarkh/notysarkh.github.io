import type { Cd } from '../db/types'
import { isDigitalOnly } from '../lib/digital'
import { mediaOf } from '../lib/media'
import { needsScores, scoresAvailable } from './scores'
import { needsDuration } from './durations'

// « À remplir » (option A du 19/12/2026) : pour chaque fiche, la liste des infos qui lui manquent.
// L'écran les compte par info (une ligne par info) ; une fiche est « complète » quand il ne lui manque
// aucune des infos qui comptent (valeur et place sont montrées à part : elles manquent presque toujours).

export type MissingKey = 'cover' | 'year' | 'genre' | 'barcode' | 'scores' | 'duration' | 'value' | 'place'

/** Ordre d'affichage des lignes. */
export const MISSING_KEYS: MissingKey[] = ['cover', 'genre', 'year', 'barcode', 'scores', 'duration', 'value', 'place']

/** Infos qui comptent pour dire qu'une fiche est complète (choix du 19/12/2026, modifiable). */
const SCORED_KEYS: MissingKey[] = ['cover', 'genre', 'year', 'barcode', 'scores', 'duration']

const SCORE_MEDIA = ['cd', 'jeu', 'video']

/** Les codes-barres (ISBN) arrivent sur les livres vers 1970 : avant, on n'en demande pas (choix du 29/12/2026). */
const FIRST_BOOK_CODES = 1970
/** Livre trop ancien pour porter un code. L'année de l'édition compte d'abord : un roman de 1830 réédité en a un. */
export function tooOldForCode(cd: Pick<Cd, 'media' | 'year' | 'releaseYear'>): boolean {
  const year = cd.releaseYear ?? cd.year
  return mediaOf(cd) === 'livre' && !!year && year < FIRST_BOOK_CODES
}

/** Ce qui manque sur une fiche. Les coffrets et les extensions de jeux n'ont pas tout (pas d'avis, pas de code propre). */
export function missingOf(cd: Cd): MissingKey[] {
  const media = mediaOf(cd)
  const digital = isDigitalOnly(cd)
  const out: MissingKey[] = []
  if (!cd.coverPhoto && !cd.coverUrls?.length) out.push('cover')
  if (!cd.genres?.length && !cd.styles?.length) out.push('genre')
  if (!cd.year) out.push('year')
  if (!digital && !cd.barcode && !cd.noBarcode && !cd.boxSet && !cd.isExpansion && !cd.personalCompilation && !tooOldForCode(cd))
    out.push('barcode')
  // Avis : seulement là où l'appli sait les chercher (musique ; jeux et films avec leur clé).
  if (SCORE_MEDIA.includes(media) && scoresAvailable(media) && needsScores(cd)) out.push('scores')
  if (needsDuration(cd)) out.push('duration')
  if (!digital && cd.myValue == null && !cd.market) out.push('value')
  if (!digital && !cd.location && !cd.shelvedAt) out.push('place')
  return out
}

export interface MissingSummary {
  /** Fiches regardées. */
  total: number
  /** Fiches à qui il ne manque aucune info qui compte. */
  complete: number
  /** Pour chaque info : les fiches où elle manque. */
  byKey: Record<MissingKey, Cd[]>
}

export function summarizeMissing(items: Cd[]): MissingSummary {
  const byKey = Object.fromEntries(MISSING_KEYS.map((k) => [k, [] as Cd[]])) as Record<MissingKey, Cd[]>
  let complete = 0
  for (const cd of items) {
    const missing = missingOf(cd)
    for (const k of missing) byKey[k].push(cd)
    if (!missing.some((k) => SCORED_KEYS.includes(k))) complete++
  }
  return { total: items.length, complete, byKey }
}
