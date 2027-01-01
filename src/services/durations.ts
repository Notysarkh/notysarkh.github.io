import { db } from '../db/database'
import type { Cd } from '../db/types'
import { mediaOf, type MediaKind } from '../lib/media'
import { tmdbMarks } from '../lib/tmdbAge'
import { releaseLengthMin } from './musicbrainz'
import { hasOmdbKey, omdbScores } from './omdb'
import { hasTmdbKey, tmdbMovieDetails } from './tmdb'

// Durées des films et des albums, pour le filtre « temps disponible » de « Ce soir ? ».
// - films : TMDB (clé) par son identifiant, sinon OMDb (clé) ; pas les séries ni les coffrets ;
// - albums : somme des pistes de l'édition MusicBrainz (gratuit, 1 demande par album, file de 1,1 s).
// Les livres ont déjà leur nombre de pages ; les jeux n'ont pas de durée utile pour une soirée.
// Une fiche vérifiée (durationCheckedAt) n'est pas redemandée, même sans résultat, sauf « Tout remettre à jour ».

const tmdbMovie = (cd: Cd) => (cd.tmdbId?.startsWith('movie:') ? Number(cd.tmdbId.split(':')[1]) : undefined)

/** Cette fiche peut-elle recevoir une durée, avec les clés configurées ? */
function canFindDuration(cd: Cd): boolean {
  const media = mediaOf(cd)
  if (media === 'cd') return !!cd.mbReleaseId
  if (media !== 'video' || cd.boxSet || cd.tmdbId?.startsWith('tv:')) return false
  return (hasTmdbKey() && !!tmdbMovie(cd)) || hasOmdbKey()
}

export function needsDuration(cd: Cd, all = false): boolean {
  if (!canFindDuration(cd)) return false
  return all || (!cd.durationMin && !cd.durationCheckedAt)
}

type Duration = Pick<Cd, 'durationMin' | 'fromTmdb'>

async function durationOf(cd: Cd): Promise<Duration> {
  const plain = (min?: number): Duration => (min ? { durationMin: min } : {})
  if (mediaOf(cd) === 'cd') return plain(await releaseLengthMin(cd.mbReleaseId!))
  const id = tmdbMovie(cd)
  if (id && hasTmdbKey()) {
    const d = await tmdbMovieDetails(id)
    if (d.runtime) return { durationMin: d.runtime, fromTmdb: { ...cd.fromTmdb, ...tmdbMarks({ durationMin: d.runtime }) } }
  }
  if (!hasOmdbKey()) return {}
  const s = await omdbScores(cd.imdbId ? { imdbId: cd.imdbId } : { title: cd.title, year: cd.year })
  return plain(s?.runtimeMin)
}

/** Durée d'une seule fiche, juste après l'avoir complétée (sans attendre ; une erreur est ignorée). */
export async function refreshDurationOf(id: string): Promise<void> {
  const cd = await db.cds.get(id)
  if (!cd || cd.durationMin || !canFindDuration(cd)) return
  try {
    const found = await durationOf(cd)
    await db.cds.update(id, { ...(found.durationMin ? { ...found, updatedAt: Date.now() } : {}), durationCheckedAt: Date.now() })
  } catch {
    // Source injoignable : « À remplir » pourra le refaire.
  }
}

export interface DurationsProgress {
  done: number
  total: number
  found: number
}

/** Cherche les durées qui manquent ; une erreur réseau laisse la fiche à refaire la prochaine fois. */
export async function refreshDurations(
  onProgress: (p: DurationsProgress) => void,
  options: { all?: boolean; shouldStop?: () => boolean; since?: number; media?: MediaKind } = {},
): Promise<DurationsProgress> {
  // since : reprise d'un « tout remettre à jour » interrompu, sans relire ce qui l'a déjà été depuis.
  const items = (await db.cds.toArray()).filter(
    (c) =>
      (!options.media || mediaOf(c) === options.media) &&
      needsDuration(c, options.all) &&
      !(options.since && (c.durationCheckedAt ?? 0) >= options.since),
  )
  const p: DurationsProgress = { done: 0, total: items.length, found: 0 }
  onProgress({ ...p })
  for (const cd of items) {
    if (options.shouldStop?.()) break
    try {
      const found = await durationOf(cd)
      if (found.durationMin) p.found++
      await db.cds.update(cd.id, { ...(found.durationMin ? { ...found, updatedAt: Date.now() } : {}), durationCheckedAt: Date.now() })
    } catch {
      // Source injoignable : on retentera.
    }
    p.done++
    onProgress({ ...p })
  }
  return p
}
