import Dexie, { type EntityTable } from 'dexie'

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
  source?: 'TMDB' | 'TVmaze' | 'Wikidata'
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

export const titleDb = new Dexie('mediamwa-titres') as Dexie & { infos: EntityTable<TitleInfo, 'id'> }
titleDb.version(1).stores({ infos: 'id, at' })
