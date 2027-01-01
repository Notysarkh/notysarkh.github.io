import { db } from '../db/database'
import type { Cd, CdDraft } from '../db/types'
import { mediaOf, type MediaKind } from '../lib/media'
import { normalizeText } from '../lib/text'
import { ERASE_AFTER, REFRESH_AFTER, tmdbMarks, tmdbOlderThan } from '../lib/tmdbAge'
import { findTmdbMatch, identifyFilm, isSeries } from './films'
import { hasTmdbKey, tmdbDetails } from './tmdb'
import { wikidataFilmDetails } from './wikidata'

// Acteurs, synopsis et durée d'un film (choix B du 01/01/2027).
// - Avec la clé TMDB : tout vient de TMDB, dans la langue de la collection.
// - Sans clé : acteurs et durée de la notice BnF, sinon de Wikidata. Pas de synopsis : aucune base libre n'en a.
// Cherchés à l'ouverture de la fiche et par « À remplir ». Seules les cases VIDES sont remplies, et une fiche
// déjà cherchée ne l'est plus (sauf si la clé est ajoutée ensuite) : un texte effacé à la main ne revient pas.

type Found = Partial<Pick<Cd, 'actors' | 'synopsis' | 'durationMin' | 'tmdbId' | 'fromTmdb'>>

export function needsFilmDetails(cd: Cd, all = false): boolean {
  if (mediaOf(cd) !== 'video' || cd.boxSet || cd.status === 'a_verifier') return false
  const key = hasTmdbKey()
  const complete = cd.actors?.length && (cd.durationMin || isSeries(cd)) && (cd.synopsis || !key)
  if (complete) return false
  return all || !cd.detailsAt || (key && !cd.detailsAt.key)
}

/** Ce que les bases savent du film. Une panne est une erreur : la fiche sera cherchée à nouveau. */
async function findDetails(cd: Cd): Promise<Found> {
  if (hasTmdbKey()) {
    const id = cd.tmdbId ?? (await findTmdbMatch(cd))
    if (id) {
      const values = await tmdbDetails(id)
      return { tmdbId: id, ...values, fromTmdb: tmdbMarks(values) }
    }
  }
  const found: Found = {}
  const take = (d: Pick<CdDraft, 'actors' | 'durationMin'> | undefined) => {
    if (d?.actors?.length) found.actors ??= d.actors
    if (d?.durationMin) found.durationMin ??= d.durationMin
  }
  const enough = () => !!(cd.actors ?? found.actors) && !!(cd.durationMin ?? found.durationMin)
  if (cd.barcode && cd.source === 'bnf') {
    // Le code-barres a pu être corrigé : la notice doit porter le même titre.
    const same = (await identifyFilm(cd.barcode)).candidates.find((c) => normalizeText(c.draft.title) === normalizeText(cd.title))
    take(same?.draft)
  }
  if (!enough() && !isSeries(cd)) {
    const director = cd.artist === 'Réalisateur inconnu' ? undefined : cd.artist
    take(await wikidataFilmDetails({ title: cd.title, director, edition: cd.releaseYear, near: cd.year }))
  }
  return found
}

/** Cherche et écrit ; rend vrai si quelque chose a été trouvé. */
async function fill(cd: Cd): Promise<boolean> {
  const found = await findDetails(cd)
  return db.transaction('rw', db.cds, async () => {
    const now = await db.cds.get(cd.id)
    // Supprimée, ou titre corrigé pendant la recherche : la réponse parle d'un autre film.
    if (!now || now.title !== cd.title || now.barcode !== cd.barcode) return false
    const changes: Found = {}
    if (!now.actors?.length && found.actors?.length) changes.actors = found.actors
    if (!now.synopsis && found.synopsis) changes.synopsis = found.synopsis
    if (!now.durationMin && found.durationMin && !isSeries(now)) changes.durationMin = found.durationMin
    if (!now.tmdbId && found.tmdbId) changes.tmdbId = found.tmdbId
    const some = Object.keys(changes).length > 0
    const taken = Object.entries(found.fromTmdb ?? {}).filter(([k]) => k in changes)
    if (taken.length) changes.fromTmdb = { ...now.fromTmdb, ...Object.fromEntries(taken) }
    await db.cds.update(cd.id, {
      ...changes,
      detailsAt: { at: Date.now(), key: hasTmdbKey() },
      ...(some ? { updatedAt: Date.now() } : {}),
    })
    return some
  })
}

/**
 * Limite des 6 mois de TMDB, vérifiée à chaque ouverture de l'appli : à 5 mois, les infos sont redemandées ;
 * à 6 mois, si TMDB n'a pas répondu (clé retirée, hors ligne…), elles sont effacées et pourront être cherchées à nouveau.
 */
export async function keepTmdbFresh(): Promise<void> {
  const old = await db.cds.filter((c) => tmdbOlderThan(c, REFRESH_AFTER).length > 0).toArray()
  for (const cd of old) {
    const online = hasTmdbKey() && !!cd.tmdbId && navigator.onLine !== false
    const values = online ? await tmdbDetails(cd.tmdbId!).catch(() => undefined) : undefined
    await db.transaction('rw', db.cds, async () => {
      const now = await db.cds.get(cd.id)
      if (!now) return
      if (values && now.tmdbId === cd.tmdbId) {
        const keys = tmdbOlderThan(now, REFRESH_AFTER)
        const fresh = Object.fromEntries(keys.map((k) => [k, values[k]]))
        const marks = { ...now.fromTmdb, ...Object.fromEntries(keys.map((k) => [k, undefined])), ...tmdbMarks(fresh) }
        // La date change : le téléphone du foyer qui n'a pas la clé reçoit aussi les infos à jour.
        if (keys.length) await db.cds.update(cd.id, { ...fresh, fromTmdb: marks, updatedAt: Date.now() })
        return
      }
      const gone = tmdbOlderThan(now, ERASE_AFTER)
      // Sans toucher à updatedAt : cet effacement ne doit pas écraser les infos rafraîchies sur l'autre téléphone.
      const cleared = Object.fromEntries([...gone, 'detailsAt', 'durationCheckedAt'].map((k) => [k, undefined]))
      if (gone.length) await db.cds.update(cd.id, cleared)
    })
  }
}

const running = new Set<string>()

/** Une seule fiche, à son ouverture : sans attendre, et une panne est ignorée (on réessaiera). */
export async function refreshFilmDetailsOf(id: string): Promise<void> {
  if (running.has(id) || navigator.onLine === false) return
  running.add(id)
  try {
    const cd = await db.cds.get(id)
    if (cd && needsFilmDetails(cd)) await fill(cd)
  } catch {
    // Source injoignable : la prochaine ouverture ou « À remplir » le refera.
  } finally {
    running.delete(id)
  }
}

export interface FilmDetailsProgress {
  done: number
  total: number
  found: number
}

/** Tous les films (étape de « À remplir »). */
export async function refreshFilmDetails(
  onProgress: (p: FilmDetailsProgress) => void,
  options: { all?: boolean; shouldStop?: () => boolean; since?: number; media?: MediaKind } = {},
): Promise<FilmDetailsProgress> {
  const wanted = !options.media || options.media === 'video'
  const items = wanted
    ? (await db.cds.toArray()).filter(
        (c) => needsFilmDetails(c, options.all) && !(options.since && (c.detailsAt?.at ?? 0) >= options.since),
      )
    : []
  const p: FilmDetailsProgress = { done: 0, total: items.length, found: 0 }
  onProgress({ ...p })
  for (const cd of items) {
    if (options.shouldStop?.() || navigator.onLine === false) break
    if (await fill(cd).catch(() => false)) p.found++
    p.done++
    onProgress({ ...p })
  }
  return p
}
