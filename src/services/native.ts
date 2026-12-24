import { ref } from 'vue'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { Router } from 'vue-router'
import { isHouseholdText } from './household'
import { keepSharedText } from './sharedCollection'
import { db } from '../db/database'

// Applis Android et iPhone (Capacitor, 2.0). Sur le site et dans l'ancienne appli Play, rien de tout ça ne s'active.

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform()
}

/** Adresse du site (Chrome garde la collection de l'ancienne appli Play pour cette adresse). */
export const SITE_URL = 'https://notysarkh.github.io/'

/** Politique de confidentialité : dans une appli, la page du site (le navigateur du téléphone ne peut pas ouvrir un fichier de l'appli). */
export const PRIVACY_URL = `${isNativeApp() ? SITE_URL : './'}confidentialite.html`

/**
 * Ouvre une page du site dans le navigateur du téléphone (onglet Chrome), pas dans l'appli :
 * c'est là que l'ancienne appli Play gardait la collection.
 */
export async function openSiteInBrowser(hash: string): Promise<void> {
  const { Browser } = await import('@capacitor/browser')
  await Browser.open({ url: `${SITE_URL}#${hash}` })
}

/** Referme l'onglet Chrome ouvert par l'appli (sans effet s'il est déjà fermé). */
export async function closeBrowser(): Promise<void> {
  try {
    const { Browser } = await import('@capacitor/browser')
    await Browser.close()
  } catch {
    // Onglet déjà fermé : rien à faire.
  }
}

/** Module maison (IncomingFilePlugin.java sur Android, IncomingFilePlugin.swift sur iPhone) : le fichier reçu par « Partager > Mediamwa ». */
interface IncomingFilePlugin {
  take(): Promise<{ path?: string; name?: string }>
  addListener(event: 'received', cb: () => void): Promise<PluginListenerHandle>
}
const IncomingFile = registerPlugin<IncomingFilePlugin>('IncomingFile')

/** Collection complète arrivée pendant le premier lancement : l'écran « Récupère ta collection » la montre. */
export const pendingTransfer = ref<string | null>(null)

/**
 * Dirige un fichier reçu :
 * - collection complète (transfert, sauvegarde, foyer) et appli encore vide → « Récupère ta collection » ;
 * - sinon → page « Collection partagée », comme sur le site (collection d'un proche, ou fusion avec le foyer).
 */
export async function routeIncomingText(text: string, router: Pick<Router, 'push'>): Promise<void> {
  if (isHouseholdText(text) && (await db.cds.count()) === 0) {
    pendingTransfer.value = text
    await router.push('/bienvenue-appli')
    return
  }
  keepSharedText(text)
  await router.push({ path: '/partage', query: { recu: String(Date.now()) } })
}

async function takeIncoming(router: Router): Promise<void> {
  const { path } = await IncomingFile.take()
  if (!path) return
  // Le fichier est dans le cache de l'appli : la page le lit par l'adresse locale que lui donne Capacitor.
  const text = await (await fetch(Capacitor.convertFileSrc(path))).text()
  void closeBrowser()
  await routeIncomingText(text, router)
}

/** À lancer au démarrage de l'appli native : fichier reçu à l'ouverture, puis à chaque nouveau « Partager ». */
export function startIncomingFiles(router: Router): void {
  if (!isNativeApp()) return
  const check = () => takeIncoming(router).catch((e: unknown) => console.error(e))
  void check()
  void IncomingFile.addListener('received', () => void check())
}

// --- Raccourcis de l'icône (appui long, 2.0 lot C) : android/app/src/main/res/xml/shortcuts.xml ---

/** Écran ouvert par un raccourci (io.github.notysarkh.mediamwa://scan…), ou null si l'adresse n'en est pas un. */
export function shortcutRoute(url: string | undefined): string | null {
  const m = /^io\.github\.notysarkh\.mediamwa:\/\/([a-z]+)/.exec(url ?? '')
  if (!m) return null
  return ({ scan: '/scan', brocante: '/brocante', search: '/?chercher=1' } as Record<string, string>)[m[1]] ?? null
}

/** À lancer au démarrage de l'appli native : raccourci qui a ouvert l'appli, puis ceux choisis quand elle est déjà ouverte. */
export async function startShortcuts(router: Router): Promise<void> {
  if (!isNativeApp()) return
  const { App } = await import('@capacitor/app')
  const go = (url: string | undefined) => {
    const to = shortcutRoute(url)
    // Premier lancement de l'appli native : l'écran « Récupère ta collection » passe d'abord.
    if (to && router.currentRoute.value.name !== 'bienvenue-appli') void router.push(to)
  }
  void App.addListener('appUrlOpen', (e) => go(e.url))
  go((await App.getLaunchUrl())?.url)
}
