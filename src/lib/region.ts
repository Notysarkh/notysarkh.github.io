// Pays de la collection et monnaie (version internationale, étape 1).
// Les libellés sont en français : ils passent par t() à l'affichage.
// Le pays règle l'ordre des sources (France d'abord, ou US / UK d'abord) et les sites de vente proposés ;
// toutes les sources restent interrogées, quel que soit le pays. La monnaie est celle des montants saisis
// (prix payé, ma valeur, prix max des envies) et des prix Discogs.

export type Country = 'FR' | 'US' | 'GB'
export type Currency = 'EUR' | 'USD' | 'GBP'

export const COUNTRIES: { id: Country; label: string; currency: Currency }[] = [
  { id: 'FR', label: '🇫🇷 France', currency: 'EUR' },
  { id: 'US', label: '🇺🇸 États-Unis', currency: 'USD' },
  { id: 'GB', label: '🇬🇧 Royaume-Uni', currency: 'GBP' },
]

export const CURRENCIES: { id: Currency; label: string; symbol: string }[] = [
  { id: 'EUR', label: 'Euro (€)', symbol: '€' },
  { id: 'USD', label: 'Dollar US ($)', symbol: '$' },
  { id: 'GBP', label: 'Livre sterling (£)', symbol: '£' },
]

/** « € », « $ », « £ » (le code lui-même pour une autre monnaie). */
export function currencySymbol(currency: string): string {
  return CURRENCIES.find((c) => c.id === currency)?.symbol ?? currency
}

/**
 * Pays et monnaie par défaut, d'après les langues du téléphone : anglais des États-Unis → US / $,
 * anglais britannique → UK / £, autre anglais → US / $ ; sinon France / €.
 */
export function defaultRegion(languages: readonly string[]): { country: Country; currency: Currency } {
  for (const raw of languages) {
    const [lang, region] = raw.toLowerCase().split(/[-_]/)
    if (lang === 'fr') return { country: 'FR', currency: 'EUR' }
    if (lang === 'en') {
      if (region === 'gb' || region === 'uk' || region === 'ie') return { country: 'GB', currency: 'GBP' }
      return { country: 'US', currency: 'USD' }
    }
  }
  return { country: 'FR', currency: 'EUR' }
}

/** Langue de l'appli au premier lancement : français si la première langue connue du téléphone est le français, sinon anglais. */
export function defaultLanguage(languages: readonly string[]): 'fr' | 'en' {
  const first = languages.find((l) => /^(fr|en)([-_]|$)/i.test(l)) ?? languages[0] ?? 'fr'
  return /^fr([-_]|$)/i.test(first) ? 'fr' : 'en'
}

/** Langue des titres et résumés demandés à TMDB. */
export function tmdbLanguage(country: Country): string {
  return country === 'US' ? 'en-US' : country === 'GB' ? 'en-GB' : 'fr-FR'
}

/** La France d'abord, ou les sources anglophones d'abord. */
export const frenchFirst = (country: Country) => country === 'FR'
