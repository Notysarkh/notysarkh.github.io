import { labels } from '../i18n'
import type { Cd, GameCondition, GameRegion, PlayStatus } from '../db/types'
import { isDigitalOnly } from './digital'
import type { Country } from './region'

// Jeux vidéo : état de l'exemplaire, région de l'édition, et où j'en suis (comme sur PriceCharting ou dans un tableur).

export const CONDITION_LABELS: Record<GameCondition, string> = labels({
  cib: 'Complet (boîte + notice)',
  boite: 'Boîte sans notice',
  loose: 'En vrac (sans boîte)',
  neuf: 'Neuf sous blister',
})

/** Libellés courts, pour les listes. */
export const CONDITION_SHORT: Record<GameCondition, string> = labels({
  cib: 'complet',
  boite: 'sans notice',
  loose: 'en vrac',
  neuf: 'neuf',
})

export const REGION_LABELS: Record<GameRegion, string> = labels({
  pal: 'PAL (Europe)',
  ntscu: 'NTSC-U (Amérique)',
  ntscj: 'NTSC-J (Japon)',
})

export const REGION_SHORT: Record<GameRegion, string> = { pal: 'PAL', ntscu: 'NTSC-U', ntscj: 'NTSC-J' }

export const PLAY_LABELS: Record<PlayStatus, string> = labels({
  jamais: 'Jamais joué',
  en_cours: 'En cours',
  termine: 'Terminé',
  cent: 'Fini à 100 %',
})

/** L'état d'un jeu : celui choisi, sinon « en vrac » s'il est marqué « Sans boîte » (fiches d'avant). */
export function conditionOf(cd: Pick<Cd, 'condition' | 'noBox' | 'digital'>): GameCondition | undefined {
  if (isDigitalOnly(cd)) return undefined
  return cd.condition ?? (cd.noBox ? 'loose' : undefined)
}

/** La région par défaut des jeux achetés dans le pays de la collection. */
export function homeRegion(country: Country): GameRegion {
  return country === 'US' ? 'ntscu' : 'pal'
}

/** « complet · PAL » : état et région en quelques mots (vide si rien n'est indiqué). */
export function gameCopyText(cd: Pick<Cd, 'condition' | 'noBox' | 'region' | 'digital'>): string {
  const c = conditionOf(cd)
  return [c && CONDITION_SHORT[c], cd.region && REGION_SHORT[cd.region]].filter(Boolean).join(' · ')
}

/** De l'exemplaire le moins complet au plus complet (pour comparer deux exemplaires). */
export const CONDITION_RANK: Record<GameCondition, number> = { loose: 1, boite: 2, cib: 3, neuf: 4 }

/** Le nom de la colonne de prix à regarder sur PriceCharting pour cet état. */
export const PRICECHARTING_COLUMN: Record<GameCondition, string> = { loose: 'Loose', boite: 'Box Only', cib: 'CIB', neuf: 'New' }
