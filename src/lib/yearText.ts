import type { CdDraft } from '../db/types'
import { t } from '../i18n'

/** L'année d'une proposition. Film : celle du film, puis celle du DVD, qui distingue deux éditions (« 1982 (édition 2018) »). */
export function yearText(d: Pick<CdDraft, 'media' | 'year' | 'releaseYear'>): string {
  const edition = d.media === 'video' && d.releaseYear && d.releaseYear !== d.year ? t('(édition {year})', { year: d.releaseYear }) : ''
  return [d.year, edition].filter(Boolean).join(' ')
}
