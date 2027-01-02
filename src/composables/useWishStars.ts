import { computed, toRaw } from 'vue'
import { settings } from '../services/settings'
import { activeWishes, matchWish, removeWish, starWish, type NewWish, type Wish } from '../services/wishlist'

/** Étoiles de plusieurs titres : pleine s'il est dans tes envies ; un appui l'ajoute, un second le retire. */
export function useWishStars(wishes: () => NewWish[]) {
  const hits = computed(() => {
    const out = new Map<string, Wish>()
    const list = activeWishes(toRaw(settings.wishlist))
    if (list.length)
      for (const w of wishes()) {
        const hit = matchWish({ ...w, artist: w.creator ?? '' }, list)
        if (hit) out.set(w.title, hit)
      }
    return out
  })
  const starred = (w: NewWish) => hits.value.has(w.title)
  async function toggle(w: NewWish) {
    const hit = hits.value.get(w.title)
    if (hit) await removeWish(hit.id)
    else await starWish(w)
  }
  return { starred, toggle }
}
