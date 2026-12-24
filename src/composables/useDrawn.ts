import { computed, onScopeDispose, ref, watch, type ComputedRef } from 'vue'
import { kept } from '../services/screenState'

/**
 * Longue liste dessinée par paquets : ce qui tient à l'écran d'abord, le reste juste après. L'écran s'ouvre aussitôt,
 * même sur un vieux téléphone. Au retour sur l'écran, tout d'un coup : on revient au milieu de la liste.
 * Renvoie le nombre de lignes à dessiner (au plus `total`).
 */
export function useDrawn(total: () => number, first = 12, step = 30): ComputedRef<number> {
  const seen = kept('seen', ref(false))
  const drawn = ref(seen.value ? Infinity : first)
  seen.value = true
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(
    [drawn, total],
    ([n, all]) => {
      clearTimeout(timer)
      if (n < all) timer = setTimeout(() => (drawn.value += step), 20)
    },
    { immediate: true, flush: 'post' },
  )
  onScopeDispose(() => clearTimeout(timer))
  return computed(() => Math.min(total(), drawn.value))
}
