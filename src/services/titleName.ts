import { plural, t } from '../i18n'
import type { BoxTitle } from '../lib/boxTitles'

/** « Le Sel et la brume », « Saison 2 », « Épisodes spéciaux ». */
export const titleName = (x: BoxTitle): string =>
  x.season === undefined ? x.title : x.season === 0 ? t('Épisodes spéciaux') : t('Saison {n}', { n: x.season })

/** « 10 épisodes », ou « 4 épisodes sur 10 » quand la saison est commencée. */
export const episodeCount = (total: number, seen = 0): string =>
  seen && seen < total
    ? plural(seen, '{n} épisode vu sur {total}', '{n} épisodes vus sur {total}', { total })
    : plural(total, '{n} épisode', '{n} épisodes')
