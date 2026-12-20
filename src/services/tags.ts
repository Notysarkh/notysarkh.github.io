import { t } from '../i18n'

/** Idées d'étiquettes proposées tant qu'elles ne sont pas utilisées (« À vendre » existe déjà : « À échanger »). */
export function starterTags(): string[] {
  return [t('Dédicacé'), t('Édition limitée'), t('Collector'), t('Coup de cœur'), t('Cadeau'), t('Abîmé')]
}
