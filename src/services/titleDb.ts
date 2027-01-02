import Dexie, { type EntityTable } from 'dexie'
import type { OnlineEntry } from '../lib/gapsOnline'

// Infos trouvées en ligne pour chaque film ou saison d'un coffret. Base à part, comme les vignettes : elles se
// retrouvent en ligne, n'alourdissent ni la collection ni la sauvegarde, et l'effacer ne touche à rien d'autre.

export interface Episode {
  number: number
  title: string
  minutes?: number
  synopsis?: string
}

export interface TitleInfo {
  /** « identifiant de la fiche/repère du titre ». */
  id: string
  /** Ce qui a été cherché : titre, série ou pays changé, la réponse ne vaut plus. */
  query: string
  at: number
  /** Cherché avec la clé TMDB. */
  withKey: boolean
  /** Absent : rien trouvé. */
  source?: 'TMDB' | 'TVmaze' | 'Wikidata' | 'BnF'
  /** Titre d'une série que tu n'as pas (tome, film) : son nom. */
  title?: string
  /** Livre : ses couvertures possibles. */
  coverUrls?: string[]
  /** Série sur TMDB (pour lire les épisodes à l'ouverture de la saison). */
  showId?: number
  year?: number
  director?: string
  durationMin?: number
  posterUrl?: string
  synopsis?: string
  actors?: string[]
  genres?: string[]
  episodeCount?: number
  episodes?: Episode[]
}

/** Ce qu'on sait d'une série entière, pour sa page (services/seriesInfo.ts). */
export interface SeriesInfo {
  /** Clé de la série (« video:harry potter »). */
  key: string
  query: string
  at: number
  withKey: boolean
  /** Saga : ses films déjà sortis, dans l'ordre. */
  entries?: OnlineEntry[]
  /** Série TV : saisons déjà diffusées. */
  total?: number
  /** Livres : les tomes manquants déjà cherchés, trouvés ou non. */
  looked?: number[]
}

export const titleDb = new Dexie('mediamwa-titres') as Dexie & {
  infos: EntityTable<TitleInfo, 'id'>
  series: EntityTable<SeriesInfo, 'key'>
}
titleDb.version(1).stores({ infos: 'id, at' })
titleDb.version(2).stores({ infos: 'id, at', series: 'key, at' })
