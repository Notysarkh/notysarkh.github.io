import { onScopeDispose, ref, watch, type Ref } from 'vue'

/**
 * Copie d'un texte tapé qui ne suit qu'après une courte pause de frappe (150 ms par défaut).
 * Sert aux recherches sur de grosses collections : on ne recalcule pas la liste à chaque lettre.
 * Un champ vidé est suivi tout de suite (la liste complète revient sans attendre).
 */
export function useDebounced(source: Ref<string>, ms = 150): Ref<string> {
  const out = ref(source.value)
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(source, (v) => {
    clearTimeout(timer)
    if (!v.trim()) out.value = v
    else timer = setTimeout(() => (out.value = v), ms)
  })
  onScopeDispose(() => clearTimeout(timer))
  return out
}
