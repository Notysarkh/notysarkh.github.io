import type { Cd } from '../db/types'
import { t } from '../i18n'
import { boxTitles, type BoxTitle } from '../lib/boxTitles'
import { wishFromEntry, type OnlineEntry, type OnlineList } from '../lib/gapsOnline'
import { mediaOf, type MediaKind } from '../lib/media'
import { boxNumbers, isTv } from '../lib/seriesKind'
import { normalizeText } from '../lib/text'
import { VIDEO_FORMAT_LABELS } from '../lib/videoFormats'
import { collectSeries, GAP_MEDIA, groupSeries, numberWish, seriesKeyOf, seriesNameOf } from './gaps'
import { enjoyCount } from './history'
import { pileOf, setPileStatus, setTitleStatus, titleStatusOf } from './pile'
import { byTitle, entryOf, ownedIn, stillValid } from './sagas'
import type { SeriesGroup } from './seriesInfo'
import { settings } from './settings'
import type { SeriesInfo, TitleInfo } from './titleDb'
import { titleName } from './titleName'
import type { NewWish } from './wishlist'

// La page d'une saga ou d'une série (option C du 02/01/2027, étape 2) : une ligne par titre, qu'il soit seul, dans un
// coffret ou manquant. Les manques sont ceux de Mes manques : les deux écrans comptent pareil.

export interface SeriesRow {
  id: string
  number?: number
  name: string
  /** Sans son numéro. */
  title: string
  year?: number
  creator?: string
  minutes?: number
  episodes?: number
  coverUrls: string[]
  photo?: string
  /** Possédé : la fiche, et le titre du coffret s'il est dedans. */
  cd?: Cd
  box?: BoxTitle
  /** Manquant : son repère, l'envie qu'il donne, et s'il a une page (on en sait quelque chose). */
  missing?: { title: string; wish: NewWish; opens: boolean }
}

export interface SeriesPage {
  name: string
  media: MediaKind
  tv: boolean
  rows: SeriesRow[]
  owned: number
  /** Inconnu : on ne sait pas combien de titres a la série. */
  total?: number
  /** Numéros qui manquent, quand la liste des films n'est pas connue. */
  missing: number[]
}

/** Clé de la page. Nom sans lettres latines (japonais) : la clé habituelle serait vide, la même pour toutes ces séries. */
function pageKey(cd: Cd): string {
  const key = seriesKeyOf(mediaOf(cd), cd.series!)
  return key.endsWith(':') ? key + cd.series!.trim() : key
}

/** Lien vers la page de la série d'une fiche ; la fiche départage deux séries du même nom. */
export const seriesLink = (cd: Cd) => ({
  name: 'serie',
  params: { cle: pageKey(cd) },
  query: { fiche: cd.id },
})

/** Les fiches d'une série, d'après sa clé ou l'une de ses fiches. */
export function findSeries(all: Cd[], key: string, cdId?: string): SeriesGroup | undefined {
  const base = key.split('|')[0]
  const same = all.filter((c) => GAP_MEDIA.includes(mediaOf(c)) && !!c.series?.trim() && pageKey(c) === base)
  const groups = groupSeries(same).map((g) => (g.key.split('|')[0].endsWith(':') ? { ...g, key: base } : g))
  return groups.find((g) => g.items.some((c) => c.id === cdId)) ?? groups.find((g) => g.key === key) ?? groups[0]
}

interface Slot {
  cd: Cd
  box?: BoxTitle
  number?: number
}
function slotsOf(cd: Cd): Slot[] {
  const inside = boxTitles(cd)
  if (!inside.length) return [{ cd, number: (cd.seasons?.length === 1 ? cd.seasons[0] : cd.volume) || undefined }]
  const numbers = boxNumbers(cd)
  return inside.map((box, i) => ({ cd, box, number: box.season ?? (numbers.length === inside.length ? numbers[i] : undefined) }))
}

/** « 2. Le Sel et la brume » ; « Tome 56 » quand le titre ne dit rien de plus (« One Piece, tome 56 »). */
function rowName(title: string, n: number | undefined, page: { name: string; media: MediaKind; tv: boolean }): string {
  if (n === undefined) return title
  if (page.tv) return t('Saison {n}', { n })
  const rest = ` ${normalizeText(title)} `.replace(` ${normalizeText(page.name)} `, ' ').replace(/ (tome|volume|vol|t|n|film) /, ' ')
  const bare = page.media === 'livre' && (!rest.trim() || Number(rest) === n)
  return title && !bare ? `${n}. ${title}` : page.media === 'livre' ? t('Tome {n}', { n }) : t('Film {n}', { n })
}

interface Known {
  info?: SeriesInfo
  titles: Map<string, TitleInfo>
  /** Infos des titres de chaque coffret, par fiche. */
  boxes: Map<string, Map<string, TitleInfo>>
}

/** La liste des films de la saga : celle de Mes manques, sinon celle cherchée par cette page. */
function filmsOf(g: SeriesGroup, info: SeriesInfo | undefined, now: number): OnlineEntry[] {
  const list: OnlineList | undefined = settings.gapsOnline.lists.find((l) => l.key === g.key && l.media === 'video')
  const entries = list && stillValid(list.at, now) ? list.entries : info?.entries
  // Aucun de tes films reconnu : ce n'est pas la bonne liste.
  return entries && ownedIn(g.items, entries).size ? entries : []
}

export function seriesPage(g: SeriesGroup, known: Known, now = Date.now()): SeriesPage {
  const media = mediaOf(g.items[0])
  const tv = media === 'video' && g.items.some(isTv)
  const page = { name: seriesNameOf(g.items), media, tv }
  // « numero-4 » et pas « film-4 », qui est le film n° 4 de TMDB.
  const unit = tv ? 'saison' : media === 'livre' ? 'tome' : 'numero'

  const ownedRow = ({ cd, box, number }: Slot, entry?: OnlineEntry): SeriesRow => {
    const inBox = box && known.boxes.get(cd.id)?.get(box.key)
    const online = number === undefined ? undefined : known.titles.get(`${unit}-${number}`)
    // Saison seule : sa fiche ne dit ni l'année de la saison ni ses épisodes.
    const year = box || tv ? (inBox?.year ?? entry?.year ?? online?.year) : (cd.year ?? entry?.year)
    return {
      id: box ? `${cd.id}/${box.key}` : cd.id,
      number,
      name: box?.season !== undefined ? titleName(box) : rowName(box?.title ?? cd.title, number, page),
      year: year ?? (box ? undefined : cd.year),
      creator: tv ? undefined : box ? inBox?.director : cd.artist,
      minutes: tv ? undefined : box ? inBox?.durationMin : cd.durationMin,
      episodes: tv ? (inBox?.episodeCount ?? online?.episodeCount) : undefined,
      title: box?.title || (tv && number ? t('Saison {n}', { n: number }) : cd.title),
      coverUrls: box ? [inBox?.posterUrl ?? entry?.coverUrl ?? online?.posterUrl].filter((u) => !!u).map(String) : cd.coverUrls,
      photo: box ? undefined : cd.coverPhoto,
      cd,
      box,
    }
  }
  const byNumber = (a: SeriesRow, b: SeriesRow) => (a.number ?? Infinity) - (b.number ?? Infinity) || (a.year ?? 0) - (b.year ?? 0) || 0
  const slots = g.items.flatMap(slotsOf)

  const entries = media === 'video' && !tv ? filmsOf(g, known.info, now) : []
  if (entries.length) {
    const have = ownedIn(g.items, entries)
    const found = new Map(slots.map((s) => [s, s.box ? byTitle(s.box.title, entries) : entryOf(s.cd, entries)]))
    const taken = new Set([...found.values()].map((e) => e?.id))
    const rows = slots.map((s) => {
      let e = found.get(s)
      const same = s.number ? entries[s.number - 1] : undefined
      if (!e && same && have.has(same.id) && !taken.has(same.id)) e = same
      // Film que la liste ne connaît pas : son numéro n'aurait pas le même sens que les autres.
      return ownedRow({ ...s, number: e && entries.indexOf(e) + 1 }, e)
    })
    const skip = new Set(settings.gapsIgnored)
    const missing = entries.filter((e) => !have.has(e.id) && !skip.has(`${g.key}/${e.id}`))
    for (const e of missing) {
      const number = entries.indexOf(e) + 1
      const info = known.titles.get(`film-${e.id}`)
      rows.push({
        id: `film-${e.id}`,
        number,
        name: rowName(e.title, number, page),
        title: e.title,
        year: e.year,
        creator: info?.director,
        minutes: info?.durationMin,
        coverUrls: e.coverUrl ? [e.coverUrl] : [],
        missing: { title: `film-${e.id}`, wish: wishFromEntry({ media: 'video', name: page.name }, e), opens: true },
      })
    }
    return { ...page, rows: rows.sort(byNumber), owned: have.size, total: have.size + missing.length, missing: [] }
  }

  // Par numéros : mêmes règles que Mes manques, avec les saisons trouvées par cette page en plus.
  const online = settings.gapsOnline.totals
  const suggested = { ...online, [g.key]: Math.max(online[g.key] ?? 0, known.info?.total ?? 0) }
  // Ces fiches sont celles d'une seule série : leur clé y est la clé simple, même séparée d'une autre (« |tv »).
  const simple = seriesKeyOf(media, g.items[0].series!)
  const pick = (o: Record<string, number>) => (o[g.key] ? { [simple]: o[g.key] } : {})
  const gaps = collectSeries(g.items, pick(settings.seriesTotals), pick(suggested))[0]
  const rows = slots.map((s) => ownedRow(s))
  for (const n of gaps?.missing ?? []) {
    const title = `${unit}-${n}`
    const info = known.titles.get(title)
    const coverUrls = info?.coverUrls ?? (info?.posterUrl ? [info.posterUrl] : [])
    rows.push({
      id: title,
      number: n,
      name: rowName(info?.title ?? '', n, page),
      title: info?.title ?? rowName('', n, page),
      year: info?.year,
      creator: tv ? undefined : info?.director,
      episodes: info?.episodeCount,
      coverUrls,
      missing: { title, wish: { ...numberWish(gaps!, n), ...(coverUrls[0] ? { coverUrl: coverUrls[0] } : {}) }, opens: !!info?.source },
    })
  }
  const owned = gaps?.owned.length ?? slots.length
  const missing = gaps?.missing ?? []
  const total = gaps?.total || missing.length ? owned + missing.length : undefined
  return { ...page, rows: rows.sort(byNumber), owned, total, missing }
}

/** « DVD », « Dans le coffret », « Manque » : où est ce titre. */
export function rowPlace(r: SeriesRow): string {
  if (r.missing) return t('Manque')
  if (r.box) return t('Dans le coffret')
  return r.cd && mediaOf(r.cd) === 'video' ? VIDEO_FORMAT_LABELS[r.cd.videoFormat ?? 'dvd'] : ''
}

/** Vu ou lu. */
export const rowDone = (r: SeriesRow): boolean => !!r.cd && (r.box ? titleStatusOf(r.cd, r.box.key) : pileOf(r.cd)) === 'fini'

export async function toggleDone(r: SeriesRow): Promise<void> {
  if (!r.cd) return
  const done = rowDone(r)
  if (r.box) return setTitleStatus(r.cd.id, r.box.key, done ? undefined : 'fini')
  // Déjà lu ou vu dans l'historique : sans choix noté, il le redeviendrait aussitôt.
  await setPileStatus(r.cd.id, !done ? 'fini' : enjoyCount(r.cd) ? 'a_faire' : undefined)
}
