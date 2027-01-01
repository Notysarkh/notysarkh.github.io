import type { CdDraft } from '../db/types'
import { canonicalBarcode, isValidGtin } from '../lib/barcode'
import { musicFormatFromMb, MUSIC_FORMAT_LABELS } from '../lib/musicFormats'
import { platformLabel } from '../lib/platforms'
import { VIDEO_FORMAT_LABELS } from '../lib/videoFormats'
import { frenchFirst } from '../lib/region'
import { bnfRecords, bookDraftFromBnf, cql, searchOpenLibrary } from './books'
import { filmDraftFromBnf, isVideo } from './films'
import { gameDraftFromBnf, isGame } from './games'
import { settings } from './settings'
import { t } from '../i18n'
import { coverArtUrls, discogsPageOfGroup, releasesOfGroup, searchReleaseGroups, type MbRelease } from './musicbrainz'
import { matchWish, sameCreator, type Wish } from './wishlist'

// Les éditions d'une envie qui ont un code-barres (26/12/2026), pour ouvrir une boutique droit sur le produit.
// Cherchées quand on ouvre « Acheter », gardées le temps de l'ouverture de l'appli.

export interface Edition {
  code: string
  /** Ce qui distingue l'édition : support, console ou éditeur. */
  label: string
  detail: string
  year?: number
  /** Musique : ce n'est pas un vinyle. */
  notVinyl?: boolean
  /** Ses images, de la plus sûre à la moins sûre. */
  covers?: string[]
}

export interface WishEditions {
  editions: Edition[]
  /** Page Discogs de l'album. */
  discogsPage?: string
}

const MAX = 40
/** La BnF met environ une demi-seconde par notice (mesuré le 26/12/2026), et on n'attend pas plus de 12 s. */
const BNF_MAX = 20
const join = (parts: (string | number | undefined | null)[]) => parts.filter(Boolean).join(' · ')

/** Une ligne par code-barres, la plus récente d'abord. */
function tidy(list: Edition[]): Edition[] {
  const byCode = new Map<string, Edition>()
  for (const e of list) if (!byCode.has(e.code)) byCode.set(e.code, e)
  return [...byCode.values()].sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).slice(0, MAX)
}

/** Pays d'une édition : « XE » et « XW » sont les codes MusicBrainz de l'Europe et du monde entier. */
const area = (code?: string) => (code === 'XE' ? t('Europe') : code === 'XW' ? t('Monde') : code)

export function editionOfRelease(r: MbRelease): Edition | undefined {
  const code = canonicalBarcode(r.barcode ?? '')
  if (!isValidGtin(code)) return undefined
  // Un album à télécharger a parfois un code, mais aucune boutique ne le vend en objet.
  if (r.media?.length && r.media.every((m) => /digital/i.test(m.format ?? ''))) return undefined
  const format = musicFormatFromMb(r.media) ?? 'cd'
  const year = Number(r.date?.slice(0, 4)) || undefined
  return {
    code,
    label: MUSIC_FORMAT_LABELS[format],
    detail: join([r['label-info']?.[0]?.label?.name, area(r.country), year]),
    year,
    notVinyl: !format.startsWith('vinyle'),
    covers: coverArtUrls(r.id, undefined),
  }
}

export function editionOfDraft(draft: CdDraft): Edition | undefined {
  const code = canonicalBarcode(draft.barcode ?? '')
  if (!isValidGtin(code)) return undefined
  // Une boutique vend une édition : son année, pas celle de l'œuvre.
  const year = draft.releaseYear ?? draft.year
  const kind =
    draft.media === 'jeu'
      ? draft.platform && platformLabel(draft.platform)
      : draft.media === 'video'
        ? draft.videoFormat && VIDEO_FORMAT_LABELS[draft.videoFormat]
        : draft.label
  return {
    code,
    label: kind || draft.title,
    detail: join([kind && draft.title, draft.media !== 'livre' && draft.label ? draft.label : undefined, year]),
    year,
    covers: draft.coverUrls,
  }
}

async function musicEditions(w: Wish): Promise<WishEditions> {
  const same = (g: { id: string; title: string; 'artist-credit'?: { name: string }[] }) =>
    matchWish({ media: 'cd', title: g.title, artist: g['artist-credit']?.[0]?.name ?? '' }, [w])
  const id = w.mbReleaseGroupId ?? (await searchReleaseGroups(w.creator ?? '', w.title)).find(same)?.id
  if (!id) return { editions: [] }
  const [releases, page] = await Promise.allSettled([releasesOfGroup(id), discogsPageOfGroup(id)])
  if (releases.status === 'rejected') throw releases.reason
  // Un même code se vend dans plusieurs pays : on montre l'édition d'ici, sinon l'européenne.
  const near = (r: MbRelease) => (r.country === settings.country ? 0 : r.country === 'XE' ? 1 : 2)
  const sorted = [...releases.value].sort((a, b) => near(a) - near(b))
  return {
    editions: tidy(sorted.map(editionOfRelease).filter((e) => !!e)),
    discogsPage: page.status === 'fulfilled' ? page.value : undefined,
  }
}

/**
 * Livres : la BnF ; hors de France, Open Library. Jamais Google Books : ses résultats ne doivent pas être triés.
 * Les livres parus depuis 2007 seulement : avant, pas d'ISBN à 13 chiffres, et ils ne sont plus vendus neufs.
 */
async function bookEditions(w: Wish): Promise<CdDraft[]> {
  if (!frenchFirst(settings.country)) return (await searchOpenLibrary(w.title, w.creator ?? '')).map((c) => c.draft)
  const author = w.creator ? ` and bib.author all ${cql(w.creator)}` : ''
  const records = await bnfRecords(
    `bib.title all ${cql(w.title)}${author} and bib.doctype any "a" and bib.publicationdate > "2006"`,
    50,
    'high',
  )
  return records.map((r) => bookDraftFromBnf(r))
}

async function filmEditions(w: Wish): Promise<CdDraft[]> {
  const records = await bnfRecords(`bib.title all ${cql(w.title)} and bib.doctype any "h"`, BNF_MAX, 'high')
  return records.filter(isVideo).map((r) => filmDraftFromBnf(r))
}

/** Tout sauf les livres (guides, artbooks) : les jeux récents n'ont pas encore de type dans le catalogue. */
async function gameEditions(w: Wish): Promise<CdDraft[]> {
  const records = await bnfRecords(`bib.title all ${cql(w.title)} not bib.doctype any "a"`, BNF_MAX, 'high')
  return records.filter(isGame).map((r) => gameDraftFromBnf(r))
}

async function catalogueEditions(w: Wish): Promise<WishEditions> {
  const found = await (w.media === 'livre' ? bookEditions(w) : w.media === 'video' ? filmEditions(w) : gameEditions(w))
  // Seulement la même œuvre : une recherche par titre ramène aussi les titres voisins, et le même tome d'une autre série
  // de ce nom (les comics « The Witcher »).
  const same = found
    .map((d) => ({ ...d, media: w.media }))
    .filter((d) => matchWish(d, [w]) && (w.media !== 'livre' || sameCreator(w.creator, d.artist)))
  return { editions: tidy(same.map(editionOfDraft).filter((e) => !!e)) }
}

const cache = new Map<string, WishEditions>()

export async function editionsOfWish(w: Wish): Promise<WishEditions> {
  // Jeux de société : aucune base gratuite ne donne le code d'une boîte par son titre. Il reste le code scanné.
  if (w.media === 'societe') return { editions: [] }
  const cacheKey = JSON.stringify([w.media, w.title, w.creator, w.platform, w.mbReleaseGroupId])
  const known = cache.get(cacheKey)
  if (known) return known
  const found = await (w.media === 'cd' ? musicEditions(w) : catalogueEditions(w))
  cache.set(cacheKey, found)
  return found
}
