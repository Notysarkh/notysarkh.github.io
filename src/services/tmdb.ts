import { normalizeText } from '../lib/text'
import { Throttle, throttledJson, type Priority } from '../lib/throttle'
import { settings } from './settings'
import { tmdbLanguage, type Country } from '../lib/region'
import { serviceOfProvider, type ServiceId } from '../lib/streaming'

// TMDB (The Movie Database, https://www.themoviedb.org) : complément pour les films et séries.
// Il ne connaît pas les codes-barres, mais il donne l'affiche, l'année de sortie du film,
// les genres en français et le réalisateur, à partir du titre.
//
// - Il faut une clé personnelle gratuite, saisie dans les Réglages. Elle reste sur ton appareil
//   (jamais dans le code, jamais dans les sauvegardes).
// - HYPOTHÈSE (non testée sans ta clé) : la clé « API (v3) » courte et le « jeton d'accès en lecture »
//   long sont tous deux acceptés.

const API = 'https://api.themoviedb.org/3'
// TMDB accepte environ 40 demandes par seconde (sa documentation, 01/01/2027) : on reste à la moitié.
const tmdbThrottle = new Throttle(50, { maxInFlight: 6 })

export function hasTmdbKey(): boolean {
  return !!settings.tmdbKey.trim()
}

async function get<T>(path: string, params: Record<string, string>, priority: Priority = 'normal'): Promise<T> {
  const key = settings.tmdbKey.trim()
  // Jeton long (« eyJ… ») : en-tête Authorization ; clé courte : paramètre api_key.
  const bearer = key.length > 40
  // Titres et résumés dans la langue du pays de la collection (français, anglais US ou UK).
  const query = new URLSearchParams({ language: tmdbLanguage(settings.country), ...params, ...(bearer ? {} : { api_key: key }) })
  return throttledJson<T>(
    tmdbThrottle,
    `${API}/${path}?${query}`,
    { headers: { Accept: 'application/json', ...(bearer ? { Authorization: `Bearer ${key}` } : {}) } },
    priority,
  )
}

export interface TmdbResult {
  id: number
  kind: 'movie' | 'tv'
  title: string
  originalTitle?: string
  year?: number
  /** Date de sortie (« 2001-11-16 »). */
  date?: string
  genres: string[]
  posterUrl?: string
  overview?: string
}

interface RawResult {
  id: number
  title?: string
  name?: string
  original_title?: string
  original_name?: string
  release_date?: string
  first_air_date?: string
  genre_ids?: number[]
  poster_path?: string | null
  overview?: string
}

/** Noms des genres, par langue : changer de pays dans les Réglages change la langue de TMDB. */
const genreNames = new Map<string, Promise<Map<number, string>>>()

/** Noms des genres TMDB dans la langue de la collection (« Comédie », « Science-Fiction »…), lus une fois. */
function genres(priority: Priority): Promise<Map<number, string>> {
  const lang = tmdbLanguage(settings.country)
  let names = genreNames.get(lang)
  if (!names) {
    names = readGenres(priority)
    // Une panne n'est pas gardée : le prochain essai repart.
    names.catch(() => genreNames.delete(lang))
    genreNames.set(lang, names)
  }
  return names
}

async function readGenres(priority: Priority): Promise<Map<number, string>> {
  const [movie, tv] = await Promise.all([
    get<{ genres: { id: number; name: string }[] }>('genre/movie/list', {}, priority),
    get<{ genres: { id: number; name: string }[] }>('genre/tv/list', {}, priority),
  ])
  return new Map([...movie.genres, ...tv.genres].map((g) => [g.id, g.name]))
}

function toResult(r: RawResult, kind: 'movie' | 'tv', names: Map<number, string>): TmdbResult {
  const date = r.release_date || r.first_air_date
  return {
    id: r.id,
    kind,
    title: (r.title ?? r.name ?? '').trim(),
    originalTitle: r.original_title ?? r.original_name,
    year: date ? Number(date.slice(0, 4)) || undefined : undefined,
    ...(date ? { date } : {}),
    genres: [...(kind === 'tv' ? ['Série TV'] : []), ...(r.genre_ids ?? []).map((id) => names.get(id)).filter((n): n is string => !!n)],
    posterUrl: r.poster_path ? `https://image.tmdb.org/t/p/w185${r.poster_path}` : undefined,
    overview: r.overview,
  }
}

/** Films et séries dont le titre correspond (les films d'abord). */
export async function searchTmdb(title: string, priority: Priority = 'high'): Promise<TmdbResult[]> {
  if (!hasTmdbKey() || !title.trim()) return []
  const names = await genres(priority)
  const [movies, tv] = await Promise.all([
    get<{ results: RawResult[] }>('search/movie', { query: title, include_adult: 'false' }, priority),
    get<{ results: RawResult[] }>('search/tv', { query: title, include_adult: 'false' }, priority),
  ])
  return [
    ...movies.results.slice(0, 8).map((r) => toResult(r, 'movie', names)),
    ...tv.results.slice(0, 6).map((r) => toResult(r, 'tv', names)),
  ]
}

/** Le réalisateur d'un film (ou le créateur d'une série). */
export async function tmdbDirector(r: Pick<TmdbResult, 'id' | 'kind'>, priority: Priority = 'normal'): Promise<string | undefined> {
  if (r.kind === 'tv') {
    const tv = await get<{ created_by?: { name: string }[] }>(`tv/${r.id}`, {}, priority)
    return tv.created_by?.[0]?.name
  }
  const { credits } = await tmdbMovieDetails(r.id, priority)
  return credits?.crew?.find((c) => c.job === 'Director')?.name
}

/** Le résultat TMDB qui correspond le mieux à un titre connu (titre identique, à défaut le premier qui le contient). */
export function bestTmdbMatch(results: TmdbResult[], title: string): TmdbResult | undefined {
  const t = normalizeText(title)
  const same = (x?: string) => !!x && normalizeText(x) === t
  return results.find((r) => same(r.title) || same(r.originalTitle)) ?? results.find((r) => normalizeText(r.title).includes(t))
}

// --- Sagas (« collections » TMDB : Harry Potter, Star Wars…) ---

export interface TmdbSaga {
  id: number
  name: string
  posterUrl?: string
  /** Les films de la saga, par date de sortie. */
  parts: TmdbResult[]
}

interface RawCollection {
  id: number
  name: string
  poster_path?: string | null
  parts?: RawResult[]
}

/** Nom d'une saga sans « - Saga », « Collection »… (« Harry Potter - Saga » → « Harry Potter »). */
export function sagaName(name: string): string {
  return name
    .replace(/\s*[-–:]\s*(?:la\s+)?(?:saga|collection|trilogie)\s*$/i, '')
    .replace(/\s+(?:saga|collection)\s*$/i, '')
    .replace(/^(?:la\s+)?(?:saga|collection)\s+/i, '')
    .trim()
}

export function toSaga(c: RawCollection, names: Map<number, string> = new Map()): TmdbSaga {
  const parts = (c.parts ?? []).map((p) => toResult(p, 'movie', names)).sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity))
  return { id: c.id, name: c.name, posterUrl: c.poster_path ? `https://image.tmdb.org/t/p/w185${c.poster_path}` : undefined, parts }
}

interface MovieDetails {
  imdb_id?: string | null
  belongs_to_collection?: { id: number } | null
  /** Durée en minutes. */
  runtime?: number | null
  overview?: string
  credits?: RawCredits
}
interface RawCredits {
  cast?: { name: string; order?: number }[]
  crew?: { job: string; name: string }[]
}
const movieDetails = new Map<number, Promise<MovieDetails>>()

/** Détails d'un film (identifiant IMDb, saga, synopsis, acteurs), lus une seule fois par film. */
export function tmdbMovieDetails(movieId: number, priority: Priority = 'normal') {
  let p = movieDetails.get(movieId)
  if (!p) {
    p = get<MovieDetails>(`movie/${movieId}`, { append_to_response: 'credits' }, priority)
    p.catch(() => movieDetails.delete(movieId))
    movieDetails.set(movieId, p)
  }
  return p
}

/** Acteurs, synopsis et durée d'un film (« movie:78 ») ou d'une série (« tv:1399 »). */
export async function tmdbDetails(
  tmdbId: string,
  priority: Priority = 'normal',
): Promise<{ actors?: string[]; synopsis?: string; durationMin?: number }> {
  const [, kind, id] = /^(movie|tv):(\d+)$/.exec(tmdbId) ?? []
  if (!id) return {}
  const d: MovieDetails =
    kind === 'movie' ? await tmdbMovieDetails(Number(id), priority) : await get(`tv/${id}`, { append_to_response: 'credits' }, priority)
  const cast = [...(d.credits?.cast ?? [])].sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
  const actors = [...new Set(cast.map((c) => c.name.trim()).filter(Boolean))].slice(0, 6)
  return {
    ...(actors.length ? { actors } : {}),
    ...(d.overview?.trim() ? { synopsis: d.overview.trim() } : {}),
    ...(kind === 'movie' && d.runtime ? { durationMin: d.runtime } : {}),
  }
}

/** La saga d'un film (si TMDB en connaît une). */
export async function tmdbSagaOfMovie(movieId: number, priority: Priority = 'normal'): Promise<TmdbSaga | undefined> {
  const movie = await tmdbMovieDetails(movieId, priority)
  if (!movie.belongs_to_collection) return undefined
  return toSaga(await get<RawCollection>(`collection/${movie.belongs_to_collection.id}`, {}, priority), await genres(priority))
}

/** Une saga d'après son nom (pour remplir la liste des films d'un coffret). */
export async function searchTmdbSaga(name: string, priority: Priority = 'normal'): Promise<TmdbSaga | undefined> {
  if (!hasTmdbKey() || !name.trim()) return undefined
  const found = await get<{ results: { id: number; name: string }[] }>('search/collection', { query: name }, priority)
  const t = normalizeText(name)
  const best = found.results.find((r) => normalizeText(sagaName(r.name)) === t) ?? found.results[0]
  if (!best) return undefined
  return toSaga(await get<RawCollection>(`collection/${best.id}`, {}, priority), await genres(priority))
}

/**
 * Les sagas d'une recherche par titre : celles de ce nom, et celles des premiers films trouvés (« À l'école des
 * sorciers » mène à Harry Potter). Au plus trois, avec au moins deux films déjà sortis.
 */
export async function tmdbSagasFor(query: string, movieIds: number[], priority: Priority = 'high'): Promise<TmdbSaga[]> {
  const q = normalizeText(query)
  if (!hasTmdbKey() || !q) return []
  const [named, ofMovies] = await Promise.all([
    get<{ results: { id: number; name: string }[] }>('search/collection', { query }, priority).then(
      (r) => r.results.filter((c) => normalizeText(c.name).includes(q)).slice(0, 2),
      () => [],
    ),
    Promise.all(movieIds.slice(0, 4).map((id) => tmdbMovieDetails(id, priority).catch(() => undefined))),
  ])
  const ids = [...new Set([...named.map((c) => c.id), ...ofMovies.map((m) => m?.belongs_to_collection?.id)])]
    .filter((id) => !!id)
    .slice(0, 3)
  const names = await genres(priority)
  const sagas = await Promise.all(ids.map((id) => get<RawCollection>(`collection/${id}`, {}, priority).catch(() => undefined)))
  const today = new Date().toISOString().slice(0, 10)
  return sagas
    .filter((c) => !!c)
    .map((c) => toSaga({ ...c, parts: c.parts?.filter((p) => !!p.release_date && p.release_date <= today) }, names))
    .filter((s) => s.parts.length > 1)
}

// --- Séries TV (coffrets de saisons) ---

export interface TmdbShow {
  id: number
  name: string
  year?: number
  posterUrl?: string
  genres: string[]
  creator?: string
  /** Les saisons (la saison 0 = épisodes spéciaux), dans l'ordre. */
  seasons: { number: number; name: string; year?: number; date?: string; episodes?: number; posterUrl?: string }[]
}

interface RawShow {
  id: number
  name: string
  first_air_date?: string
  poster_path?: string | null
  genres?: { name: string }[]
  created_by?: { name: string }[]
  seasons?: { season_number: number; name: string; air_date?: string | null; episode_count?: number; poster_path?: string | null }[]
}

export function toShow(r: RawShow): TmdbShow {
  const y = (d?: string | null) => (d ? Number(d.slice(0, 4)) || undefined : undefined)
  return {
    id: r.id,
    name: r.name.trim(),
    year: y(r.first_air_date),
    posterUrl: r.poster_path ? `https://image.tmdb.org/t/p/w185${r.poster_path}` : undefined,
    genres: (r.genres ?? []).map((g) => g.name),
    creator: r.created_by?.[0]?.name,
    seasons: (r.seasons ?? [])
      .map((x) => ({
        number: x.season_number,
        name: x.name,
        year: y(x.air_date),
        date: x.air_date || undefined,
        episodes: x.episode_count,
        posterUrl: x.poster_path ? `https://image.tmdb.org/t/p/w185${x.poster_path}` : undefined,
      }))
      .sort((a, b) => a.number - b.number),
  }
}

/** Séries dont le titre correspond (pour un coffret de saisons). */
export async function searchTmdbShows(name: string, priority: Priority = 'high'): Promise<TmdbResult[]> {
  if (!hasTmdbKey() || !name.trim()) return []
  return (await searchTmdb(name, priority)).filter((r) => r.kind === 'tv')
}

/** Une série et ses saisons. */
export async function tmdbShow(id: number, priority: Priority = 'high'): Promise<TmdbShow> {
  return toShow(await get<RawShow>(`tv/${id}`, {}, priority))
}

/**
 * Les séries TV d'une recherche par titre, celle du titre exact d'abord. Au plus deux, avec leurs saisons déjà
 * diffusées (au moins deux : une série d'une seule saison est déjà une ligne des résultats).
 */
export async function tmdbShowsFor(
  query: string,
  shows: { id: number; title: string }[],
  priority: Priority = 'high',
): Promise<TmdbShow[]> {
  const q = normalizeText(query)
  if (!hasTmdbKey() || !q) return []
  const far = (title: string) => (normalizeText(title) === q ? 0 : 1)
  const near = shows.filter((s) => normalizeText(s.title).includes(q)).sort((a, b) => far(a.title) - far(b.title))
  const full = await Promise.all(near.slice(0, 4).map((s) => tmdbShow(s.id, priority).catch(() => undefined)))
  const today = new Date().toISOString().slice(0, 10)
  return full
    .filter((s) => !!s)
    .map((s) => ({ ...s, seasons: s.seasons.filter((x) => x.number > 0 && !!x.date && x.date <= today) }))
    .filter((s) => s.seasons.length > 1)
    .slice(0, 2)
}

/** Le synopsis et les épisodes d'une saison. */
export async function tmdbSeason(
  showId: number,
  season: number,
): Promise<{ synopsis?: string; episodes: { number: number; title: string; minutes?: number; synopsis?: string }[] }> {
  const s = await get<{
    overview?: string
    episodes?: { episode_number: number; name?: string; runtime?: number | null; overview?: string }[]
  }>(`tv/${showId}/season/${season}`, {}, 'high')
  return {
    synopsis: s.overview?.trim() || undefined,
    episodes: (s.episodes ?? []).map((e) => ({
      number: e.episode_number,
      title: e.name?.trim() ?? '',
      minutes: e.runtime || undefined,
      synopsis: e.overview?.trim() || undefined,
    })),
  }
}

/** Les services du pays où un film (« movie:194 ») ou une série (« tv:1399 ») est annoncé sans supplément. Données JustWatch, à citer. */
export async function tmdbOffers(tmdbId: string, country: Country, priority: Priority = 'high'): Promise<ServiceId[]> {
  if (!/^(movie|tv):\d+$/.test(tmdbId)) return []
  type Offers = Partial<Record<'flatrate' | 'free' | 'ads', { provider_name: string }[]>>
  const data = await get<{ results?: Record<string, Offers | undefined> }>(`${tmdbId.replace(':', '/')}/watch/providers`, {}, priority)
  const o = data.results?.[country]
  const names = [...(o?.flatrate ?? []), ...(o?.free ?? []), ...(o?.ads ?? [])].map((p) => serviceOfProvider(p.provider_name))
  return [...new Set(names.filter((id): id is ServiceId => !!id))]
}

/** Vérifie la clé (bouton « Tester » des Réglages). */
export async function testTmdbKey(): Promise<boolean> {
  try {
    genreNames.clear()
    await genres('high')
    return true
  } catch {
    return false
  }
}
