import { ref } from 'vue'
import type { App } from 'vue'

// Enregistrement raté (stockage plein, base fermée par le navigateur…) : l'appli le dit, au lieu de laisser croire
// que c'est enregistré. Les écrans n'ont rien à faire : toute erreur de la base non traitée arrive ici.

export type SaveError = 'plein' | 'echec'

/** L'erreur affichée (bandeau), ou null. */
export const saveError = ref<SaveError | null>(null)

/** Erreurs de la base (Dexie / IndexedDB). « AbortError » seul est exclu : c'est aussi le nom d'une requête annulée. */
const DB_ERRORS = new Set([
  'DatabaseClosedError',
  'OpenFailedError',
  'UnknownError',
  'BulkError',
  'ModifyError',
  'TransactionInactiveError',
  'ReadOnlyError',
])

interface MaybeDbError {
  name?: string
  inner?: unknown
  failures?: unknown[]
}

/** Est-ce un enregistrement raté ? Dexie enveloppe parfois l'erreur d'origine (`inner`, `failures`). */
export function saveErrorOf(err: unknown, depth = 0): SaveError | null {
  if (!err || typeof err !== 'object' || depth > 4) return null
  const e = err as MaybeDbError
  if (e.name === 'QuotaExceededError') return 'plein'
  for (const cause of [e.inner, ...(Array.isArray(e.failures) ? e.failures.slice(0, 1) : [])]) {
    if (saveErrorOf(cause, depth + 1) === 'plein') return 'plein'
  }
  return DB_ERRORS.has(e.name ?? '') || (e.name === 'AbortError' && !!e.inner) ? 'echec' : null
}

export function reportError(err: unknown): void {
  const kind = saveErrorOf(err)
  if (kind) saveError.value = kind
}

/** Écoute les erreurs non traitées : celles des boutons (Vue) et celles des tâches lancées sans attendre. */
export function watchSaveErrors(app: App): void {
  app.config.errorHandler = (err) => {
    console.error(err)
    reportError(err)
  }
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason))
}
