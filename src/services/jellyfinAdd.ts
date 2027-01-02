import type { CdDraft } from '../db/types'
import { idsForSheet, cleanName, type JellyfinItem } from '../lib/jellyfin'
import { JELLYFIN } from '../lib/jellyfinCompare'
import type { MediaKind } from '../lib/media'
import { seasonsLabel } from '../lib/seasons'
import { isTv } from '../lib/seriesKind'
import { enrichFilm, filmCandidate } from './films'
import { enrichCandidate } from './identify'
import { asDigital, mergeFound, rowsToDrafts, type ListRow } from './listImport'
import { lookupListRow } from './listLookup'
import { coverArtUrls } from './musicbrainz'
import { hasTmdbKey, searchTmdb } from './tmdb'

// Une fiche « Numérique seul » pour un film, une série ou un album qui n'est que sur Jellyfin.
// Seuls le titre, l'année, l'artiste et les numéros viennent du serveur. Le reste (affiche, genres, acteurs) est cherché
// dans les sources habituelles : Jellyfin ne dit pas d'où viennent ses textes et ses images, donc on ne les garde pas.

const SOURCE = 'Ajouté depuis ta bibliothèque Jellyfin'

/** La fiche telle que Jellyfin la connaît, avant toute recherche. */
export function rowOf(item: JellyfinItem, seasons: number[] | undefined, media: MediaKind): ListRow {
  const name = cleanName(item.Name) || cleanName(item.OriginalTitle)
  const cells = [name, item.AlbumArtist ?? '', String(item.ProductionYear ?? '')]
  const row = asDigital(rowsToDrafts([cells], { title: 0, creator: 1, year: 2 }, media)[0], JELLYFIN)
  const draft: CdDraft = { ...row.draft, title: name, ...idsForSheet(item) }
  if (item.Type === 'Series') {
    draft.genres = ['Série TV']
    draft.series = name
    if (seasons?.length) {
      draft.seasons = seasons
      // Depuis la première saison : la série. Sinon, le titre dit lesquelles.
      const whole = seasons.length > 1 && seasons[0] === 1
      draft.title = whole ? name : seasons.length === 1 ? `${name}, saison ${seasons[0]}` : `${name}, ${seasonsLabel(seasons)}`
      if (seasons.length === 1) draft.volume = seasons[0]
    }
  }
  return { ...row, draft }
}

async function lookup(row: ListRow, media: MediaKind): Promise<CdDraft | undefined> {
  const d = row.draft
  if (media === 'cd' && d.mbReleaseGroupId) {
    const coverUrls = coverArtUrls(d.mbReleaseId, d.mbReleaseGroupId)
    return (await enrichCandidate({ key: 'jellyfin', draft: { ...d, coverUrls }, enriched: false })).draft
  }
  if (media === 'video' && d.tmdbId && hasTmdbKey()) {
    // Le numéro désigne l'œuvre : la recherche ne sert qu'à lire son affiche et ses genres.
    const same = (await searchTmdb(d.series ?? d.title)).find((r) => `${r.kind}:${r.id}` === d.tmdbId)
    return enrichFilm({ ...d, ...(same ? filmCandidate(same).draft : {}) })
  }
  const title = isTv(d) && d.series ? d.series : d.title
  const found = await lookupListRow({ ...row, draft: { ...d, title, volume: undefined } }, media)
  // Trouvé par son seul titre : une autre année, un coffret ou l'autre sorte (film, série) veut dire une autre œuvre.
  if (!found || found.boxSet || (media === 'video' && isTv(found) !== isTv(d))) return undefined
  return media === 'video' && found.year && d.year && Math.abs(found.year - d.year) > 1 ? undefined : found
}

/** La fiche complétée en ligne ; introuvable, elle est ajoutée quand même et « À remplir » s'en occupera. */
export async function draftFromJellyfin(item: JellyfinItem, seasons: number[] | undefined, media: MediaKind): Promise<CdDraft> {
  const row = rowOf(item, seasons, media)
  const mine = row.draft
  const found = navigator.onLine ? await lookup(row, media).catch(() => undefined) : undefined
  const merged = found ? mergeFound({ ...mine, genres: [] }, found) : mine
  const draft: CdDraft = {
    ...merged,
    ...idsForSheet(item),
    genres: [...new Set([...mine.genres, ...merged.genres])],
    ...(mine.seasons ? { seasons: mine.seasons } : {}),
    status: 'identifie',
    confidence: 80,
    confidenceReasons: [SOURCE],
  }
  // Le code-barres du DVD trouvé n'est pas à moi.
  delete draft.barcode
  return draft
}
