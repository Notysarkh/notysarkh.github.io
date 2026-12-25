import { Capacitor } from '@capacitor/core'

// Android ou iPhone ? Seulement pour les vraies applis (Capacitor) : le site, même ouvert sur un iPhone, n'est ni l'un ni l'autre.
// Pour « dans une appli ou sur le site ? », utiliser Capacitor.isNativePlatform().

/** Appli iPhone et iPad (App Store). */
export function isIosApp(): boolean {
  return Capacitor.getPlatform() === 'ios'
}

/** La même appli, ouverte sur un iPad (sa page se présente comme « iPad » : preferredContentMode dans capacitor.config.ts). */
export function isIpadApp(): boolean {
  return isIosApp() && /iPad/.test(navigator.userAgent)
}
