import { onScopeDispose, shallowRef, watchEffect } from 'vue'
import type { MediaInfo, MediaKind } from '../lib/media'

// Écrans qui couvrent tous les univers, mais qu'on peut limiter à un seul (Statistiques, Mes manques…) : leur choix
// se fait dans la pastille du bandeau, comme partout (demande du 30/12/2026). Il ne change pas l'univers en cours.

export type UniverseChoice = MediaKind | 'any'

export interface UniverseFilter {
  value: UniverseChoice
  options: MediaInfo[]
  /** Nombre affiché à droite de chaque univers. À zéro, l'univers n'est pas proposé (sauf s'il est déjà choisi). */
  counts?: Partial<Record<MediaKind, number>>
  pick: (value: UniverseChoice) => void
}

/** Le choix de l'écran affiché, lu par le bandeau. */
export const universeFilter = shallowRef<UniverseFilter>()

/** À appeler dans le `setup` d'un écran. `undefined` : pas de pastille pour l'instant (rien à filtrer). */
export function useUniverseFilter(filter: () => UniverseFilter | undefined): void {
  let mine: UniverseFilter | undefined
  watchEffect(() => {
    const f = filter()
    mine = f && { ...f, options: f.options.filter((m) => f.counts?.[m.id] !== 0 || f.value === m.id) }
    universeFilter.value = mine
  })
  // L'écran suivant est créé avant que celui-ci disparaisse : on n'efface que son propre choix.
  onScopeDispose(() => {
    if (universeFilter.value === mine) universeFilter.value = undefined
  })
}
