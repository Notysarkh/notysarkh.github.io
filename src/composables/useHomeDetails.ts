import { ref, watch, type Ref } from 'vue'
import type { Cd } from '../db/types'
import { homeDetails, type HomeDetails } from '../services/homeDetails'

/** Ce que Jellyfin sait de la fiche ouverte. `cd` rend undefined tant qu'il n'y a rien à lui demander. */
export function useHomeDetails(cd: () => Cd | undefined, key: () => unknown): { home: Ref<HomeDetails | undefined>; reread: () => void } {
  const home = ref<HomeDetails>()
  let asked = 0
  async function read() {
    const mine = ++asked
    const wanted = cd()
    const found = wanted && (await homeDetails(wanted))
    // Une autre fiche a été ouverte entre-temps.
    if (mine === asked) home.value = found
  }
  watch(
    key,
    () => {
      home.value = undefined
      void read()
    },
    { immediate: true },
  )
  return { home, reread: () => void read() }
}
