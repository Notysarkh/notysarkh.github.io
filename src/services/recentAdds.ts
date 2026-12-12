import { ref } from 'vue'

// Objets ajoutés depuis le Scanner pendant cette visite de l'appli (les plus récents d'abord), pour les ranger
// un par un ensuite (bouton « Ranger » à côté de chacun). Gardés en changeant d'écran, oubliés à la fermeture.

export const recentAdds = ref<string[]>([])

/** Note les fiches qui viennent d'être ajoutées (en tête de liste, 50 au plus). */
export function noteRecentAdds(ids: string[]): void {
  recentAdds.value = [...[...ids].reverse(), ...recentAdds.value.filter((id) => !ids.includes(id))].slice(0, 50)
}

export function clearRecentAdds(): void {
  recentAdds.value = []
}
