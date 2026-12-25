import type { CapacitorConfig } from '@capacitor/cli'

// Applis Android (Google Play, 2.0) et iPhone / iPad (App Store) : le même code Vue, dans une vraie appli (Capacitor), pour lire
// les photos sur le téléphone, sans clé (ML Kit sur Android, Vision d'Apple sur iPhone : ios/App/App/PhoneOcrPlugin.swift).
// Android : Même nom de paquet et même clé que l'ancienne appli (TWA) : c'est une mise à jour.
// Le site (notysarkh.github.io) reste une PWA, sans changement.
const config: CapacitorConfig = {
  appId: 'io.github.notysarkh.mediamwa',
  appName: 'Mediamwa',
  webDir: 'dist',
  server: {
    // L'appli se présente sous l'adresse du site : les liens « Ma collection » envoyés restent bons, et le relais des
    // lectures offertes (qui n'accepte que le site) la reconnaît. Les fichiers viennent de l'appli, pas d'internet.
    androidScheme: 'https',
    hostname: 'notysarkh.github.io',
  },
  android: { path: 'android' },
  ios: {
    path: 'ios',
    // iPhone : l'adresse de l'appli est capacitor://notysarkh.github.io (Apple réserve https aux vrais sites).
    // Modules repris un par un : ML Kit reste sur Android (absent de Swift Package Manager, et iOS sait déjà lire un texte).
    includePlugins: ['@capacitor/app', '@capacitor/browser', '@capacitor/filesystem', '@capacitor/share'],
    // Pas de rebond ni de fond blanc au démarrage : la couleur de l'appli, claire ou sombre (MainViewController.swift).
    contentInset: 'never',
    // iPad : la page s'affiche à sa vraie taille et se présente comme un iPad, pas comme un Mac.
    preferredContentMode: 'mobile',
  },
}

export default config
