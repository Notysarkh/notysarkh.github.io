import { createApp } from 'vue'
import './assets/fonts/instrument-sans.css'
import App from './App.vue'
import { router } from './router'
import { followOtherWindows, loadSettings, settings } from './services/settings'
import { restoreBrocante } from './services/brocanteStore'
import { watchSaveErrors } from './services/saveError'
import { setLanguage } from './services/languageDefaults'
import { recoverQueue } from './services/scanQueue'
import { requestPersistentStorage } from './db/database'
import { startPerfMonitoring } from './services/perf'
import { startAppearance } from './services/appearance'
import { listenForPreloadErrors, reloadOnNewVersion } from './services/updates'
import { rememberPlayApp } from './services/support'
import { startValueHistory } from './services/valueHistory'
import { listenForInstall } from './services/install'
import { Capacitor } from '@capacitor/core'
import { registerPhoneReader, warmUpPhotoReading } from './services/photoReader'
import { allItemsNow, setItemsBusy, useAllItems } from './services/allItems'
import { keepMissingCovers, startCoverKeeping, warmCovers } from './services/coverCache'
import { enrichJob, resumeEnrichIfInterrupted, startEnrichAtOpening } from './services/enrichJob'
import { retryAdditions, startAutoGaps } from './services/autoGaps'
import { gapsJob, resumeOnlineGapsIfInterrupted } from './services/gapsOnline'
import { longWorks } from './services/longWork'
import { startFoldable } from './services/foldable'
import { startIncomingFiles, startShortcuts } from './services/native'
import { startWatchedHere } from './services/openMedia'
import { startReleaseChecks } from './services/releases'
import { watchNativeVisibility } from './lib/appVisible'
import { watchNetworkKind } from './lib/metered'
import './styles.css'

// Point de départ de l'appli : on charge les réglages, puis on affiche l'interface.
async function start() {
  // Nouvelle version mise en ligne pendant l'ouverture : on la charge aussitôt.
  reloadOnNewVersion()
  listenForPreloadErrors()
  // Le navigateur annonce très tôt qu'il peut installer l'appli (bouton « Installer » sur l'accueil).
  listenForInstall()
  // Appli Google Play ou site ? (le bouton « Offrir un café » n'existe que sur le site)
  rememberPlayApp()
  startPerfMonitoring()
  // Applis Android et iPhone : la lecture des photos sur le téléphone (sans clé) est proposée sur tous les écrans.
  if (Capacitor.isNativePlatform())
    registerPhoneReader(async (dataUrl, media, hint) =>
      (await import('./services/mlkitOcr')).readItemsWithoutKey(dataUrl, media, 'auto', hint),
    )
  await loadSettings()
  followOtherWindows()
  // La collection, puis ses vignettes, se préparent pendant que l'accueil s'affiche.
  setItemsBusy(() => enrichJob.running || gapsJob.running || longWorks.length > 0)
  useAllItems()
  void warmCovers()
  await restoreBrocante()
  startAppearance()
  // Appli en anglais : les thèmes et meubles encore à leur nom par défaut prennent leur nom anglais (sans effet s'ils l'ont déjà).
  if (settings.language === 'en') await setLanguage('en')
  const app = createApp(App)
  watchSaveErrors(app)
  app.use(router).mount('#app')
  // Téléphone pliant : la page garde sa place quand on le plie ou le déplie.
  startFoldable()
  // Lecture offerte : la vérification anti-robot (lente sur certains téléphones) se prépare dès l'ouverture.
  warmUpPhotoReading()
  if (Capacitor.isNativePlatform()) {
    const { needsNativeWelcome } = await import('./services/transfer')
    const { localBackupCount } = await import('./services/autoBackup')
    // Nouveau téléphone : la sauvegarde Google ou iCloud a remis une copie de la collection, on la propose d'abord.
    if (await needsNativeWelcome(await localBackupCount())) await router.replace('/bienvenue-appli')
    // Fichiers reçus par « Partager > MediaMwa » (transfert, foyer, collection d'un proche).
    startIncomingFiles(router)
    // Raccourcis de l'icône (appui long) : Scanner, Brocante, Chercher.
    void startShortcuts(router)
    void startWatchedHere()
    // Recherches longues : elles continuent quand l'appli est réduite (notification permanente).
    ;(await import('./services/backgroundWork')).startBackgroundWork()
    void watchNativeVisibility()
    // iPhone : Wi-Fi ou données comptées (les pochettes d'avance attendent le Wi-Fi).
    watchNetworkKind(() => {
      void keepMissingCovers()
      retryAdditions()
    })
    // « Vu » de Jellyfin, si la personne a choisi de les reprendre tout seuls.
    void import('./services/jellyfinSeen').then((m) => m.startJellyfinSeen())
    // Sauvegarde auto (fichier choisi une fois, Drive…) et copie pour la sauvegarde Google du téléphone.
    void import('./services/autoBackup').then((m) => m.startAutoBackup())
  }
  // Pochettes gardées sur l'appareil (hors ligne), en tâche de fond.
  startCoverKeeping()
  // « À remplir » interrompu (appli fermée ou arrêtée par Android) : il reprend tout seul.
  resumeEnrichIfInterrupted()
  // Sinon, ce qui manque aux fiches est cherché à chaque ouverture (Wi-Fi seulement).
  startEnrichAtOpening()
  // « Chercher en ligne » de Mes manques interrompu : il reprend aussi tout seul (les artistes déjà vérifiés sont sautés).
  resumeOnlineGapsIfInterrupted(() => allItemsNow())
  // Après des ajouts, leurs manques sont cherchés tout seuls (Wi-Fi seulement).
  startAutoGaps()
  // Reprend les identifications laissées en suspens à la dernière fermeture.
  void recoverQueue()
  // Demande au navigateur de ne pas effacer nos données.
  void requestPersistentStorage()
  // Nouveautés de tes séries (tomes, saisons, jeux, films) : vérifiées toutes seules, sans clé, au plus une fois par jour.
  startReleaseChecks(() => allItemsNow())
  // Les écrans les plus ouverts se chargent d'avance, pour s'afficher dès le premier appui.
  setTimeout(() => {
    for (const name of ['collection', 'cd', 'scan', 'envies', 'brocante']) {
      const screen = router.resolve(name === 'cd' ? { name, params: { id: '-' } } : { name }).matched[0]?.components?.default
      if (typeof screen === 'function') void (screen as () => Promise<unknown>)().catch(() => {})
    }
  }, 1500)
  // Infos de TMDB : rafraîchies à 5 mois, effacées à 6 (ses conditions).
  setTimeout(() => void import('./services/titleInfo').then((m) => m.forgetOldTitles()).catch(() => {}), 4000)
  setTimeout(() => void import('./services/filmDetails').then((m) => m.keepTmdbFresh()).catch(() => {}), 4000)
  setTimeout(() => void import('./services/sagas').then((m) => m.forgetOldSagas()).catch(() => {}), 4000)
  // Valeur de la collection relevée chaque mois (courbe des Statistiques).
  startValueHistory()
  // Lecture sans clé PaddleOCR retirée (13/12/2026) : son moteur et ses modèles (≈ 25 Mo) libèrent la place.
  if (typeof caches !== 'undefined') void caches.delete('lecture-sans-cle').catch(() => {})
}

declare global {
  interface Window {
    /** Écran « MediaMwa ne démarre pas » (index.html). */
    __mmStartFailed?: (err: unknown) => void
  }
}

// Démarrage en échec (base illisible, stockage plein…) : l'écran d'erreur s'affiche tout de suite,
// avec le message, au lieu d'un écran blanc (puis de l'écran d'erreur au bout de 10 s).
start().catch((err: unknown) => {
  console.error(err)
  window.__mmStartFailed?.(err)
})
