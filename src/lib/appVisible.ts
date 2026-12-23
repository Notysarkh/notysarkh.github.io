import { Capacitor } from '@capacitor/core'

// L'appli est-elle à l'écran ? Sur le site, la page le sait. Dans l'appli Android, pendant une recherche, la page se croit
// toujours affichée (WorkWebView.java) : c'est Android qui le dit.

let away = false
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())

export function isAppHidden(): boolean {
  return away || (typeof document !== 'undefined' && document.hidden)
}

/** Prévient à chaque départ et à chaque retour ; renvoie la fonction qui arrête. */
export function onAppVisibility(listener: () => void): () => void {
  if (typeof document === 'undefined') return () => {}
  if (!listeners.size) document.addEventListener('visibilitychange', tell)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) document.removeEventListener('visibilitychange', tell)
  }
}

/** À lancer au démarrage de l'appli Android. */
export async function watchNativeVisibility(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  const { App } = await import('@capacitor/app')
  await App.addListener('appStateChange', ({ isActive }) => {
    if (away === !isActive) return
    away = !isActive
    tell()
  })
}
