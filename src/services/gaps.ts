import { seriesLabel, seriesSortKey } from '../classification/engine'
import { t } from '../i18n'
import type { Cd, CdDraft } from '../db/types'
import { byName } from '../lib/gapsOnline'
import { mediaOf, type MediaKind } from '../lib/media'
import { normalizeText } from '../lib/text'
import { saveSetting, settings } from './settings'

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
  /** Le total vient de Wikidata (bouton « Chercher en ligne »), pas de toi. */
  suggested?: boolean
  missing: number[]
  items: Cd[]
}

export function seriesKeyOf(media: MediaKind, series: string): string {
  return `${media}:${normalizeText(seriesSortKey(series))}`
}

/** Numéros d'un objet : son tome / épisode / saison, ou les saisons de son coffret. */
export function numbersOf(cd: Pick<Cd, 'volume' | 'seasons'>): number[] {
  const out = new Set<number>()
  if (cd.volume && cd.volume > 0) out.add(cd.volume)
  for (const s of cd.seasons ?? []) if (s > 0) out.add(s)
  return [...out]
}

const mostCommon = (values: string[]) => {
  const n = new Map<string, number>()
  for (const v of values) if (v) n.set(v, (n.get(v) ?? 0) + 1)
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
}

/** Toutes les séries numérotées de la collection, avec leurs manques. */
export function collectSeries(
  all: Cd[],
  totals: Record<string, number> = settings.seriesTotals,
  suggested: Record<string, number> = settings.gapsOnline.totals,
): SeriesGaps[] {
  const groups = new Map<string, Cd[]>()
  for (const cd of all) {
    const media = mediaOf(cd)
    if (!GAP_MEDIA.includes(media) || !cd.series?.trim()) continue
    const key = seriesKeyOf(media, cd.series)
    const group = groups.get(key)
    if (group) group.push(cd)
    else groups.set(key, [cd])
  }
  const out: SeriesGaps[] = []
  for (const [key, items] of groups) {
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
      name: seriesLabel(mostCommon(items.map((c) => c.series ?? '')) ?? items[0].series!),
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

/** Un objet vu en brocante appartient-il à une de tes séries ? Et la complète-t-il ? */
export function gapForItem(
  all: Cd[],
  draft: Pick<CdDraft, 'series' | 'volume' | 'seasons'>,
  media: MediaKind | undefined,
): ItemGap | undefined {
  if (!media || !GAP_MEDIA.includes(media) || !draft.series?.trim()) return undefined
  const key = seriesKeyOf(media, draft.series)
  const list = collectSeries(all)
  // Même série, même si les noms diffèrent un peu (« Une aventure d'Astérix » à la BnF, « Astérix » sur ta fiche).
  const words = (k: string) => ` ${k.split(':')[1] ?? ''} `
  const series =
    list.find((s) => s.key === key) ??
    list.find((s) => {
      if (s.media !== media) return false
      const a = words(key)
      const b = words(s.key)
      return Math.min(a.trim().length, b.trim().length) >= 4 && (a.includes(b) || b.includes(a))
    })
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
  const tv = s.items.some((c) => c.genres.includes('Série TV') || c.seasons?.length)
  return tv ? { one: t('saison'), many: t('saisons') } : { one: t('film'), many: t('films') }
}
