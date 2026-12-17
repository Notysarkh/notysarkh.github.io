// Mises à jour de l'appli : une nouvelle version mise en ligne remplace l'ancienne dès l'ouverture.
// Sans précaution, l'écran affiché (ancienne version) réclame ensuite des fichiers qui n'existent plus :
// les écrans ne s'ouvrent plus et l'appli paraît figée. On recharge donc la page sur la nouvelle version.

/** Recharge une seule fois par minute au plus (jamais de boucle de rechargements). */
const KEY = 'mediamwa-reload-at'
/** Écran à rouvrir après le rechargement (au cas où l'adresse perdrait l'écran demandé). */
const TARGET_KEY = 'mediamwa-reload-to'
function reloadOnce(hash?: string): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0)
    if (Date.now() - last < 60_000) return false
    sessionStorage.setItem(KEY, String(Date.now()))
    if (hash) sessionStorage.setItem(TARGET_KEY, hash.slice(1))
    else sessionStorage.removeItem(TARGET_KEY)
  } catch {
    // Stockage indisponible : on recharge quand même.
  }
  if (hash) window.location.hash = hash
  window.location.reload()
  return true
}

/**
 * Écran que l'appli était en train d'ouvrir (entre le toucher et l'affichage). Si un fichier manque à ce moment-là
 * (nouvelle version mise en ligne), on recharge sur CET écran, pas sur celui qu'on quittait (revue du 17/12/2026).
 */
let navigatingTo: string | undefined
export function setNavigationTarget(path: string | undefined): void {
  navigatingTo = path
}
const targetHash = () => (navigatingTo ? '#' + navigatingTo : undefined)

/**
 * Au premier écran après un rechargement de mise à jour : l'écran qui était demandé (une seule fois, dans la minute).
 */
export function takeReloadTarget(now = Date.now()): string | undefined {
  try {
    const target = sessionStorage.getItem(TARGET_KEY) ?? undefined
    sessionStorage.removeItem(TARGET_KEY)
    const at = Number(sessionStorage.getItem(KEY) ?? 0)
    return target && now - at < 60_000 ? target : undefined
  } catch {
    return undefined
  }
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
  return updatePending && reloadOnce(targetHash())
}

/**
 * Fichier préchargé par Vite introuvable (« vite:preloadError ») : même cause qu'un écran introuvable
 * (version remplacée entre-temps). On recharge une fois ; sinon l'erreur suit son cours (écran d'erreur).
 */
export function listenForPreloadErrors(): void {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadOnce(targetHash())) event.preventDefault()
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
