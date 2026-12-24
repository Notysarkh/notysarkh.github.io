import { Capacitor } from '@capacitor/core'

// Garder l'écran allumé pendant un long travail (Compléter mes fiches) : sinon la mise en veille du téléphone
// met l'appli en pause. Le navigateur relâche ce verrou dès que l'appli quitte l'écran ; on le redemande
// à son retour, tant que le travail n'est pas fini. Sans prise en charge (vieux navigateur), rien ne se passe.
// Appli Android (24/12/2026) : inutile, le travail continue écran éteint grâce à sa notification (services/backgroundWork.ts).
// L'écran est ce qui use le plus la batterie : on le laisse s'éteindre.

interface Sentinel {
  release(): Promise<void>
}
let sentinel: Sentinel | null = null
let pending = false
let wanted = 0

async function request(): Promise<void> {
  const wl = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } }).wakeLock
  // Une seule demande à la fois : sinon un verrou obtenu en double ne serait jamais relâché.
  if (!wl || sentinel || pending || document.visibilityState !== 'visible') return
  pending = true
  try {
    const got = await wl.request('screen')
    // Travail fini pendant la demande : on relâche aussitôt.
    if (!wanted) return void got.release().catch(() => {})
    sentinel = got
    ;(got as unknown as EventTarget).addEventListener?.('release', () => {
      if (sentinel === got) sentinel = null
    })
  } catch {
    // Batterie faible, refus du navigateur… : tant pis, le travail continue.
  } finally {
    pending = false
  }
}
function onVisible() {
  if (wanted && document.visibilityState === 'visible') void request()
}

/** Demande à garder l'écran allumé ; renvoie la fonction qui le libère. */
export function keepScreenOn(): () => void {
  if (typeof document === 'undefined' || Capacitor.isNativePlatform()) return () => {}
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
