import { t } from '../i18n'
import type { BoxTitle } from '../lib/boxTitles'

/** « Le Sel et la brume », « Saison 2 », « Épisodes spéciaux ». */
export const titleName = (x: BoxTitle): string =>
  x.season === undefined ? x.title : x.season === 0 ? t('Épisodes spéciaux') : t('Saison {n}', { n: x.season })
