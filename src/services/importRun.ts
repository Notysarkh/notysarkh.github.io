import { shallowRef, type Ref } from 'vue'
import { t } from '../i18n'
import { beginCountedWork } from './longWork'

// L'import d'une liste continue quand on quitte son écran. En y revenant, on le retrouve ici : sans cela, l'écran vide
// laisserait lancer le même import une deuxième fois, et chaque objet serait en double.

export interface ImportRun {
  done: Ref<number>
  total: Ref<number>
  stop: Ref<boolean>
}

/** L'import en cours, s'il y en a un. */
export const importRun = shallowRef<ImportRun>()

/** Inscrit un import ; renvoie la fonction à appeler quand il est fini. */
export function beginImport(run: ImportRun): () => void {
  const end = beginCountedWork(run, (p) => t('Import : {done} / {total}', p))
  importRun.value = run
  return () => {
    end()
    importRun.value = undefined
  }
}
