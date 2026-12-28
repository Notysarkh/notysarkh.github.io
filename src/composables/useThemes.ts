import { computed } from 'vue'
import { UNCLASSIFIED_THEME } from '../classification/engine'
import type { ThemeDef } from '../classification/themes'
import { db } from '../db/database'
import type { ArtistInfo, Cd } from '../db/types'
import type { MediaKind } from '../lib/media'
import { useAllItems } from '../services/allItems'
import { placementOf } from '../services/classification'
import { rulesFor } from '../services/settings'
import { useLiveQuery } from './useLiveQuery'

/**
 * Le thème et le rang de rangement de chaque objet d'un univers, à jour dès l'ajout (28/12/2026) : ils viennent de la fiche
 * (genres, console, type de jeu, thème choisi) et n'attendent pas « Appliquer » dans Rangement.
 * Calculés seulement si l'écran s'en sert.
 */
export function useThemes(media: () => MediaKind) {
  const all = useAllItems()
  const artists = useLiveQuery(() => db.artists.toArray(), [] as ArtistInfo[])
  const placement = computed(() => placementOf(all.value, media(), artists.value))
  const themeIdOf = (cd: Cd): string => placement.value.get(cd.id)?.themeId ?? UNCLASSIFIED_THEME.id
  const themeOf = (cd: Cd): ThemeDef => {
    const id = themeIdOf(cd)
    return rulesFor(media()).themes.find((th) => th.id === id) ?? UNCLASSIFIED_THEME
  }
  const shelfOrderOf = (cd: Cd): number | undefined => placement.value.get(cd.id)?.shelfOrder
  return { themeIdOf, themeOf, shelfOrderOf }
}
