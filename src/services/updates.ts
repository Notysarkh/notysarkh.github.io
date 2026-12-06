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

/** La nouvelle version de l'appli vient de prendre la main : on la charge. */
export function reloadOnNewVersion(): void {
  if (!('serviceWorker' in navigator)) return
  // Première installation : la page est déjà la bonne version, rien à recharger.
  if (!navigator.serviceWorker.controller) return
  navigator.serviceWorker.addEventListener('controllerchange', () => reloadOnce())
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
