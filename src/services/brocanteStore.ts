import { reactive } from 'vue'
import type { BrocanteItem } from './brocante'

// Les objets vérifiés pendant la brocante : gardés tant que l'appli est ouverte (on peut ouvrir une fiche et revenir),
// pas enregistrés dans la collection.

export const brocante = reactive({
  items: [] as BrocanteItem[],
  nextId: 1,
  /** Dernier lieu d'achat saisi (proposé pour les suivants). */ place: 'Brocante',
})

/** Ajoute ou met à jour un objet (le plus récent en haut). */
export function putItem(item: BrocanteItem): void {
  const i = brocante.items.findIndex((x) => x.id === item.id)
  if (i >= 0) brocante.items.splice(i, 1, item)
  else brocante.items.unshift(item)
}
