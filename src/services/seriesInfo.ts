import type { Cd } from '../db/types'
import { isTv } from '../lib/seriesKind'
import { mediaOf } from '../lib/media'
import { normalizeText } from '../lib/text'
import { ERASE_AFTER, REFRESH_AFTER } from '../lib/tmdbAge'
import { all, bnfByEan, bnfRecords, bookDraftFromBnf, cql, first, isIsbn, isPrintedText, type BnfRecord } from './books'
import { seriesKeyOf, seriesNameOf } from './gaps'
import { fetchSaga } from './sagas'
import { settings } from './settings'
import { titleDb, type SeriesInfo, type TitleInfo } from './titleDb'
import { clean, findSeason, findShow, movieFacts, type Found } from './titleInfo'
import { hasTmdbKey, tmdbSeason } from './tmdb'
import { plainText } from './tvmaze'

// La page d'une saga ou d'une série (étape 2 du 02/01/2027) : ce que les bases savent de ses titres, surtout de ceux
// qui manquent. Même base à part et mêmes durées que les titres d'un coffret (services/titleInfo.ts).
// - Saga : la liste des films de TMDB (clé). - Série TV : ses saisons, TMDB ou TVmaze (sans clé).
// - Livres et BD : titre, année, couverture et résumé des tomes qui manquent, à la BnF (sans clé).

const RETRY_NOTHING = 30 * 86_400_000

export interface SeriesGroup {
  key: string
  items: Cd[]
}

/** Repère d'un titre de la série : « film-120 », « saison-4 », « tome-4 ». */
export const missingId = (key: string, title: string) => `serie:${key}/${title}`

const queryOf = (g: SeriesGroup) => JSON.stringify([seriesNameOf(g.items), settings.country, settings.language])

/** Ce qui est gardé d'une série, s'il vaut encore. */
export async function seriesInfo(g: SeriesGroup, now = Date.now()): Promise<SeriesInfo | undefined> {
  const info = await titleDb.series.get(g.key)
  return info && info.query === queryOf(g) && now - info.at < ERASE_AFTER ? info : undefined
}

/** Les infos gardées des titres d'une série, par repère. */
export async function seriesTitles(key: string, now = Date.now()): Promise<Map<string, TitleInfo>> {
  const prefix = missingId(key, '')
  const rows = await titleDb.infos.where('id').startsWith(prefix).toArray()
  return new Map(rows.filter((r) => now - r.at < ERASE_AFTER).map((r) => [r.id.slice(prefix.length), r]))
}

// --- Livres ---

const PAGE = 50
/** One Piece a 262 notices ; la BnF en envoie environ dix par seconde. */
const MAX_PAGES = 6

const lastName = (cd: Cd) => (/inconnu|divers/i.test(cd.artist) ? '' : cd.artistSort.split(',')[0].trim())
const summaryOf = (r: BnfRecord) =>
  all(r, '330', 'a')
    .map(plainText)
    .find((x) => x)

interface Volume {
  seriesId: string
  number: number
  title: string
  draft: ReturnType<typeof bookDraftFromBnf>
  summary?: string
}

/**
 * Les tomes d'une série d'après ses notices. Sous un même nom, la BnF range plusieurs numérotations (mesuré le
 * 02/01/2027 : les mangas « One Piece » et ses livres d'images, les romans « Largo Winch » et la BD). Ne comptent que
 * celles où l'un de tes tomes se retrouve au même numéro : même code-barres, même notice ou même titre. Sinon, rien.
 */
export function volumesIn(records: BnfRecord[], mine: Cd[]): Map<number, Found> {
  const books = records
    .filter((r) => isPrintedText(r) && r.level !== 's' && all(r, '101', 'a').includes('fre'))
    .flatMap((r): Volume[] => {
      const seriesId = first(r, '461', '0')
      const draft = bookDraftFromBnf(r)
      // Deux titres sur la notice : un recueil, numéroté autrement.
      if (!seriesId || !draft.volume || all(r, '200', 'a').length > 1) return []
      return [{ seriesId, number: draft.volume, title: normalizeText(draft.title), draft, summary: summaryOf(r) }]
    })
  /** « One Piece, tome 3 » ne distingue pas le manga du livre d'images : seuls le code et la notice le font. */
  const says = (cd: Cd) => !normalizeText(cd.title).endsWith(` tome ${cd.volume}`)
  const isMine = (b: Volume, cd: Cd) =>
    cd.volume === b.number &&
    ((!!cd.barcode && cd.barcode === b.draft.barcode) ||
      (!!cd.bnfArk && cd.bnfArk === b.draft.bnfArk) ||
      (says(cd) && normalizeText(cd.title) === b.title))
  const trusted = new Set(books.filter((b) => mine.some((cd) => isMine(b, cd))).map((b) => b.seriesId))
  const byNumber = new Map<number, Map<string, Volume[]>>()
  for (const b of books) {
    if (!trusted.has(b.seriesId)) continue
    const titles = byNumber.get(b.number) ?? new Map<string, Volume[]>()
    titles.set(b.title, [...(titles.get(b.title) ?? []), b])
    byNumber.set(b.number, titles)
  }
  const count = (n: number, title: string) => byNumber.get(n)?.get(title)?.length ?? 0
  const out = new Map<number, Found>()
  for (const [n, titles] of byNumber) {
    const [same, other] = [...titles.values()].sort((x, y) => y.length - x.length)
    // Deux titres à égalité pour un numéro : aucun n'est pris au hasard.
    if (other && other.length === same.length) continue
    // Le même titre, plus souvent sous un autre numéro : celui-ci vient d'une édition à part.
    if ([...byNumber.keys()].some((m) => count(m, same[0].title) > same.length)) continue
    const best = same.find((b) => b.summary) ?? same[0]
    out.set(n, {
      source: 'BnF',
      title: best.draft.title,
      director: same.map((b) => b.draft.artist).find((x) => !/inconnu/i.test(x)),
      // Pas d'année : la BnF donne celle d'une réédition (« Astérix le Gaulois » : 1984).
      synopsis: best.summary,
      coverUrls: [...new Set(same.flatMap((b) => b.draft.coverUrls))].slice(0, 4),
    })
  }
  return out
}

async function findVolumes(g: SeriesGroup, missing: number[], save: (found: Map<number, Found>) => Promise<void>): Promise<void> {
  const name = seriesNameOf(g.items)
  const author = g.items.map(lastName).find(Boolean)
  const query = `bib.title all ${cql(name)}${author ? ` and bib.author all ${cql(author)}` : ''} and bib.doctype any "a"`
  const records: BnfRecord[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const more = await bnfRecords(query, PAGE, 'high', page * PAGE + 1)
    records.push(...more)
    const found = volumesIn(records, g.items)
    await save(found)
    if (more.length < PAGE || missing.every((n) => found.has(n))) return
  }
}

// --- Recherche ---

const running = new Set<string>()

/** Cherche ce qui manque pour la page d'une série, à son ouverture. Une panne est ignorée : on réessaiera. */
export async function refreshSeries(g: SeriesGroup, missing: number[], now = Date.now()): Promise<void> {
  if (running.has(g.key) || navigator.onLine === false) return
  const book = mediaOf(g.items[0]) === 'livre'
  const tv = !book && g.items.some(isTv)
  const withKey = hasTmdbKey()
  if (book ? !missing.length : !tv && !withKey) return
  // Liste déjà trouvée par Mes manques.
  if (!book && !tv && settings.gapsOnline.lists.some((l) => l.key === g.key && !!l.at && now - l.at < REFRESH_AFTER)) return
  running.add(g.key)
  try {
    const known = await seriesInfo(g, now)
    const nothing = !known?.entries && !known?.total && !book
    if (
      known &&
      now - known.at < (nothing ? RETRY_NOTHING : REFRESH_AFTER) &&
      !(withKey && !known.withKey && !book) &&
      (!book || missing.every((n) => known.looked?.includes(n)))
    )
      return
    const base = { key: g.key, query: queryOf(g), at: now, withKey }
    const saveTitles = (list: [string, Found][]) =>
      titleDb.infos.bulkPut(list.map(([k, f]) => clean({ id: missingId(g.key, k), query: base.query, at: now, withKey, ...f })))
    if (book) {
      await findVolumes(g, missing, async (found) => void (await saveTitles([...found].map(([n, f]) => [`tome-${n}`, f]))))
      await titleDb.series.put({ ...base, looked: [...new Set([...(known?.looked ?? []), ...missing])] })
    } else if (tv) {
      const show = await findShow(g.items.find((c) => c.tmdbId?.startsWith('tv:')) ?? g.items[0])
      const year = new Date(now).getFullYear()
      const today = new Date(now).toISOString().slice(0, 10)
      const aired = !show
        ? []
        : 'tmdb' in show
          ? show.tmdb.seasons.filter((s) => s.number > 0 && !!s.date && s.date <= today)
          : show.tvmaze.filter((s) => s.number > 0 && !!s.year && s.year <= year && s.episodes.length > 0)
      await saveTitles(aired.map((s) => [`saison-${s.number}`, findSeason(s.number, show)]))
      await titleDb.series.put(clean({ ...base, total: aired.length ? Math.max(...aired.map((s) => s.number)) : undefined }))
    } else {
      const entries = (await fetchSaga(g, now))?.entries
      await titleDb.series.put(clean({ ...base, entries }))
    }
  } catch {
    // Source injoignable : la prochaine ouverture le refera.
  } finally {
    running.delete(g.key)
  }
}

/** Un titre manquant, à l'ouverture de sa page : les détails du film, ou les épisodes de la saison. */
export async function loadMissing(
  g: SeriesGroup,
  title: string,
  film?: { year?: number; coverUrl?: string; title: string },
): Promise<void> {
  if (navigator.onLine === false) return
  const id = missingId(g.key, title)
  const info = await titleDb.infos.get(id)
  const fresh = info && Date.now() - info.at < REFRESH_AFTER
  const movie = /^film-(\d+)$/.exec(title)?.[1]
  if (movie) {
    if (fresh || !film || !hasTmdbKey()) return
    const facts = await movieFacts(Number(movie)).catch(() => undefined)
    if (!facts) return
    const row = { id, query: queryOf(g), at: Date.now(), withKey: true, title: film.title, year: film.year, posterUrl: film.coverUrl }
    await titleDb.infos.put(clean({ ...row, ...facts }))
    return
  }
  const season = Number(/^saison-(\d+)$/.exec(title)?.[1])
  if (!season || info?.source !== 'TMDB' || !info.showId || info.episodes) return
  const s = await tmdbSeason(info.showId, season).catch(() => undefined)
  if (s) await titleDb.infos.update(id, clean({ episodes: s.episodes, ...(s.synopsis ? { synopsis: s.synopsis } : {}) }))
}

// --- Résumé d'un livre de la collection ---

const summaryId = (cd: Cd) => `${cd.id}/resume`
const summaryQuery = (cd: Cd) => JSON.stringify([cd.barcode ?? '', cd.bnfArk ?? ''])

/** Le résumé de l'éditeur : celui de cette édition, sinon celui du même tome vu sur la page de sa série. */
export async function bookSummary(cd: Cd): Promise<string | undefined> {
  const own = await titleDb.infos.get(summaryId(cd))
  if (own?.synopsis && own.query === summaryQuery(cd)) return own.synopsis
  if (!cd.series || !cd.volume) return undefined
  const same = await titleDb.infos.get(missingId(seriesKeyOf('livre', cd.series), `tome-${cd.volume}`))
  return same?.title && normalizeText(same.title) === normalizeText(cd.title) ? same.synopsis : undefined
}

export async function refreshBookSummary(cd: Cd, now = Date.now()): Promise<void> {
  const isbn = cd.barcode && isIsbn(cd.barcode) ? cd.barcode : undefined
  if ((!isbn && !cd.bnfArk) || cd.status === 'a_verifier' || navigator.onLine === false) return
  const id = summaryId(cd)
  const known = await titleDb.infos.get(id)
  const query = summaryQuery(cd)
  if (known?.query === query && now - known.at < (known.synopsis ? REFRESH_AFTER : RETRY_NOTHING)) return
  try {
    const byArk = () => bnfRecords(`bib.persistentid all ${cql(cd.bnfArk!)}`, 1, 'high')
    const records = isbn ? await bnfByEan(isbn, 'high') : await byArk()
    const synopsis = records.map(summaryOf).find(Boolean)
    await titleDb.infos.put(clean({ id, query, at: now, withKey: false, ...(synopsis ? { source: 'BnF' as const, synopsis } : {}) }))
  } catch {
    // BnF injoignable : la prochaine ouverture le refera.
  }
}
