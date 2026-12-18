import { ref } from 'vue'
import { Capacitor } from '@capacitor/core'

// Installer l'appli (écran d'accueil du téléphone, ou appli sur PC). Android et PC (Chrome, Edge) : le navigateur
// propose l'installation, on la déclenche d'un bouton. iPhone / iPad : pas de bouton possible, on explique le geste
// (Partager → « Sur l'écran d'accueil »). Installée, l'appli s'ouvre en plein écran, et sur iPhone Safari n'efface
// plus ses données au bout de 7 jours sans visite.

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | undefined
/** Le navigateur accepte d'installer l'appli d'un simple bouton. */
export const canPrompt = ref(false)

/** À lancer au démarrage : le navigateur annonce très tôt qu'il peut installer l'appli. */
export function listenForInstall(): void {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallPromptEvent
    canPrompt.value = true
  })
  addEventListener('appinstalled', () => {
    deferred = undefined
    canPrompt.value = false
  })
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false
  const e = deferred
  deferred = undefined
  canPrompt.value = false
  await e.prompt()
  return (await e.userChoice).outcome === 'accepted'
}

/** L'appli est-elle déjà ouverte comme une appli installée (ou l'appli Google Play) ? */
export function isInstalled(): boolean {
  // Appli Android native (2.0) : déjà une vraie appli.
  if (Capacitor.isNativePlatform()) return true
  return matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

/** iPhone ou iPad (un iPad récent se présente comme un Mac, mais tactile). */
export function isAppleMobile(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)
}

const LATER_KEY = 'mediamwa-install-later'
/** « Plus tard » : on n'en reparle pas avant 30 jours. */
export function installLater(): void {
  localStorage.setItem(LATER_KEY, String(Date.now()))
}
/**
 * iPhone / iPad (audit iOS du 18/12/2026) : Safari efface les données d'un site non installé au bout de 7 jours sans
 * visite. On en reparle donc après 5 jours seulement, avant que la collection ne risque d'être effacée.
 */
export function installPostponed(now = Date.now(), apple = isAppleMobile()): boolean {
  const at = Number(localStorage.getItem(LATER_KEY) ?? 0)
  return now - at < (apple ? 5 : 30) * 24 * 3600 * 1000
}
