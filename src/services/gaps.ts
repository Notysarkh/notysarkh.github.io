import { seriesLabel, seriesSortKey } from '../classification/engine'
import { t } from '../i18n'
import type { Cd, CdDraft } from '../db/types'
import { byName } from '../lib/gapsOnline'
import { mediaOf, type MediaKind } from '../lib/media'
import { sameSeries } from '../lib/releases'
import { boxNumbers, isTv, splitSameName } from '../lib/seriesKind'
import { normalizeText } from '../lib/text'
import { saveSetting, settings } from './settings'
import type { NewWish } from './wishlist'

// Manques (mode Brocante, étape 4) : les numéros qui manquent dans tes séries numérotées.
// - Livres & BD / mangas : les tomes d'une série ;
// - Films : les épisodes d'une saga (Star Wars 4, 5…) et les saisons d'une série TV (coffrets compris).
// Sans autre information, l'appli voit les trous entre 1 et le plus grand numéro que tu as ; si tu indiques le
// nombre total (« 24 tomes »), elle voit aussi ceux d'après. En brocante, un objet qui complète une série est signalé.

/** Univers où les numéros de série ont un sens. */
export const GAP_MEDIA: MediaKind[] = ['livre', 'video']

export interface SeriesGaps {
  /** Clé stable : « livre:asterix », « video:star wars ». */
  key: string
  media: MediaKind
  name: string
  /** Auteur ou réalisateur le plus fréquent. */
  creator?: string
  /** Numéros possédés (tomes, épisodes, saisons). */
  owned: number[]
  /** Nombre total indiqué par toi, ou trouvé en ligne (sinon : le plus grand numéro possédé). */
  total?: number
  /** Le total vient d'internet (bouton « Chercher en ligne »), pas de toi. */
  suggested?: boolean
  /** La base qui a donné ce total. */
  source?: string
  missing: number[]
  items: Cd[]
}

export function seriesKeyOf(media: MediaKind, series: string): string {
  return `${media}:${normalizeText(seriesSortKey(series))}`
}

type Numbered = Pick<Cd, 'volume'> & Partial<Pick<Cd, 'seasons' | 'boxSet' | 'contents' | 'genres' | 'title'>>

/** Numéros d'un objet : son tome / épisode / saison, ou les saisons ou les films de son coffret. */
export function numbersOf(cd: Numbered): number[] {
  const films = boxNumbers(cd)
  if (films.length) return films
  const out = new Set<number>()
  if (cd.volume && cd.volume > 0) out.add(cd.volume)
  for (const s of cd.seasons ?? []) if (s > 0) out.add(s)
  return [...out]
}

export const mostCommon = (values: string[]) => {
  const n = new Map<string, number>()
  for (const v of values) if (v) n.set(v, (n.get(v) ?? 0) + 1)
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
}

/** Les fiches de livres et de films réunies par série, numérotées ou non ; deux séries du même nom sont séparées. */
export function groupSeries(all: Cd[]): { key: string; items: Cd[] }[] {
  const groups = new Map<string, Cd[]>()
  for (const cd of all) {
    const media = mediaOf(cd)
    if (!GAP_MEDIA.includes(media) || !cd.series?.trim()) continue
    const key = seriesKeyOf(media, cd.series)
    const group = groups.get(key)
    if (group) group.push(cd)
    else groups.set(key, [cd])
  }
  return [...groups].flatMap(([key, items]) => splitSameName(key, items))
}

/** Le nom de série le plus courant d'un groupe. */
export const seriesNameOf = (items: Cd[]) => seriesLabel(mostCommon(items.map((c) => c.series ?? '')) ?? items[0].series!)

/** Toutes les séries numérotées de la collection, avec leurs manques. */
export function collectSeries(
  all: Cd[],
  totals: Record<string, number> = settings.seriesTotals,
  suggested: Record<string, number> = settings.gapsOnline.totals,
): SeriesGaps[] {
  const out: SeriesGaps[] = []
  for (const { key, items } of groupSeries(all)) {
    const owned = [...new Set(items.flatMap(numbersOf))].sort((a, b) => a - b)
    if (!owned.length) continue
    // Ton total l'emporte toujours sur celui trouvé en ligne.
    const isSuggested = !totals[key] && !!suggested[key]
    const total = totals[key] ?? suggested[key]
    const last = Math.max(total ?? 0, owned[owned.length - 1])
    const missing: number[] = []
    for (let n = 1; n <= last; n++) if (!owned.includes(n)) missing.push(n)
    out.push({
      key,
      media: mediaOf(items[0]),
      name: seriesNameOf(items),
      creator: mostCommon(items.map((c) => c.artist).filter((a) => !/inconnu|divers/i.test(a))),
      owned,
      ...(total ? { total } : {}),
      ...(isSuggested ? { suggested: true } : {}),
      missing,
      items,
    })
  }
  return out.sort((a, b) => b.missing.length - a.missing.length || byName.compare(a.name, b.name))
}

export interface ItemGap {
  series: SeriesGaps
  /** Les numéros de l'objet vu (tome, épisode, saisons d'un coffret). */
  numbers: number[]
  /** Il complète la série (au moins un de ses numéros te manque, ou va au-delà de ce que tu as). */
  completes: boolean
}

/** De deux séries du même nom, celle de cet objet : film ou série TV, romans ou bande dessinée. */
function sameKind(s: SeriesGaps, draft: Partial<CdDraft>, media: MediaKind): boolean {
  if (media === 'video') return s.items.some(isTv) === isTv(draft)
  const drawn = (c: Partial<CdDraft>) => !!c.bookKind && c.bookKind !== 'livre'
  return s.items.some(drawn) === drawn(draft)
}

/** Un objet vu en brocante appartient-il à une de tes séries ? Et la complète-t-il ? */
export function gapForItem(
  all: Cd[],
  draft: Pick<CdDraft, 'series' | 'volume'> & Partial<Pick<CdDraft, 'seasons' | 'boxSet' | 'contents' | 'genres' | 'title' | 'bookKind'>>,
  media: MediaKind | undefined,
): ItemGap | undefined {
  if (!media || !GAP_MEDIA.includes(media) || !draft.series?.trim()) return undefined
  const key = seriesKeyOf(media, draft.series)
  const list = collectSeries(all)
  // Même série, même si les noms diffèrent un peu (« Une aventure d'Astérix » à la BnF, « Astérix » sur ta fiche),
  // mais pas une série dérivée (« XIII Mystery » n'est pas « XIII »).
  const name = seriesLabel(draft.series)
  const base = (k: string) => k.split('|')[0]
  const same = list.filter((s) => base(s.key) === key)
  const near = same.length ? same : list.filter((s) => s.media === media && sameSeries(s.name, name))
  const series = near.length > 1 ? (near.find((s) => sameKind(s, draft, media)) ?? near[0]) : near[0]
  if (!series) return undefined
  const numbers = numbersOf(draft)
  return { series, numbers, completes: numbers.some((n) => !series.owned.includes(n)) }
}

/** Le nombre total d'une série (vide = inconnu). */
export async function setSeriesTotal(key: string, total: number | undefined): Promise<void> {
  const totals = { ...settings.seriesTotals }
  if (total && total > 0) totals[key] = Math.round(total)
  else delete totals[key]
  await saveSetting('seriesTotals', totals)
}

/** « tomes », « saisons » ou « films » selon la série. */
export function unitsOf(s: Pick<SeriesGaps, 'media' | 'items'>): { one: string; many: string } {
  if (s.media === 'livre') return { one: t('tome'), many: t('tomes') }
  const tv = s.items.some(isTv)
  return tv ? { one: t('saison'), many: t('saisons') } : { one: t('film'), many: t('films') }
}

/** L'envie d'un numéro qui manque : « Astérix, tome 4 ». */
export const numberWish = (s: Pick<SeriesGaps, 'media' | 'items' | 'name' | 'creator'>, n: number): NewWish => ({
  media: s.media,
  title: `${s.name}, ${unitsOf(s).one} ${n}`,
  series: s.name,
  volume: n,
  ...(s.media === 'livre' && s.creator ? { creator: s.creator } : {}),
})
