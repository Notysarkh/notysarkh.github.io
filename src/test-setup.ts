import 'fake-indexeddb/auto'
// Tests : l'appli est réglée comme en France (sources françaises d'abord, euros), quelle que soit la langue de la
// machine qui les lance (la mise en ligne tourne sur une machine en anglais, qui choisirait sinon US et dollars).
Object.defineProperty(globalThis, 'navigator', {
  value: { language: 'fr-FR', languages: ['fr-FR'], onLine: true, userAgent: 'vitest' },
  configurable: true,
  writable: true,
})

// L'appli s'ouvre en anglais par défaut ; les tests vérifient les textes français (la langue d'écriture du code).
const { settings } = await import('./services/settings')
settings.language = 'fr'
