import { computed } from 'vue'
import { t } from '../i18n'
import { completion } from './classification'
import { enrichJob } from './enrichJob'
import { gapsJob } from './gapsOnline'

// Les deux longues recherches en ligne, résumées en une ligne : « Infos manquantes : 20 / 505 », « Mes manques : 3 / 40 ».
// Montrées en haut des autres écrans (App.vue) et dans la notification de l'appli Android (backgroundWork.ts).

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

/** « Infos manquantes », ou null si rien ne tourne. */
export const enrichProgress = computed<JobLine | null>(() => {
  if (!enrichJob.running) return null
  const p = sum([
    completion.running ? { done: completion.done, total: completion.total } : enrichJob.info.progress,
    enrichJob.prices.progress,
  ])
  return { ...p, text: p.total ? t('Infos manquantes : {done} / {total}', p) : t('Infos manquantes : en cours…') }
})

/** « Chercher en ligne » de Mes manques, ou null si rien ne tourne. */
export const gapsProgress = computed<JobLine | null>(() => {
  if (!gapsJob.running) return null
  const p = sum([gapsJob.wikidata, gapsJob.music])
  return { ...p, text: p.total ? t('Mes manques : {done} / {total}', p) : t('Mes manques : en cours…') }
})
