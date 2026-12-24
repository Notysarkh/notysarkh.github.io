import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { isIosApp } from './device'

// Réseau aux données comptées ? Chrome (site, appli Android) le dit lui-même ; une page iOS ne le sait pas :
// un module de l'appli iPhone nous prévient (ios/App/App/PagePlugins.swift). Sur Safari, on ne peut pas savoir.

interface NetworkKindPlugin {
  addListener(event: 'change', cb: (e: { metered: boolean }) => void): Promise<PluginListenerHandle>
}
const NetworkKind = registerPlugin<NetworkKindPlugin>('NetworkKind')

// iPhone : tant qu'iOS n'a pas répondu, on suppose des données comptées (rien ne se télécharge d'avance).
let iosMetered = true

/** À lancer au démarrage de l'appli iPhone. `onFree` : le Wi-Fi est là, ce qui attendait peut partir. */
export function watchNetworkKind(onFree: () => void): void {
  if (!isIosApp()) return
  void NetworkKind.addListener('change', ({ metered }) => {
    const freed = iosMetered && !metered
    iosMetered = metered
    if (freed) onFree()
  }).catch((e: unknown) => console.warn('Type de réseau', e))
}

const connection = () => (navigator as Navigator & { connection?: { type?: string; saveData?: boolean } }).connection

/** « Économiseur de données » d'Android : on ne télécharge rien de plus. */
export function savesData(): boolean {
  return connection()?.saveData === true
}

/** Réseau mobile (données comptées) : on attend le Wi-Fi pour télécharger toutes les pochettes. */
export function onMeteredNetwork(): boolean {
  return savesData() || connection()?.type === 'cellular' || (isIosApp() && iosMetered)
}
