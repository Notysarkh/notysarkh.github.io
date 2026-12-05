import { reactive } from 'vue'

// Langue en cours (et pays, pour le format des dates) : un petit état à part, sans dépendance,
// pour que n'importe quel fichier puisse traduire sans créer de boucle d'imports avec les réglages.

export type Lang = 'fr' | 'en'

export const lang = reactive<{ current: Lang; country: 'FR' | 'US' | 'GB' }>({ current: 'fr', country: 'FR' })

/** « fr-FR », « en-US » ou « en-GB » : pour les dates, les nombres et les montants. */
export function locale(): string {
  if (lang.current === 'fr') return 'fr-FR'
  return lang.country === 'GB' ? 'en-GB' : 'en-US'
}
