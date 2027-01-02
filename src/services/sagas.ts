import type { Cd, CdDraft } from '../db/types'
import { byName, titleKey, type OnlineEntry, type OnlineGaps, type OnlineList } from '../lib/gapsOnline'
import { sameSeries, type TvmazeShow } from '../lib/releases'
import { isTv } from '../lib/seriesKind'
import { mediaOf } from '../lib/media'
import { ERASE_AFTER, REFRESH_AFTER } from '../lib/tmdbAge'
import { normalizeText } from '../lib/text'
import { groupSeries, numbersOf, seriesNameOf, type SeriesGaps } from './gaps'
import { saveSetting, settings } from './settings'
import { hasTmdbKey, sagaName, searchTmdbSaga, tmdbSagaOfMovie, tmdbShow, type TmdbSaga } from './tmdb'
import { tvmazeShow } from './tvmaze'

// Mes manques, sagas de films et séries TV (01/01/2027).
// - Saga : la liste de ses films déjà sortis, avec leurs vrais titres (TMDB, avec la clé). Elle remplace les numéros
//   (« film 3 »), qui n'ont pas le même sens partout : « Star Wars 4 » est le premier film de la saga chez TMDB.
// - Série TV : le nombre de saisons déjà diffusées (TMDB si la fiche a son identifiant, sinon TVmaze, sans clé).

type Group = ReturnType<typeof groupSeries>[number]

const today = (now: number) => new Date(now).toISOString().slice(0, 10)

/** TMDB interdit de garder ses informations plus de 6 mois : au-delà, la liste ne sert plus. */
export const stillValid = (at: number | undefined, now = Date.now()) => !!at && now - at < ERASE_AFTER

// ---------------------------------------------------------------------------
// Ce que tu as
// ---------------------------------------------------------------------------

/** Ce titre est-il celui d'un de ces films ? Le même, sinon un titre qui finit par lui (« Star Wars : Le Retour du Jedi »). */
export function byTitle(title: string, entries: OnlineEntry[]): OnlineEntry | undefined {
  const mine = titleKey(title)
  if (!mine) return undefined
  const names = entries.flatMap((e) => [e.title, ...(e.alt ?? [])].map((n) => ({ e, k: titleKey(n) })).filter((n) => n.k))
  const exact = names.find((n) => n.k === mine)
  if (exact) return exact.e
  const ends = (a: string, b: string) => b.length >= 6 && a.endsWith(` ${b}`)
  return names.filter((n) => ends(mine, n.k) || ends(n.k, mine)).sort((a, b) => b.k.length - a.k.length)[0]?.e
}

type Film = Partial<Pick<CdDraft, 'title' | 'year' | 'tmdbId'>>
/** Le film de la saga que décrit cette fiche : identifiant TMDB, puis titre, puis année si un seul film est sorti cette année-là. */
export function entryOf(film: Film, entries: OnlineEntry[]): OnlineEntry | undefined {
  const id = /^movie:(\d+)$/.exec(film.tmdbId ?? '')?.[1]
  const hit = entries.find((e) => e.id === id) ?? byTitle(film.title ?? '', entries)
  if (hit || !film.year) return hit
  const thatYear = entries.filter((e) => e.year === film.year)
  return thatYear.length === 1 ? thatYear[0] : undefined
}

/** Les films de la saga que tu as, seuls ou dans un coffret. */
export function ownedIn(items: Cd[], entries: OnlineEntry[]): Set<string> {
  const owned = new Set<string>()
  const left: Cd[] = []
  // Les numéros de tes fiches suivent-ils l'ordre de sortie ? (« Star Wars 4 » est sorti en premier.)
  let inOrder = true
  for (const cd of items) {
    if (cd.boxSet) {
      const contents = cd.contents ?? []
      const found = contents.map((c) => byTitle(c, entries))
      for (const e of found) if (e) owned.add(e.id)
      if (contents.length >= entries.length) for (const e of entries) owned.add(e.id)
      else if (found.some((e) => !e)) left.push(cd)
      continue
    }
    const e = entryOf(cd, entries)
    if (!e) left.push(cd)
    else {
      owned.add(e.id)
      if (cd.volume && entries.indexOf(e) !== cd.volume - 1) inOrder = false
    }
  }
  // Titre, année et identifiant muets : le numéro, s'il veut dire la même chose que l'ordre de sortie.
  if (inOrder)
    for (const cd of left)
      for (const n of numbersOf(cd)) {
        const e = entries[n - 1]
        if (e) owned.add(e.id)
      }
  return owned
}

/** Les sagas dont la liste de films est connue, comparées à ta collection (complètes comprises). */
export function sagaGaps(all: Cd[], lists: OnlineList[], ignored: string[], now = Date.now()): OnlineGaps[] {
  const films = lists.filter((l) => l.media === 'video' && stillValid(l.at, now))
  if (!films.length) return []
  const groups = new Map(groupSeries(all).map((g) => [g.key, g.items]))
  const skip = new Set(ignored)
  const out: OnlineGaps[] = []
  for (const l of films) {
    const items = groups.get(l.key)
    if (!items) continue
    const owned = ownedIn(items, l.entries)
    if (!owned.size) continue
    const kept = l.entries.filter((e) => owned.has(e.id) || !skip.has(`${l.key}/${e.id}`))
    out.push({
      key: l.key,
      media: 'video',
      name: l.name,
      owned: owned.size,
      total: kept.length,
      missing: kept.filter((e) => !owned.has(e.id)),
    })
  }
  return out.sort((a, b) => b.missing.length - a.missing.length || byName.compare(a.name, b.name))
}

/** Une saga dont les films sont connus n'a plus de carte à numéros ; complète, elle reste dans les séries sans trou. */
export function withoutSagas(series: SeriesGaps[], sagas: OnlineGaps[]): SeriesGaps[] {
  const known = new Map(sagas.map((g) => [g.key, g]))
  return series
    .filter((s) => !known.get(s.key)?.missing.length)
    .map((s) => (known.has(s.key) ? { ...s, missing: [], total: known.get(s.key)!.total, suggested: true, source: 'TMDB' } : s))
}

/** Un film vu en brocante : te manque-t-il dans cette saga ? (inconnu si son film n'est pas reconnu) */
export function missingInSaga(
  key: string,
  film: Film & Partial<Pick<CdDraft, 'boxSet' | 'contents'>>,
  sagas: OnlineGaps[],
): boolean | undefined {
  const saga = sagas.find((g) => g.key === key)
  const list = settings.gapsOnline.lists.find((l) => l.key === key)
  if (!saga || !list) return undefined
  const seen = film.boxSet ? (film.contents ?? []).map((c) => byTitle(c, list.entries)) : [entryOf(film, list.entries)]
  const known = seen.filter((e): e is OnlineEntry => !!e)
  return known.length ? known.some((e) => saga.missing.some((m) => m.id === e.id)) : undefined
}

// ---------------------------------------------------------------------------
// Recherche en ligne
// ---------------------------------------------------------------------------

const isFilms = (g: Group) => mediaOf(g.items[0]) === 'video' && !g.items.some(isTv)

/** Un film seul, premier de sa saga, n'ouvre pas une carte de plus ; les autres en ont déjà une. */
const worthAsking = (g: Group) => {
  const numbers = g.items.flatMap(numbersOf)
  return g.items.length > 1 || numbers.length > 1 || (numbers[0] ?? 0) > 1
}
export const filmSagasOf = (groups: Group[]) => groups.filter((g) => isFilms(g) && worthAsking(g))
export const tvShowsOf = (groups: Group[]) => groups.filter((g) => mediaOf(g.items[0]) === 'video' && g.items.some(isTv))

/** La liste des films d'une saga, ou rien si TMDB n'en connaît pas de ce nom. */
export async function fetchSaga(g: Group, now = Date.now()): Promise<OnlineList | undefined> {
  const name = seriesNameOf(g.items)
  const sameName = (s?: TmdbSaga) => !!s && sameSeries(sagaName(s.name), name)
  const ids = g.items.flatMap((c) => /^movie:(\d+)$/.exec(c.tmdbId ?? '')?.[1] ?? []).map(Number)
  let saga = ids.length ? await tmdbSagaOfMovie(ids[0]) : undefined
  // Série que tu as nommée toi-même (« Marvel ») : la saga TMDB d'un de ses films n'en est qu'une partie.
  if (!sameName(saga)) saga = await searchTmdbSaga(name)
  if (!saga || !sameName(saga)) return undefined
  const entries = saga.parts
    .filter((p) => !!p.date && p.date <= today(now))
    .map((p) => ({
      id: String(p.id),
      title: p.title,
      ...(p.originalTitle && normalizeText(p.originalTitle) !== normalizeText(p.title) ? { alt: [p.originalTitle] } : {}),
      ...(p.year ? { year: p.year } : {}),
      ...(p.posterUrl ? { coverUrl: p.posterUrl } : {}),
    }))
  return entries.length > 1 ? { key: g.key, media: 'video', name, entries, at: now } : undefined
}

/** Le nombre de saisons déjà diffusées d'une série TV, et la base qui l'a donné. */
export async function fetchSeasons(g: Group, now = Date.now()): Promise<{ total: number; source: 'TMDB' | 'TVmaze' } | undefined> {
  const last = (list: { number: number; date?: string | null }[]) =>
    Math.max(0, ...list.filter((x) => x.date && x.date <= today(now)).map((x) => x.number))
  const id = g.items.map((c) => /^tv:(\d+)$/.exec(c.tmdbId ?? '')?.[1]).find(Boolean)
  if (id && hasTmdbKey()) return { total: last((await tmdbShow(Number(id), 'normal')).seasons), source: 'TMDB' }
  const name = seriesNameOf(g.items)
  const show: TvmazeShow | null = await tvmazeShow(name)
  if (!show || !sameSeries(show.name, name)) return undefined
  const seasons = show._embedded?.seasons ?? []
  return { total: last(seasons.map((x) => ({ number: x.number, date: x.premiereDate }))), source: 'TVmaze' }
}

/** Ce qui vient de TMDB et approche de 6 mois est oublié : la prochaine recherche le redemande. */
export async function forgetOldSagas(now = Date.now()): Promise<void> {
  const { lists, totals, totalsFrom = {} } = settings.gapsOnline
  const old = (at: number | undefined) => !at || now - at >= REFRESH_AFTER
  const keptLists = lists.filter((l) => l.media !== 'video' || !old(l.at))
  const gone = Object.keys(totalsFrom).filter((k) => totalsFrom[k].source === 'TMDB' && old(totalsFrom[k].at))
  if (keptLists.length === lists.length && !gone.length) return
  const without = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => !gone.includes(k)))
  const next = { ...settings.gapsOnline, lists: keptLists, totals: without(totals), totalsFrom: without(totalsFrom) }
  await saveSetting('gapsOnline', JSON.parse(JSON.stringify(next)))
}
