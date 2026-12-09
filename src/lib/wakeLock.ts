// Garder l'écran allumé pendant un long travail (Compléter mes fiches) : sinon la mise en veille du téléphone
// met l'appli en pause. Le navigateur relâche ce verrou dès que l'appli quitte l'écran ; on le redemande
// à son retour, tant que le travail n'est pas fini. Sans prise en charge (vieux navigateur), rien ne se passe.

interface Sentinel {
  release(): Promise<void>
}
let sentinel: Sentinel | null = null
let wanted = 0

async function request(): Promise<void> {
  const wl = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } }).wakeLock
  if (!wl || sentinel || document.visibilityState !== 'visible') return
  try {
    sentinel = await wl.request('screen')
    ;(sentinel as unknown as EventTarget).addEventListener?.('release', () => (sentinel = null))
  } catch {
    sentinel = null // batterie faible, refus du navigateur… : tant pis, le travail continue.
  }
}
function onVisible() {
  if (wanted && document.visibilityState === 'visible') void request()
}

/** Demande à garder l'écran allumé ; renvoie la fonction qui le libère. */
export function keepScreenOn(): () => void {
  if (typeof document === 'undefined') return () => {}
  if (!wanted++) document.addEventListener('visibilitychange', onVisible)
  void request()
  let done = false
  return () => {
    if (done) return
    done = true
    if (--wanted) return
    document.removeEventListener('visibilitychange', onVisible)
    void sentinel?.release().catch(() => {})
    sentinel = null
  }
}
