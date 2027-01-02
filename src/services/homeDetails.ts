import type { Cd } from '../db/types'
import { matchItem, seasonsOfItem } from '../lib/jellyfin'
import { compareBooks } from '../lib/jellyfinBooks'
import { mediaOf } from '../lib/media'
import { homeItems, jellyfinAvailable, posterOf, seasonWithText, sendPlayed, takePlayedBack, withTexts } from './jellyfin'
import { saveSetting, settings } from './settings'

// Ce que Jellyfin sait d'une fiche ouverte (points 5 et 7 du 02/01/2027) :
// - son texte, ses acteurs et son affiche, montrés seulement quand il en manque. Le serveur ne dit pas d'où ils viennent
//   (souvent de TMDB) : ils ne sont JAMAIS écrits, ni sur la fiche, ni dans la sauvegarde. Ils s'en vont avec l'appli ;
// - si le film y est « vu », pour pouvoir le lui dire d'un bouton.

export interface HomeDetails {
  id: string
  synopsis?: string
  actors: string[]
  /** Film vu sur le serveur ; absent : ce n'est pas un film. */
  played?: boolean
  /** Film commencé là-bas : où il en est. */
  position: number
}

/** Loin de la maison, le serveur ne répond pas : on ne le redemande pas à chaque fiche. */
const PAUSE = 2 * 60_000
let silentUntil = 0

/** Muet ou inconnu : rien. Cette aide ne montre jamais d'erreur. */
async function quietly<T>(ask: () => Promise<T>): Promise<T | undefined> {
  if (!jellyfinAvailable() || !settings.jellyfin || Date.now() < silentUntil) return undefined
  try {
    return await ask()
  } catch {
    silentUntil = Date.now() + PAUSE
    return undefined
  }
}

/** Coffret ou intégrale : son texte et son affiche seraient ceux d'un seul de ses titres. */
async function find(cd: Cd) {
  const media = mediaOf(cd)
  if (cd.boxSet || !['video', 'cd', 'livre'].includes(media)) return undefined
  const items = await homeItems(media)
  return media === 'livre' ? compareBooks([cd], items).links[0]?.item : matchItem(cd, items)
}

export const homeDetails = (cd: Cd): Promise<HomeDetails | undefined> =>
  quietly(async () => {
    const match = await find(cd)
    const item = match && (await withTexts(match.Id))
    if (!item) return undefined
    const [season, ...others] = item.Type === 'Series' ? seasonsOfItem(cd) : []
    const own = season !== undefined && !others.length ? await seasonWithText(item.Id, season) : undefined
    const synopsis = own?.Overview?.trim() || item.Overview?.trim()
    return {
      id: own?.Id ?? item.Id,
      ...(synopsis ? { synopsis } : {}),
      actors: [...new Set((item.People ?? []).flatMap((p) => (p.Type === 'Actor' && p.Name ? [p.Name] : [])))].slice(0, 6),
      ...(item.Type === 'Movie' ? { played: !!item.UserData?.Played } : {}),
      position: item.UserData?.PlaybackPositionTicks ?? 0,
    }
  })

export const homePoster = async (id: string): Promise<string> => (await quietly(() => posterOf(id, 600))) ?? ''

/**
 * Note le film « Vu » sur le serveur. `id` : la fiche, ou la fiche et le titre de son coffret (comme SeenRow.id).
 * Retenu comme déjà traité : décoché ici plus tard, il ne reviendra pas tout seul de Jellyfin.
 */
export async function sendSeen(id: string, film: HomeDetails, at?: number): Promise<() => Promise<void>> {
  await sendPlayed(film.id, at)
  const before = settings.jellyfinSeen?.handled[id]
  const remember = (when: number | undefined) => {
    const { [id]: _old, ...handled } = settings.jellyfinSeen?.handled ?? {}
    return saveSetting('jellyfinSeen', {
      auto: settings.jellyfinSeen?.auto ?? false,
      handled: when === undefined ? handled : { ...handled, [id]: when },
    })
  }
  await remember(Math.max(at ?? 0, before ?? 0))
  return async () => {
    await takePlayedBack(film.id, film.position)
    await remember(before)
  }
}
