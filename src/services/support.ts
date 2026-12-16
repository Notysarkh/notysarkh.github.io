import { Capacitor } from '@capacitor/core'

// « Offrir un café au développeur » : lien vers une page de dons, sur le site seulement.
// Les règles de Google Play interdisent, dans une appli Play, de renvoyer vers un autre moyen
// de paiement que celui de Google : le bouton est donc masqué dans l'appli Play.

/** Page de dons (Ko-fi, Buy Me a Coffee, PayPal…). Vide : le bouton n'apparaît nulle part. */
export const SUPPORT_URL = 'https://www.paypal.me/flobonnet'

/** L'appli Play s'ouvre sur « /?source=play » (android/twa-manifest.json : startUrl). */
const KEY = 'mediamwa-play'

/** À appeler au démarrage : retient, pour cette fenêtre, qu'on est dans l'appli Play. */
export function rememberPlayApp(search = window.location.search, referrer = document.referrer): void {
  const fromPlay = new URLSearchParams(search).get('source') === 'play' || referrer.startsWith('android-app://')
  if (!fromPlay) return
  try {
    // sessionStorage (et non localStorage) : l'appli Play partage le stockage de Chrome,
    // le bouton doit rester visible quand on ouvre le site dans Chrome.
    sessionStorage.setItem(KEY, '1')
  } catch {
    // Stockage indisponible : l'adresse (?source=play) suffit tant qu'elle reste dans la barre.
  }
}

export function isPlayApp(search = window.location.search): boolean {
  // Appli Android native (2.0) : c'est aussi l'appli Google Play.
  if (Capacitor.isNativePlatform()) return true
  if (new URLSearchParams(search).get('source') === 'play') return true
  try {
    return sessionStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/** Le bouton « Offrir un café » s'affiche-t-il ? */
export function showSupport(url = SUPPORT_URL): boolean {
  return !!url && !isPlayApp()
}
