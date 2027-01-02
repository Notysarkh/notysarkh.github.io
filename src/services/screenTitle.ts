import { onScopeDispose, shallowRef, watchEffect } from 'vue'
import { t } from '../i18n'

// Le titre de chaque écran, affiché par le bandeau du haut (components/ScreenBar.vue ; choix du 29/12/2026).
// Des noms courts : tous les titres gardent ainsi la même taille, à côté de l'univers et de l'aide.

const TITLES: Record<string, () => string> = {
  collection: () => t('Collection'),
  'a-verifier': () => t('À vérifier'),
  scan: () => t('Scanner'),
  ajouter: () => t('Par titre'),
  cd: () => t('Fiche'),
  titre: () => t('Film'),
  serie: () => t('Série'),
  manque: () => t('Film'),
  classement: () => t('Ordre'),
  themes: () => t('Thèmes'),
  consoles: () => t('Consoles'),
  rangement: () => t('Rangement'),
  ranger: () => t('Ranger'),
  meubles: () => t('Meubles'),
  'sur-place': () => t('Étagère'),
  'sans-code': () => t('Sans code'),
  'imprimer-plan': () => t('Plan'),
  etiquettes: () => t('Étiquettes'),
  reglages: () => t('Réglages'),
  'a-propos': () => t('Confidentialité'),
  brocante: () => t('Brocante'),
  envies: () => t('Mes envies'),
  manques: () => t('Mes manques'),
  partager: () => t('Partager'),
  statistiques: () => t('Statistiques'),
  ventes: () => t('Mes ventes'),
  importer: () => t('Importer'),
  jellyfin: () => 'Jellyfin',
  'imprimer-listes': () => t('Mes listes'),
  'a-coter': () => t('À coter'),
  pochettes: () => t('Pochettes'),
  'ce-soir': () => t('Ce soir ?'),
  sante: () => t('Santé'),
  prets: () => t('Prêtés'),
  'completer-fiches': () => t('À remplir'),
  'codes-barres': () => t('Codes-barres'),
  historique: () => t('Historique'),
  photo: () => t('Photo'),
}

const own = shallowRef<{ text: string }>()

export const screenTitle = (name: unknown): string => own.value?.text ?? TITLES[String(name)]?.() ?? ''
export const hasScreenTitle = (name: unknown): boolean => String(name) in TITLES

/** Un écran dont le titre dépend de ce qu'on y fait (« Par titre », « Corriger »…). `undefined` : le titre habituel. */
export function useScreenTitle(title: () => string | undefined): void {
  let mine: { text: string } | undefined
  watchEffect(() => {
    const text = title()
    mine = text ? { text } : undefined
    own.value = mine
  })
  // L'écran suivant est créé avant que celui-ci disparaisse : on n'efface que son propre titre.
  onScopeDispose(() => {
    if (own.value === mine) own.value = undefined
  })
}

/** Écrans propres à un univers, où l'on peut en changer sur place. */
const SWITCH = [
  'collection',
  'scan',
  'rangement',
  'classement',
  'themes',
  'meubles',
  'sans-code',
  'imprimer-plan',
  'etiquettes',
  'a-verifier',
]
/** Écrans propres à un univers, mais où une saisie est en cours : il se lit, sans se changer. */
const SHOW = ['cd', 'titre', 'serie', 'manque', 'ajouter', 'photo', 'consoles']
/** Ce que le bandeau montre de l'univers : rien sur un écran qui les couvre tous. */
export const universeMode = (name: unknown): 'switch' | 'show' | undefined =>
  SWITCH.includes(String(name)) ? 'switch' : SHOW.includes(String(name)) ? 'show' : undefined
