import type { Cd } from '../db/types'

// TMDB interdit de garder ses informations plus de 6 mois (conditions de l'API, lues le 01/01/2027).
// Chaque info venue de TMDB note sa date et une empreinte de sa valeur : une valeur corrigée à la main
// n'a plus la même empreinte, elle est alors à l'utilisateur et n'est ni rafraîchie ni effacée.

export const TMDB_FIELDS = ['actors', 'synopsis', 'durationMin'] as const
export type TmdbField = (typeof TMDB_FIELDS)[number]
export type TmdbValues = Partial<Pick<Cd, TmdbField>>

const DAY = 86_400_000
/** On redemande à 5 mois, pour garder un mois d'avance sur la limite. */
export const REFRESH_AFTER = 150 * DAY
export const ERASE_AFTER = 180 * DAY

/** Empreinte courte (djb2) : sert à reconnaître la valeur, pas à la protéger. */
function print(value: unknown): string {
  let h = 5381
  for (const c of JSON.stringify(value)) h = ((h * 33) ^ c.codePointAt(0)!) >>> 0
  return h.toString(36)
}

/** Les marques des valeurs reçues de TMDB à l'instant. */
export function tmdbMarks(values: TmdbValues, at = Date.now()): NonNullable<Cd['fromTmdb']> {
  return Object.fromEntries(TMDB_FIELDS.filter((k) => values[k] != null).map((k) => [k, { at, print: print(values[k]) }]))
}

/** Les infos de la fiche qui viennent encore de TMDB et datent de plus de `age`. */
export function tmdbOlderThan(cd: TmdbValues & Pick<Cd, 'fromTmdb'>, age: number, now = Date.now()): TmdbField[] {
  return TMDB_FIELDS.filter((k) => {
    const mark = cd.fromTmdb?.[k]
    return !!mark && cd[k] != null && mark.print === print(cd[k]) && now - mark.at >= age
  })
}
