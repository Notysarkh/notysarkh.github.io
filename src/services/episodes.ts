import { db } from '../db/database'
import type { Cd, PileStatus } from '../db/types'
import { boxTitles, singleSeason, type BoxTitle } from '../lib/boxTitles'
import { showName } from '../lib/jellyfin'
import { mediaOf } from '../lib/media'
import { enjoyCount } from './history'
import { pileOf, titleStatusOf } from './pile'
import { groupName } from './titleInfo'

// Épisodes vus (02/01/2027), cochés sur la page d'une saison, possédée seule ou dans un coffret.
// - tous cochés : la saison passe « Vu » toute seule ; un épisode décoché la remet « En cours » ;
// - une saison « Vu » n'a pas de liste : tous ses épisodes le sont, et la fiche reste légère.

/** Une saison : sa fiche si elle est seule, sinon sa ligne dans le coffret. */
type Season = BoxTitle & { season: number }

const isSeason = (x: BoxTitle): x is Season => x.season !== undefined && x.season > 0

/** Les saisons d'une fiche (sans les épisodes spéciaux). */
export function seasonsIn(cd: Cd): Season[] {
  const single = singleSeason(cd)
  return (single ? [single] : boxTitles(cd)).filter(isSeason)
}

const alone = (cd: Cd, key: string) => singleSeason(cd)?.key === key

/** Où j'en suis d'un film ou d'une saison, seul ou dans un coffret. */
export const statusIn = (cd: Cd, key: string): PileStatus | undefined => (alone(cd, key) ? pileOf(cd) : titleStatusOf(cd, key))

/** Les épisodes vus, parmi ceux qu'on connaît (`numbers`). */
export function seenIn(cd: Cd, key: string, numbers: readonly number[]): Set<number> {
  return new Set(statusIn(cd, key) === 'fini' ? numbers : (cd.episodesSeen?.[key] ?? []))
}

/** Ce que change le fait d'avoir vu (ou non) ces épisodes. `done` : la saison est finie, même sans connaître sa liste. */
export function episodeChanges(
  cd: Cd,
  key: string,
  episodes: readonly number[],
  on: boolean,
  numbers: readonly number[],
  done = false,
): Partial<Cd> {
  const seen = seenIn(cd, key, numbers)
  for (const n of episodes) {
    if (on) seen.add(n)
    else seen.delete(n)
  }
  const complete = done || (!!numbers.length && numbers.every((n) => seen.has(n)))
  const lists = { ...cd.episodesSeen }
  if (complete || !seen.size) delete lists[key]
  else lists[key] = [...seen].sort((a, b) => a - b)
  // Plus rien de coché : rien n'est noté ; « à voir » si l'historique ou le coffret la rendrait « vue » aussitôt.
  const single = alone(cd, key)
  const otherwise = (single ? enjoyCount(cd) : pileOf(cd) === 'fini') ? 'a_faire' : undefined
  const status: PileStatus | undefined = complete ? 'fini' : seen.size ? 'en_cours' : otherwise
  const changes: Partial<Cd> = { episodesSeen: Object.keys(lists).length ? lists : undefined }
  if (single) return { ...changes, pileStatus: status }
  const titles = { ...cd.titleStatus }
  if (status) titles[key] = status
  else delete titles[key]
  return { ...changes, titleStatus: Object.keys(titles).length ? titles : undefined }
}

/** Coche ou décoche des épisodes. `numbers` : tous ceux de la saison. */
export async function tickEpisodes(
  id: string,
  key: string,
  episodes: readonly number[],
  on: boolean,
  numbers: readonly number[],
  now = Date.now(),
): Promise<void> {
  await db.transaction('rw', db.cds, async () => {
    const cd = await db.cds.get(id)
    if (cd) await db.cds.update(id, { ...episodeChanges(cd, key, episodes, on, numbers), updatedAt: now })
  })
}

// --- « À continuer » (Ce soir) ---

export interface NextEpisode {
  cd: Cd
  season: Season
  /** La saison est déjà commencée (sinon : la suivante d'une saison finie). */
  started: boolean
}

/** Pour chaque série commencée : la saison à continuer. Les saisons en cours d'abord, la plus récente en tête. */
export function toContinue(all: readonly Cd[]): NextEpisode[] {
  const shows = new Map<string, { cd: Cd; season: Season; status?: PileStatus }[]>()
  for (const cd of all) {
    if (mediaOf(cd) !== 'video') continue
    const seasons = seasonsIn(cd)
    if (!seasons.length) continue
    const show = showName(groupName(cd))
    const rows = shows.get(show) ?? []
    for (const season of seasons) rows.push({ cd, season, status: statusIn(cd, season.key) })
    shows.set(show, rows)
  }
  const out: NextEpisode[] = []
  for (const rows of shows.values()) {
    rows.sort((a, b) => b.season.season - a.season.season)
    const current = rows.find((r) => r.status === 'en_cours')
    if (current) {
      if (!current.cd.loan) out.push({ cd: current.cd, season: current.season, started: true })
      continue
    }
    const last = rows.find((r) => r.status === 'fini')
    const after = last && rows.find((r) => r.season.season === last.season.season + 1 && !r.cd.loan)
    if (after) out.push({ cd: after.cd, season: after.season, started: false })
  }
  return out.sort((a, b) => Number(b.started) - Number(a.started) || b.cd.updatedAt - a.cd.updatedAt)
}

/** L'épisode suivant : après le dernier vu, sinon le premier sauté. Liste inconnue : on suppose qu'il existe. */
export function nextEpisode(cd: Cd, key: string, numbers: readonly number[]): number | undefined {
  const seen = cd.episodesSeen?.[key] ?? []
  const last = Math.max(0, ...seen)
  if (!numbers.length) return last + 1
  return numbers.find((n) => n > last) ?? numbers.find((n) => !seen.includes(n))
}
