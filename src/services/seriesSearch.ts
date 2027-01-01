import type { Candidate, Cd, CdDraft } from '../db/types'
import { mediaOf } from '../lib/media'
import { normalizeText } from '../lib/text'
import { bnfBooks, bnfRecords, cql } from './books'
import { sameSeries } from '../lib/releases'
import { filmCandidate, seasonCandidate } from './films'
import { numbersOf, seriesKeyOf } from './gaps'
import { sagaName, tmdbSagasFor, tmdbShowsFor } from './tmdb'

// Une série entière depuis une recherche par titre (01/01/2027, retour d'un testeur) : les tomes trouvés sont réunis
// par série et par auteur (« The Witcher » est une suite de romans ET des comics), un seul résultat par tome.

export interface FoundSeries {
  key: string
  name: string
  creator: string
  /** Série TV : ses volumes sont des saisons. */
  tv?: true
  /** Un résultat par tome (ou par film, ou par saison), dans l'ordre. */
  volumes: Candidate[]
}

/** Nom de famille de l'auteur principal : les bases n'écrivent pas toutes le prénom pareil. */
const lastName = (c: Candidate) => (/inconnu/i.test(c.draft.artist) ? '' : c.draft.artistSort.split(',')[0].trim())

/** À tome égal : une édition avec code-barres, puis le titre le plus court (pas « édition collector »). */
const rank = (c: Candidate) => (c.draft.barcode ? 0 : 1000) + c.draft.title.length

/** Les séries de livres dont au moins deux tomes sont dans ces résultats, la plus fournie d'abord. */
export function seriesIn(results: Candidate[]): FoundSeries[] {
  const groups = new Map<string, { name: string; creator: string; byNumber: Map<number, Candidate> }>()
  for (const c of results) {
    const { series, volume } = c.draft
    if (mediaOf(c.draft) !== 'livre' || !series || !volume) continue
    const key = `${seriesKeyOf('livre', series)}|${normalizeText(lastName(c))}`
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { name: series, creator: c.draft.artist, byNumber: new Map() }))
    const best = g.byNumber.get(volume)
    if (!best || rank(c) < rank(best)) g.byNumber.set(volume, c)
  }
  return [...groups]
    .filter(([, g]) => g.byNumber.size > 1)
    .map(([key, g]) => ({
      key,
      name: g.name,
      creator: g.creator,
      volumes: [...g.byNumber].sort(([a], [b]) => a - b).map(([, c]) => c),
    }))
    .sort((a, b) => b.volumes.length - a.volumes.length)
}

/** Les sagas de films de cette recherche (TMDB, avec la clé), dans l'ordre de sortie. */
export async function filmSagas(query: string, results: Candidate[]): Promise<FoundSeries[]> {
  const movies = results.flatMap((c) => /^movie:(\d+)$/.exec(c.draft.tmdbId ?? '')?.[1] ?? []).map(Number)
  const sagas = await tmdbSagasFor(query, movies)
  return sagas.map((s) => {
    const name = sagaName(s.name)
    const volumes = s.parts.map(filmCandidate).map((c) => ({ ...c, draft: { ...c.draft, series: name } }))
    return { key: `tmdb:${s.id}`, name, creator: '', volumes }
  })
}

/** Les séries TV de cette recherche (TMDB, avec la clé), une ligne par saison. */
export async function tvSeries(query: string, results: Candidate[]): Promise<FoundSeries[]> {
  const shows = results.flatMap((c) => {
    const id = /^tv:(\d+)$/.exec(c.draft.tmdbId ?? '')?.[1]
    return id ? [{ id: Number(id), title: c.draft.title }] : []
  })
  return (await tmdbShowsFor(query, shows)).map((s) => ({
    key: `tmdb:tv:${s.id}`,
    name: s.name,
    creator: s.creator ?? '',
    tv: true as const,
    volumes: s.seasons.map((x) => seasonCandidate(s, x)),
  }))
}

/** Cette saison est-elle dans la collection, seule ou dans un coffret, quel que soit le titre de la fiche ? */
export function ownsSeason(all: readonly Cd[], d: Pick<CdDraft, 'series' | 'volume'>): boolean {
  return all.some(
    (c) =>
      mediaOf(c) === 'video' &&
      !!c.series &&
      (c.genres.includes('Série TV') || !!c.seasons?.length) &&
      numbersOf(c).includes(d.volume!) &&
      sameSeries(c.series, d.series!),
  )
}

const PAGE = 100
/** One Piece a 262 notices pour 114 tomes (mesuré le 01/01/2027, 5 s pour 100 notices). */
const MAX_PAGES = 4

/**
 * Les autres tomes d'une série, à la BnF : la recherche par titre s'arrête à 30 notices. `onFound` reçoit la série
 * complétée après chaque page ; `stop` dit que l'écran n'en veut plus.
 */
export async function completeSeries(s: FoundSeries, onFound: (s: FoundSeries) => void, stop: () => boolean): Promise<void> {
  const author = lastName(s.volumes[0])
  const query = `bib.title all ${cql(s.name)}${author ? ` and bib.author all ${cql(author)}` : ''} and bib.doctype any "a"`
  let current = s
  for (let page = 0; page < MAX_PAGES && !stop(); page++) {
    const records = await bnfRecords(query, PAGE, 'high', page * PAGE + 1)
    if (stop()) return
    // Les tomes déjà affichés restent les mêmes : seuls les numéros qui manquent sont ajoutés.
    const known = new Set(current.volumes.map((c) => c.draft.volume))
    const more = seriesIn([...s.volumes, ...bnfBooks(records)]).find((x) => x.key === s.key)?.volumes ?? []
    const volumes = [...current.volumes, ...more.filter((c) => !known.has(c.draft.volume))]
    if (volumes.length > current.volumes.length) {
      current = { ...current, volumes: volumes.sort((a, b) => a.draft.volume! - b.draft.volume!) }
      onFound(current)
    }
    if (records.length < PAGE) return
  }
}
