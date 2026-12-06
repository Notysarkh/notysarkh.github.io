import { liveQuery, type Subscription } from 'dexie'
import { onScopeDispose, shallowRef, watch, type Ref, type WatchSource } from 'vue'

/**
 * Lit la base et se met à jour tout seul à chaque modification
 * (ex. : un CD identifié en arrière-plan apparaît immédiatement dans la liste).
 * `deps` : ce dont dépend la lecture (ex. l'identifiant de la fiche affichée) ; quand il change, on relit.
 */
export function useLiveQuery<T>(query: () => T | Promise<T>, initial: T, deps?: WatchSource<unknown>): Ref<T> {
  const result = shallowRef(initial) as Ref<T>
  let subscription: Subscription | undefined
  const start = () => {
    subscription?.unsubscribe()
    subscription = liveQuery(query).subscribe({
      next: (value) => (result.value = value),
      error: (e) => console.error('Lecture de la base impossible', e),
    })
  }
  start()
  if (deps)
    watch(deps, () => {
      result.value = initial
      start()
    })
  onScopeDispose(() => subscription?.unsubscribe())
  return result
}
