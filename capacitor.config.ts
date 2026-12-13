import type { CapacitorConfig } from '@capacitor/cli'

// Appli Android Capacitor (ESSAI) : le même code Vue, dans une vraie appli, pour tester la lecture de texte
// ML Kit (rapide, sur le téléphone, sans clé). Paquet SÉPARÉ de l'appli Google Play (TWA, dossier android/) :
// elle s'installe à côté, sans rien toucher. Construite par GitHub (.github/workflows/android-essai.yml).
const config: CapacitorConfig = {
  appId: 'io.github.notysarkh.mediamwa.essai',
  appName: 'Mediamwa essai',
  webDir: 'dist',
  android: { path: 'android-essai' },
}

export default config
