import type { Candidate } from '../db/types'
import { boardCandidate, type BoardInfo } from '../lib/boardGames'
import type { Priority } from '../lib/throttle'
import { searchWikidataBoardGames } from './wikidata'

// Recherche d'un jeu de société (13/12/2026) : Wikidata (gratuit, sans clé, titres en français et en anglais), puis,
// toujours en dernier, le jeu tel que tapé ou lu sur la boîte (au cas où Wikidata ne le connaît pas).
// Ce qui est lu sur la boîte (joueurs, durée, âge, extension) l'emporte : c'est l'édition que tu as en main.

export async function searchBoardGames(
  title: string,
  publisher = '',
  info: BoardInfo = {},
  priority: Priority = 'high',
): Promise<Candidate[]> {
  if (!title.trim()) return []
  // Wikidata injoignable (hors connexion, saturé) : il reste la saisie.
  const found = await searchWikidataBoardGames(title, priority).catch(() => [] as Candidate[])
  const fromBox = Object.fromEntries(
    Object.entries({
      playersMin: info.playersMin,
      playersMax: info.playersMax,
      durationMin: info.durationMin,
      minAge: info.minAge,
      ...(info.expansionOf ? { isExpansion: true, series: info.expansionOf } : {}),
    }).filter(([, v]) => v !== undefined),
  )
  const withBox = found.map((c) => ({
    ...c,
    draft: {
      ...c.draft,
      ...fromBox,
      // Éditeur lu sur la boîte si Wikidata n'en donne pas.
      ...(publisher.trim() && c.draft.artist === 'Éditeur inconnu' ? { artist: publisher.trim(), artistSort: publisher.trim() } : {}),
    },
  }))
  return [...withBox, boardCandidate(title, publisher, info)]
}
