import { computed, effectScope, watch, type ComputedRef } from 'vue'
import { MEDIA, universesByCount, type MediaInfo } from '../lib/media'
import { useAllItems } from './allItems'

// Ordre des univers sur tous les écrans : du plus rempli au moins rempli. Le dernier ordre est retenu sur l'appareil :
// au démarrage, les tuiles sont tout de suite à leur place, sans attendre que la collection soit lue.

const SAVED_KEY = 'mediamwa-ordre-univers'

function readSaved(): MediaInfo[] {
  try {
    const ids = (localStorage.getItem(SAVED_KEY) ?? '').split(',')
    const rank = (m: MediaInfo) => (ids.includes(m.id) ? ids.indexOf(m.id) : ids.length)
    return [...MEDIA].sort((a, b) => rank(a) - rank(b))
  } catch {
    return MEDIA
  }
}

function start(): ComputedRef<MediaInfo[]> {
  const all = useAllItems()
  const saved = readSaved()
  // Seul un vrai changement d'ordre compte (pas chaque fiche modifiée).
  const ids = computed(() => (all.value.length ? universesByCount(all.value) : saved).map((m) => m.id).join())
  watch(
    ids,
    (value) => {
      try {
        if (all.value.length) localStorage.setItem(SAVED_KEY, value)
      } catch {
        // stockage indisponible (navigation privée) : l'ordre se refera à la lecture de la collection
      }
    },
    { immediate: true },
  )
  return computed(() => ids.value.split(',').map((id) => MEDIA.find((m) => m.id === id)!))
}

let order: ComputedRef<MediaInfo[]> | undefined
/** L'ordre des univers, à jour avec la collection. Commun à tous les écrans. */
export function useUniverseOrder(): ComputedRef<MediaInfo[]> {
  return (order ??= effectScope(true).run(start)!)
}
