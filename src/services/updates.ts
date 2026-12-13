// Mises à jour de l'appli : une nouvelle version mise en ligne remplace l'ancienne dès l'ouverture.
// Sans précaution, l'écran affiché (ancienne version) réclame ensuite des fichiers qui n'existent plus :
// les écrans ne s'ouvrent plus et l'appli paraît figée. On recharge donc la page sur la nouvelle version.

/** Recharge une seule fois par minute au plus (jamais de boucle de rechargements). */
const KEY = 'mediamwa-reload-at'
function reloadOnce(hash?: string): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0)
    if (Date.now() - last < 60_000) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    // Stockage indisponible : on recharge quand même.
  }
  if (hash) window.location.hash = hash
  window.location.reload()
  return true
}

/** Une nouvelle version a pris la main pendant que l'écran était ouvert : elle sera chargée au prochain changement d'écran. */
let updatePending = false

/**
 * La nouvelle version de l'appli vient de prendre la main. On ne recharge pas tout de suite (une saisie en cours
 * serait perdue) : on attend le prochain changement d'écran (voir reloadIfUpdatePending, appelé par le routeur).
 */
export function reloadOnNewVersion(): void {
  if (!('serviceWorker' in navigator)) return
  // Première installation : la page est déjà la bonne version, rien à recharger.
  if (!navigator.serviceWorker.controller) return
  navigator.serviceWorker.addEventListener('controllerchange', () => (updatePending = true))
}

/** Changement d'écran : si une nouvelle version attend, on la charge directement sur l'écran demandé. */
export function reloadIfUpdatePending(path: string): boolean {
  return updatePending && reloadOnce('#' + path)
}

/**
 * Module chargé à la demande introuvable (lecture de photos…) alors qu'une nouvelle version attend :
 * ses fichiers ont été remplacés. On recharge l'écran sur la nouvelle version.
 */
export function recoverIfUpdated(): boolean {
  return updatePending && reloadOnce()
}

/**
 * Fichier préchargé par Vite introuvable (« vite:preloadError ») : même cause qu'un écran introuvable
 * (version remplacée entre-temps). On recharge une fois ; sinon l'erreur suit son cours (écran d'erreur).
 */
export function listenForPreloadErrors(): void {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadOnce()) event.preventDefault()
  })
}

/** Pour les tests. */
export function markUpdatePending(on = true): void {
  updatePending = on
}

/** Fichier d'un écran introuvable (version remplacée entre-temps) ? */
export function isStaleChunkError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg)
}

/** Écran impossible à ouvrir pour cette raison : on recharge l'appli directement sur cet écran. */
export function recoverFromStaleChunk(err: unknown, path: string): boolean {
  return isStaleChunkError(err) && reloadOnce('#' + path)
}
