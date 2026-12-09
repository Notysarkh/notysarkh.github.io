import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import { loadSettings, settings } from './services/settings'
import { setLanguage } from './services/languageDefaults'
import { recoverQueue } from './services/scanQueue'
import { requestPersistentStorage } from './db/database'
import { startPerfMonitoring } from './services/perf'
import { startAppearance } from './services/appearance'
import { reloadOnNewVersion } from './services/updates'
import { rememberPlayApp } from './services/support'
import { startValueHistory } from './services/valueHistory'
import { listenForInstall } from './services/install'
import { resumeEnrichIfInterrupted } from './services/enrichJob'
import './styles.css'

// Point de départ de l'appli : on charge les réglages, puis on affiche l'interface.
async function start() {
  // Nouvelle version mise en ligne pendant l'ouverture : on la charge aussitôt.
  reloadOnNewVersion()
  // Le navigateur annonce très tôt qu'il peut installer l'appli (bouton « Installer » sur l'accueil).
  listenForInstall()
  // Appli Google Play ou site ? (le bouton « Offrir un café » n'existe que sur le site)
  rememberPlayApp()
  startPerfMonitoring()
  await loadSettings()
  startAppearance()
  // Appli en anglais : les thèmes et meubles encore à leur nom par défaut prennent leur nom anglais (sans effet s'ils l'ont déjà).
  if (settings.language === 'en') await setLanguage('en')
  createApp(App).use(router).mount('#app')
  // « Compléter mes fiches » interrompu (appli fermée ou arrêtée par Android) : il reprend tout seul.
  resumeEnrichIfInterrupted()
  // Reprend les identifications laissées en suspens à la dernière fermeture.
  void recoverQueue()
  // Demande au navigateur de ne pas effacer nos données.
  void requestPersistentStorage()
  // Valeur de la collection relevée chaque mois (courbe des Statistiques).
  startValueHistory()
}

void start()
