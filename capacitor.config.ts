import type { CapacitorConfig } from '@capacitor/cli'

// Appli Android de Google Play (2.0) : le même code Vue, dans une vraie appli (Capacitor), pour lire les photos sur le
// téléphone (ML Kit, sans clé). Même nom de paquet et même clé que l'ancienne appli (TWA) : c'est une mise à jour.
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
}

export default config
