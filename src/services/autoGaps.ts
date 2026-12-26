import { computed, watch } from 'vue'
import type { Cd } from '../db/types'
import { mediaOf } from '../lib/media'
import { onMeteredNetwork } from '../lib/metered'
import { forgetAdditions, onAddition, pendingAdditions } from './additions'
import { allItemsNow } from './allItems'
import { enrichJob } from './enrichJob'
import { GAP_MEDIA } from './gaps'
import { gapsJob, refreshOnlineGaps } from './gapsOnline'
import { longWorks } from './longWork'
import { needsInfo } from './missingSearch'

// Mes manques cherchés tout seuls après des ajouts (demande du 26/12/2026) : ni à chaque ouverture, ni après une modification.
// - une seule recherche pour une série d'ajouts : elle part quand plus rien n'a été ajouté depuis 30 secondes ;
// - seulement les séries, artistes et jeux des objets ajoutés ;
// - mêmes règles qu'« À remplir » à l'ouverture : pas sur le réseau mobile, ni notification Android, ni écran gardé allumé ;
// - après « À remplir » et les imports, jamais en même temps : ils interrogent les mêmes sites, et « À remplir » peut
//   trouver la série d'un objet ajouté sans elle.
// Pas faite (réseau, panne, appli fermée) : les objets restent notés, et la recherche se fera à la prochaine occasion.

export const QUIET_MS = 30_000

/**
 * Pas encore cherchable : fiche « à vérifier » (son titre est peut-être faux), ou livre ou film sans série qu'« À remplir »
 * n'a pas encore regardé. L'objet reste noté.
 */
export function notReadyYet(cd: Cd): boolean {
  if (cd.status === 'a_verifier') return true
  return GAP_MEDIA.includes(mediaOf(cd)) && !cd.series?.trim() && needsInfo(cd)
}

/** Un autre travail occupe les mêmes sites (les prix de Discogs, longs, ne gênent pas). */
const othersBusy = computed(() => longWorks.length > 0 || (enrichJob.running && !!enrichJob.info.step))

let timer: ReturnType<typeof setTimeout> | undefined
/** Une recherche attend la fin de celle en cours. */
let waiting = false

function schedule(): void {
  clearTimeout(timer)
  timer = setTimeout(() => {
    timer = undefined
    void searchAdditions().catch((e: unknown) => console.warn('Mes manques après ajout', e))
  }, QUIET_MS)
}

async function searchAdditions(): Promise<void> {
  const ids = pendingAdditions()
  if (!ids.length || !navigator.onLine || onMeteredNetwork()) return
  const all = await allItemsNow()
  if (othersBusy.value || gapsJob.running) {
    waiting = true
    return
  }
  waiting = false
  const byId = new Map(all.map((c) => [c.id, c]))
  // Un objet supprimé depuis n'est plus à chercher.
  const done = ids.filter((id) => !byId.has(id) || !notReadyYet(byId.get(id)!))
  const added = done.map((id) => byId.get(id)).filter((c): c is Cd => !!c)
  if (added.length) {
    await refreshOnlineGaps(all, { added })
    if (!gapsJob.complete) return
  }
  forgetAdditions(done)
}

/** Le réseau a changé (Wi-Fi retrouvé) : ce qui attendait peut partir. */
export function retryAdditions(): void {
  if (pendingAdditions().length) schedule()
}

/** À lancer au démarrage. */
export function startAutoGaps(): void {
  onAddition(schedule)
  watch(othersBusy, (busy) => {
    if (!busy) retryAdditions()
  })
  // Seulement si on l'attendait : une recherche en échec ne se relance pas en boucle.
  watch(
    () => gapsJob.running,
    (running) => {
      if (!running && waiting) retryAdditions()
    },
  )
  window.addEventListener('online', retryAdditions)
  const connection = (navigator as Navigator & { connection?: EventTarget }).connection
  connection?.addEventListener?.('change', retryAdditions)
  // Ajouts de la dernière fois pas encore cherchés.
  retryAdditions()
}
