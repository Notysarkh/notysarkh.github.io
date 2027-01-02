import type { Cd } from '../db/types'
import { boxTitles } from './boxTitles'
import { hasStore } from './digital'
import { boxFilms, filmsOfTitles, idOf, isFilmBox, matchItem, names, plain, seasonsOfItem, showName, type JellyfinItem } from './jellyfin'
import { mediaOf, type MediaKind } from './media'
import { isTv } from './seriesKind'
import { normalizeText, similarity } from './text'

// Ma collection et la bibliothèque Jellyfin, côte à côte (option B du 02/01/2027, étape 1). Rien n'est écrit ici.
// Au moindre doute, la question est posée : un film marqué à tort « chez moi » ferait chercher pour rien le soir venu.

/** Le nom du service noté sur une fiche (« En numérique »). */
export const JELLYFIN = 'Jellyfin'

/** Une fiche dont seule une partie est sur Jellyfin : films d'un coffret, saisons d'une série, tomes d'une intégrale. */
export interface Part {
  found: number
  total: number
  what: 'films' | 'saisons' | 'tomes'
}

export interface Comparison {
  both: Cd[]
  /** Même titre, mais l'année ou l'artiste ne va pas : à la personne de dire si c'est le même. */
  doubt: { cd: Cd; candidates: JellyfinItem[] }[]
  mineOnly: { cd: Cd; part?: Part }[]
  /** Chaque fiche et ce qu'elle est sur le serveur ; `title` : ce film du coffret (repère de lib/boxTitles.ts). */
  links: { cd: Cd; item: JellyfinItem; title?: string }[]
  /** `seasons` : les saisons que je n'ai pas (série). */
  serverOnly: { item: JellyfinItem; seasons?: number[] }[]
}

/** Les saisons qui ont un fichier, par série. Les épisodes spéciaux (saison 0) ne comptent pas. */
function seasonsBySeries(seasons: readonly JellyfinItem[]): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>()
  for (const s of seasons) {
    if (!s.SeriesId || !s.IndexNumber || s.LocationType === 'Virtual') continue
    const mine = out.get(s.SeriesId) ?? new Set<number>()
    out.set(s.SeriesId, mine.add(s.IndexNumber))
  }
  return out
}

const near = (a?: number | null, b?: number | null) => !a || !b || Math.abs(a - b) <= 1
const gap = (cd: Cd, i: JellyfinItem) => Math.abs((i.ProductionYear ?? 9999) - (cd.year ?? 0))

/** Du même titre, sans certitude. Un numéro TMDB ou MusicBrainz différent veut dire une autre œuvre : pas de question. */
function lookalikes(cd: Cd, items: readonly JellyfinItem[]): JellyfinItem[] {
  const title = plain(cd.title)
  const same = title ? items.filter((i) => names(i).includes(title)) : []
  if (mediaOf(cd) === 'cd') {
    const unknown = /inconnu|^divers|various|^compilation/i
    return same.filter((i) => {
      const group = idOf(i, 'MusicBrainzReleaseGroup')
      if (cd.mbReleaseGroupId && group && group !== cd.mbReleaseGroupId.toLowerCase()) return false
      const artist = i.AlbumArtist ?? ''
      return !artist || unknown.test(artist) || unknown.test(cd.artist) || similarity(artist, cd.artist) >= 0.7
    })
  }
  const show = isTv(cd)
  const [, kind, id] = /^(movie|tv):(\d+)$/.exec(cd.tmdbId ?? '') ?? []
  return same.filter((i) => {
    if (i.Type === 'BoxSet' || (show && i.Type !== 'Series') || (kind === 'movie' && i.Type !== 'Movie')) return false
    const theirs = idOf(i, 'Tmdb')
    return !(id && theirs && (kind === 'tv') === (i.Type === 'Series') && theirs !== id)
  })
}

/** Une seule œuvre en deux exemplaires (4K et Blu-ray, CD et réédition) : même type, même année, à un an près. */
function sameWork(cd: Cd, list: JellyfinItem[]): boolean {
  const [first] = list
  if (mediaOf(cd) === 'cd') return list.every((i) => i.AlbumArtist && normalizeText(i.AlbumArtist) === normalizeText(cd.artist))
  return list.every((i) => i.Type === first.Type && near(i.ProductionYear, first.ProductionYear) && near(i.ProductionYear, cd.year))
}

const lastWord = (name: string) => name.slice(name.lastIndexOf(' ') + 1)

/**
 * Pour une fiche, les seuls éléments qui peuvent être elle : un de ses numéros, ou un nom qui finit par le même mot
 * (matchItem compare des noms entiers ou des fins de nom). Sans ce tri, 2 000 fiches et 3 000 films figent l'écran.
 */
function shortlist(items: readonly JellyfinItem[]): (cd: Cd) => JellyfinItem[] {
  const index = new Map<string, JellyfinItem[]>()
  const add = (key: string, i: JellyfinItem) => {
    const list = index.get(key)
    if (list) list.push(i)
    else index.set(key, [i])
  }
  for (const i of items) {
    for (const word of new Set(names(i).map(lastWord))) add(word, i)
    for (const id of Object.values(i.ProviderIds ?? {})) if (id) add(`#${id.toLowerCase()}`, i)
  }
  return (cd) => {
    const words = [cd.title, cd.series ?? ''].flatMap((n) => [plain(n), showName(n)]).map(lastWord)
    const ids = [cd.tmdbId?.split(':')[1], cd.imdbId, cd.mbReleaseGroupId, cd.mbReleaseId]
      .filter(Boolean)
      .map((id) => `#${id!.toLowerCase()}`)
    return [...new Set([...words, ...ids].flatMap((key) => index.get(key) ?? []))]
  }
}

/** `choices` : réponses aux questions, le numéro Jellyfin retenu par fiche. */
export function compareWithJellyfin(
  cds: readonly Cd[],
  items: readonly JellyfinItem[],
  seasons: readonly JellyfinItem[] = [],
  choices: Readonly<Record<string, string>> = {},
): Comparison {
  const out: Comparison = { both: [], doubt: [], mineOnly: [], links: [], serverOnly: [] }
  const onServer = seasonsBySeries(seasons)
  const closeTo = shortlist(items)
  const movies = items.filter((i) => i.Type === 'Movie')
  /** Ce que j'ai déjà. Série : ses saisons, ou « toutes » si ma fiche ne les dit pas. */
  const used = new Set<string>()
  const mySeasons = new Map<string, Set<number>>()

  /** `sure` : faux quand on ne sait plus lequel de plusieurs films du même titre est le bon. */
  function use(cd: Cd, i: JellyfinItem, sure = true): Part | undefined {
    if (sure) out.links.push({ cd, item: i })
    const there = onServer.get(i.Id)
    const wanted = seasonsOfItem(cd).filter((n) => n > 0)
    if (i.Type !== 'Series' || !there || !wanted.length) {
      used.add(i.Id)
      return undefined
    }
    const found = wanted.filter((n) => there.has(n))
    const mine = mySeasons.get(i.Id) ?? new Set<number>()
    for (const n of found) mine.add(n)
    mySeasons.set(i.Id, mine)
    return found.length < wanted.length ? { found: found.length, total: wanted.length, what: 'saisons' } : undefined
  }
  function place(cd: Cd, part: Part | undefined) {
    if (part) out.mineOnly.push(part.found ? { cd, part } : { cd })
    else out.both.push(cd)
  }

  for (const cd of cds) {
    if (isFilmBox(cd)) {
      const titles = filmsOfTitles(cd, movies)
      const found = titles.filter((t) => t.length)
      for (const i of found.flat()) used.add(i.Id)
      if (found.length) {
        // (filmsOfTitles et boxTitles sautent les mêmes lignes vides)
        const keys = boxTitles(cd)
        titles.forEach((list, n) => list.forEach((item) => out.links.push({ cd, item, title: keys[n].key })))
        place(cd, found.length < titles.length ? { found: found.length, total: titles.length, what: 'films' } : undefined)
        continue
      }
      const { films, collection } = boxFilms(cd, items)
      if (films.length >= Math.max(2, titles.length)) {
        for (const i of films) used.add(i.Id)
        out.both.push(cd)
        continue
      }
      // Une collection de ce nom, sans savoir lesquels de ses films sont là.
      if (collection) {
        if (hasStore(cd.digital, JELLYFIN)) out.both.push(cd)
        else out.doubt.push({ cd, candidates: [collection] })
        continue
      }
    }
    const few = closeTo(cd)
    const item = matchItem(cd, few)
    if (item) {
      place(cd, use(cd, item))
      continue
    }
    const close = lookalikes(cd, few)
    if (close.length && sameWork(cd, close)) {
      const parts = close.map((i) => use(cd, i))
      place(cd, parts.every(Boolean) ? parts[0] : undefined)
      continue
    }
    if (!close.length) {
      out.mineOnly.push({ cd })
      continue
    }
    const closest = [...close].sort((a, b) => gap(cd, a) - gap(cd, b))
    // Déjà marquée : la question a eu sa réponse.
    if (hasStore(cd.digital, JELLYFIN)) {
      use(cd, closest[0], closest.length === 1)
      out.both.push(cd)
      continue
    }
    out.doubt.push({ cd, candidates: closest })
  }
  // Un film reconnu sur une autre de mes fiches ne peut pas être aussi celle-ci : la question ne se pose plus.
  const settled = new Set(used)
  const doubts = out.doubt
  out.doubt = []
  for (const { cd, candidates } of doubts) {
    const left = candidates.filter((i) => !settled.has(i.Id))
    if (left.length) out.doubt.push({ cd, candidates: left })
    else out.mineOnly.push({ cd })
    const chosen = left.find((i) => i.Id === choices[cd.id])
    if (chosen) use(cd, chosen)
  }

  for (const item of items) {
    if (used.has(item.Id) || item.Type === 'BoxSet' || !names(item).length) continue
    const there = [...(onServer.get(item.Id) ?? [])].sort((a, b) => a - b)
    const mine = mySeasons.get(item.Id)
    const missing = mine ? there.filter((n) => !mine.has(n)) : there
    if (mine && !missing.length) continue
    out.serverOnly.push(missing.length ? { item, seasons: missing } : { item })
  }
  return out
}

/** Les univers que Jellyfin sait ranger comme MediaMwa. Livres et BD : lib/jellyfinBooks.ts. */
export const COMPARED: readonly MediaKind[] = ['video', 'cd', 'livre']
