import { ref } from 'vue'

// Recherche « Chercher dans tout » de l'accueil (2.0, lot C).
// Elle reste tapée quand on revient d'une fiche (bouton Retour), mais l'onglet Accueil la vide :
// sinon les résultats restaient affichés à la place des tuiles, sans moyen évident d'en sortir.
export const homeQuery = ref('')

export function clearHomeSearch(): void {
  homeQuery.value = ''
}
