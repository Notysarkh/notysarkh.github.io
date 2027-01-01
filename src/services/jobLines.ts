import { computed } from 'vue'
import { t } from '../i18n'
import { completion } from './classification'
import { enrichJob } from './enrichJob'
import { gapsJob } from './gapsOnline'
import { LONG_ENOUGH } from './longWork'

// Les deux longues recherches en ligne, résumées en une ligne : « À remplir : 20 / 505 », « Mes manques : 3 / 40 ».
// Montrées en bas des autres écrans, au-dessus des onglets (App.vue) et dans la notification de l'appli Android (backgroundWork.ts).

export interface JobLine {
  text: string
  done: number
  total: number
}

type Step = { done: number; total: number } | null
function sum(steps: Step[]) {
  return {
    done: steps.reduce((n, p) => n + (p?.done ?? 0), 0),
    total: steps.reduce((n, p) => n + (p?.total ?? 0), 0),
  }
}

/** « À remplir », ou null si rien ne tourne. */
export const enrichProgress = computed<JobLine | null>(() => {
  if (!enrichJob.running) return null
  const p = sum([
    completion.running ? { done: completion.done, total: completion.total } : enrichJob.info.progress,
    enrichJob.prices.progress,
  ])
  return { ...p, text: p.total ? t('À remplir : {done} / {total}', p) : t('À remplir : en cours…') }
})

/** « Chercher en ligne » de Mes manques, ou null si rien ne tourne (ou une courte recherche lancée par l'appli après un ajout). */
export const gapsProgress = computed<JobLine | null>(() => {
  if (!gapsJob.running) return null
  const p = sum([gapsJob.wikidata, gapsJob.music, gapsJob.films])
  if (gapsJob.auto && p.total < LONG_ENOUGH) return null
  return { ...p, text: p.total ? t('Mes manques : {done} / {total}', p) : t('Mes manques : en cours…') }
})
