import { watch } from 'vue'
import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core'
import { settings, type Appearance } from './settings'

// Apparence claire ou sombre. Le choix est recopié dans le stockage du navigateur pour que la toute
// première image de l'appli soit déjà dans la bonne couleur (voir le petit script de index.html) :
// les réglages, eux, arrivent un instant plus tard.

const STORAGE_KEY = 'mediamwa-appearance'
/** Couleur de la barre d'état du téléphone : celle du fond de l'appli. */
const BAR_COLOR = { light: '#ffffff', dark: '#0c0c0f' }

/** Module maison de l'appli Android : garde le mode pour l'écran de démarrage suivant (Android 13 et plus). */
const SplashTheme = registerPlugin<{ set(o: { mode: Appearance }): Promise<void> }>('SplashTheme')

const darkQuery = typeof matchMedia === 'undefined' ? undefined : matchMedia('(prefers-color-scheme: dark)')

function isDark(a: Appearance): boolean {
  return a === 'sombre' || (a === 'auto' && !!darkQuery?.matches)
}

function apply(a: Appearance) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (a === 'auto') delete root.dataset.theme
  else root.dataset.theme = a === 'sombre' ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOR[isDark(a) ? 'dark' : 'light'])
  // Site installé (Android) : la barre de gestes prend la couleur du manifeste, un par mode (vite.config.ts). Chrome ne le
  // relit qu'une fois par jour environ. Sur un téléphone (data-phone, index.html), le manifeste garde l'appli debout. Pas de manifeste dans les applis Android et iPhone.
  document
    .querySelector('link[rel="manifest"]')
    ?.setAttribute('href', `/manifest${root.dataset.phone ? '-telephone' : ''}${a === 'auto' ? '' : `-${a}`}.webmanifest`)
  // Appli Android native : icônes de la barre d'état claires sur fond sombre, foncées sur fond clair.
  if (Capacitor.isNativePlatform())
    void SystemBars.setStyle({ style: isDark(a) ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {})
  if (Capacitor.isNativePlatform()) void SplashTheme.set({ mode: a }).catch(() => {})
  try {
    localStorage.setItem(STORAGE_KEY, a)
  } catch {
    // Stockage indisponible (navigation privée) : l'appli suivra le téléphone au démarrage.
  }
}

/** Applique l'apparence choisie, et la suit quand elle change (ou quand le téléphone change, en auto). */
export function startAppearance() {
  watch(() => settings.appearance, apply, { immediate: true })
  darkQuery?.addEventListener('change', () => apply(settings.appearance))
}
