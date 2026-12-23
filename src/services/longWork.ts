import { shallowReactive, type Ref } from 'vue'
import { keepScreenOn } from '../lib/wakeLock'
import type { JobLine } from './jobLines'

// Les autres travaux en série (pochettes, imports, envoi à Discogs, scans en attente, photo de plusieurs objets) s'inscrivent
// ici pendant qu'ils tournent : sur le site, l'écran reste allumé ; dans l'appli Android, ils continuent appli réduite ou écran éteint (backgroundWork.ts).
// « Infos manquantes » et « Mes manques » ont leur propre état (jobLines.ts).

export interface LongWork {
  /** Avancement, relu à chaque changement. */
  line: () => JobLine
  /** « Arrêter » dans la notification ; absent : ce travail ne s'arrête pas en route. */
  stop?: () => void
}

/** Travaux en cours, le plus ancien d'abord. */
export const longWorks = shallowReactive<LongWork[]>([])

/** En dessous, un travail souvent très court (un scan, une photo) ne mérite pas de notification. */
export const LONG_ENOUGH = 5

/** Inscrit un travail ; renvoie la fonction à appeler quand il est fini. */
export function beginLongWork(work: LongWork): () => void {
  const release = keepScreenOn()
  longWorks.push(work)
  return () => {
    release()
    const i = longWorks.indexOf(work)
    if (i >= 0) longWorks.splice(i, 1)
  }
}

/** Import ou envoi compté par son écran (« 12 / 80 ») et arrêté par son bouton. */
export function beginCountedWork(
  run: { done: Ref<number>; total: Ref<number>; stop: Ref<boolean> },
  text: (p: { done: number; total: number }) => string,
): () => void {
  return beginLongWork({
    line: () => {
      const p = { done: run.done.value, total: run.total.value }
      return { ...p, text: text(p) }
    },
    stop: () => (run.stop.value = true),
  })
}
