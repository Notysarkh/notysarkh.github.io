import { computed, watch, type ComputedRef } from 'vue'
import type { Cd } from '../db/types'
import { MEDIA, mediaOf, type MediaInfo, type MediaKind } from '../lib/media'
import { useAllItems } from './allItems'

// Ordre des univers à l'écran (demande du 26/12/2026) : du plus rempli au moins rempli.
// À égalité (ou vides), l'ordre habituel de MEDIA. Le dernier ordre est retenu sur l'appareil :
// au démarrage, les tuiles sont tout de suite à leur place, sans attendre que la collection soit lue.

const SAVED_KEY = 'mediamwa-ordre-univers'

/** Les univers, du plus rempli au moins rempli. */
export function universesByCount(items: readonly Pick<Cd, 'media'>[]): MediaInfo[] {
  const n = new Map<MediaKind, number>()
  for (const item of items) n.set(mediaOf(item), (n.get(mediaOf(item)) ?? 0) + 1)
  return [...MEDIA].sort((a, b) => (n.get(b.id) ?? 0) - (n.get(a.id) ?? 0))
}

function readSaved(): MediaInfo[] {
  try {
    const ids = (localStorage.getItem(SAVED_KEY) ?? '').split(',')
    const rank = (m: MediaInfo) => (ids.includes(m.id) ? ids.indexOf(m.id) : ids.length)
    return [...MEDIA].sort((a, b) => rank(a) - rank(b))
  } catch {
    return MEDIA
  }
}

/** L'ordre des univers, à jour avec la collection. */
export function useUniverseOrder(): ComputedRef<MediaInfo[]> {
  const all = useAllItems()
  const saved = readSaved()
  const order = computed(() => (all.value.length ? universesByCount(all.value) : saved))
  watch(
    () => order.value.map((m) => m.id).join(),
    (ids) => {
      try {
        if (all.value.length) localStorage.setItem(SAVED_KEY, ids)
      } catch {
        // stockage indisponible (navigation privée) : l'ordre se refera à la lecture de la collection
      }
    },
    { immediate: true },
  )
  return order
}
