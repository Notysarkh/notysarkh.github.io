import { seriesLabel } from '../classification/engine'
import type { Cd } from '../db/types'
import { boxTitles, singleSeason, type BoxTitle } from '../lib/boxTitles'
import { sagaFromBoxTitle } from '../lib/saga'
import { sameSeries } from '../lib/releases'
import { normalizeText, similarity } from '../lib/text'
import { ERASE_AFTER, REFRESH_AFTER } from '../lib/tmdbAge'
import { byTitle } from './sagas'
import { findTmdbMatch } from './films'
import { settings } from './settings'
import { titleDb, type Episode, type TitleInfo } from './titleDb'
import {
  hasTmdbKey,
  searchTmdb,
  searchTmdbSaga,
  tmdbMovieDetails,
  tmdbSeason,
  tmdbShow,
  type TmdbResult,
  type TmdbSaga,
  type TmdbShow,
} from './tmdb'
import { tvmazeEpisodes, type TvmazeSeason } from './tvmaze'
import { wikidataFilmInfo } from './wikidata'

// Année, réalisateur, durée, acteurs, synopsis et affiche de chaque film d'un coffret ; épisodes de chaque saison.
// - Avec la clé TMDB : tout vient de TMDB. Sans clé : Wikidata (films), TVmaze (séries, résumés en anglais).
// - Au moindre doute, rien : le titre reste un simple titre, plutôt que les infos d'un autre film.
// - Limite des 6 mois de TMDB : redemandé à 5 mois à l'ouverture, effacé à 6 (forgetOldTitles).

const DAY = 86_400_000
/** Rien trouvé : on ne redemande pas à chaque ouverture. */
const RETRY_NOTHING = 30 * DAY

export type Found = Omit<TitleInfo, 'id' | 'query' | 'at' | 'withKey'>

export const titleId = (cdId: string, key: string) => `${cdId}/${key}`

/** Le nom de la série ou de la saga du coffret. */
export const groupName = (cd: Cd): string => seriesLabel(cd.series ?? '') || sagaFromBoxTitle(cd.title) || cd.title

const queryOf = (cd: Cd, x: BoxTitle): string =>
  JSON.stringify([groupName(cd), x.title, x.season ?? null, cd.releaseYear ?? cd.year ?? null, settings.country, settings.language])

/** La réponse gardée vaut-elle encore pour ce titre ? */
export const valid = (info: TitleInfo | undefined, cd: Cd, x: BoxTitle, now = Date.now()): info is TitleInfo =>
  !!info && info.query === queryOf(cd, x) && now - info.at < ERASE_AFTER

function toSearch(info: TitleInfo | undefined, cd: Cd, x: BoxTitle, now: number): boolean {
  if (!valid(info, cd, x, now)) return true
  if (hasTmdbKey() && !info.withKey) return true
  return now - info.at >= (info.source ? REFRESH_AFTER : RETRY_NOTHING)
}

/** Les infos gardées des titres d'une fiche, par repère. */
export async function titleInfos(cd: Cd): Promise<Map<string, TitleInfo>> {
  const single = singleSeason(cd)
  const titles = single ? [single] : boxTitles(cd)
  const rows = await titleDb.infos.bulkGet(titles.map((x) => titleId(cd.id, x.key)))
  return new Map(titles.flatMap((x, i) => (valid(rows[i], cd, x) ? [[x.key, rows[i]] as const] : [])))
}

// --- Films ---

/** Le film de ce titre sur TMDB ; plusieurs du même nom : celui du réalisateur du coffret, sinon aucun. */
async function movieNamed(cd: Cd, title: string): Promise<TmdbResult | undefined> {
  const wanted = normalizeText(title)
  const before = cd.releaseYear ?? cd.year
  const same = (await searchTmdb(title, 'normal')).filter(
    (r) =>
      r.kind === 'movie' &&
      [r.title, r.originalTitle].some((n) => n && normalizeText(n) === wanted) &&
      (!before || !r.year || r.year <= before),
  )
  if (same.length < 2) return same[0]
  for (const r of same.slice(0, 4)) {
    const director = directorOf(await tmdbMovieDetails(r.id))
    if (director && similarity(normalizeText(director), normalizeText(cd.artist)) >= 0.6) return r
  }
  return undefined
}

const directorOf = (d: Awaited<ReturnType<typeof tmdbMovieDetails>>) => d.credits?.crew?.find((c) => c.job === 'Director')?.name

/** Réalisateur, durée, acteurs et synopsis d'un film TMDB. */
export async function movieFacts(id: number): Promise<Found> {
  const d = await tmdbMovieDetails(id)
  const cast = [...(d.credits?.cast ?? [])].sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
  return {
    source: 'TMDB',
    director: directorOf(d),
    durationMin: d.runtime || undefined,
    synopsis: d.overview?.trim() || undefined,
    actors: [...new Set(cast.map((c) => c.name.trim()).filter(Boolean))].slice(0, 6),
  }
}

async function findFilm(cd: Cd, x: BoxTitle, saga: TmdbSaga | undefined): Promise<Found> {
  if (hasTmdbKey()) {
    const entries = (saga?.parts ?? []).map((p) => ({ id: String(p.id), title: p.title, alt: p.originalTitle ? [p.originalTitle] : [] }))
    const id = byTitle(x.title, entries)?.id
    const movie = saga?.parts.find((p) => String(p.id) === id) ?? (await movieNamed(cd, x.title))
    if (movie) {
      return { year: movie.year, posterUrl: movie.posterUrl, genres: movie.genres, ...(await movieFacts(movie.id)) }
    }
  }
  const film = await wikidataFilmInfo({ title: x.title, edition: cd.releaseYear ?? cd.year })
  return film ? { source: 'Wikidata', ...film } : {}
}

// --- Saisons ---

export type Show = { tmdb: TmdbShow } | { tvmaze: TvmazeSeason[] } | undefined

export async function findShow(cd: Cd): Promise<Show> {
  const name = groupName(cd)
  if (hasTmdbKey()) {
    const tmdbId = cd.tmdbId?.startsWith('tv:') ? cd.tmdbId : await findTmdbMatch({ ...cd, series: name, genres: ['Série TV'] })
    const id = /^tv:(\d+)$/.exec(tmdbId ?? '')?.[1]
    if (id) return { tmdb: await tmdbShow(Number(id), 'normal') }
  }
  const show = await tvmazeEpisodes(name)
  return show && sameSeries(show.name, name) ? { tvmaze: show.seasons } : undefined
}

export function findSeason(n: number, show: Show): Found {
  if (!show) return {}
  if ('tmdb' in show) {
    const s = show.tmdb.seasons.find((x) => x.number === n)
    if (!s) return {}
    return {
      source: 'TMDB',
      showId: show.tmdb.id,
      year: s.year,
      director: show.tmdb.creator,
      posterUrl: s.posterUrl ?? show.tmdb.posterUrl,
      genres: show.tmdb.genres,
      episodeCount: s.episodes,
    }
  }
  const s = show.tvmaze.find((x) => x.number === n)
  return s ? { source: 'TVmaze', year: s.year, posterUrl: s.posterUrl, episodeCount: s.episodes.length, episodes: s.episodes } : {}
}

// --- Recherche ---

const running = new Set<string>()

export const clean = <T extends object>(o: T): T => JSON.parse(JSON.stringify(o)) as T

/** Cherche ce qui manque pour les titres d'une fiche, à son ouverture. Une panne est ignorée : on réessaiera. */
export async function refreshTitles(cd: Cd, now = Date.now()): Promise<void> {
  if (running.has(cd.id) || navigator.onLine === false) return
  const single = singleSeason(cd)
  const titles = single ? [single] : boxTitles(cd)
  if (!titles.length) return
  running.add(cd.id)
  try {
    const rows = await titleDb.infos.bulkGet(titles.map((x) => titleId(cd.id, x.key)))
    const wanted = titles.filter((x, i) => toSearch(rows[i], cd, x, now))
    if (!wanted.length) return
    const withKey = hasTmdbKey()
    const save = (x: BoxTitle, found: Found) =>
      titleDb.infos.put(clean({ id: titleId(cd.id, x.key), query: queryOf(cd, x), at: now, withKey, ...found }))
    if (wanted.some((x) => x.season !== undefined)) {
      const show = await findShow(cd)
      for (const x of wanted) await save(x, findSeason(x.season!, show))
      return
    }
    const saga = withKey ? await searchTmdbSaga(groupName(cd)) : undefined
    await Promise.allSettled(wanted.map(async (x) => save(x, await findFilm(cd, x, saga))))
  } catch {
    // Source injoignable : la prochaine ouverture le refera.
  } finally {
    running.delete(cd.id)
  }
}

/** Les épisodes d'une saison TMDB, à l'ouverture de la saison seulement (réponse lourde). */
export async function loadEpisodes(info: TitleInfo, season: number): Promise<void> {
  if (info.source !== 'TMDB' || !info.showId || info.episodes || navigator.onLine === false) return
  const s = await tmdbSeason(info.showId, season).catch(() => undefined)
  if (!s) return
  const episodes: Episode[] = s.episodes
  await titleDb.infos.update(info.id, clean({ episodes, ...(s.synopsis ? { synopsis: s.synopsis } : {}) }))
}

/** À l'ouverture de l'appli : ce qui a 6 mois est effacé (conditions de TMDB). */
export async function forgetOldTitles(now = Date.now()): Promise<void> {
  const old = now - ERASE_AFTER
  await titleDb.infos.where('at').belowOrEqual(old).delete()
  await titleDb.series.where('at').belowOrEqual(old).delete()
}
