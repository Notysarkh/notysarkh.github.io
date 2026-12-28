import type { Cd, Digital } from '../db/types'
import { t } from '../i18n'
import type { MediaKind } from './media'
import { normalizeText } from './text'

// « En numérique » (28/12/2026) : l'œuvre est aussi, ou seulement, dans une bibliothèque en ligne (Kindle, Steam…)
// ou dans mes fichiers. Seulement ce qui est à moi (acheté, ou en fichier) : un abonnement n'est pas une possession.

/** Mes propres fichiers (disque, NAS) : un code, traduit à l'affichage. Les services gardent leur nom. */
export const OWN_FILES = 'fichiers'

/** Services proposés dans chaque univers (pas de jeux de société : rien à posséder en ligne). */
const STORES: Record<MediaKind, string[]> = {
  livre: ['Kindle', 'Kobo', 'Apple Books', 'Google Play', OWN_FILES],
  cd: ['iTunes', 'Qobuz', 'Bandcamp', 'Amazon Music', OWN_FILES],
  video: ['Apple TV', 'Prime Video', 'YouTube', 'Canal VOD', OWN_FILES],
  jeu: ['Steam', 'GOG', 'Epic Games', 'PlayStation', 'Xbox', 'Nintendo', OWN_FILES],
  societe: [],
}

/** Autres écritures, dans les exports de Playnite et de GOG Galaxy. */
const ALIASES: Record<string, string> = {
  epic: 'Epic Games',
  'epic games store': 'Epic Games',
  'gog com': 'GOG',
  psn: 'PlayStation',
  'playstation network': 'PlayStation',
  xboxone: 'Xbox',
  'nintendo eshop': 'Nintendo',
}

const STORE_MAX = 30

export const digitalStores = (media: MediaKind): string[] => STORES[media]
export const hasDigital = (media: MediaKind): boolean => STORES[media].length > 0

export const storeLabel = (store: string): string => (store === OWN_FILES ? t('Mes fichiers') : store)
export const storesText = (d: Digital | undefined): string => (d?.stores ?? []).map(storeLabel).join(', ')

/** Pas d'objet : ni place dans les meubles, ni prêt, ni vente, ni code-barres à chercher. */
export const isDigitalOnly = (cd: { digital?: Digital }): boolean => !!cd.digital?.only

const storeKey = (store: string) => normalizeText(store)

/** Nom de service tapé ou lu dans un fichier : son écriture habituelle (« steam » → « Steam »), vide si rien d'utile. */
export function cleanStore(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, STORE_MAX).trim()
  if (!name) return ''
  const key = storeKey(name)
  if (['mes fichiers', 'my files', OWN_FILES].includes(key)) return OWN_FILES
  if (ALIASES[key]) return ALIASES[key]
  return (
    Object.values(STORES)
      .flat()
      .find((s) => storeKey(s) === key) ?? name
  )
}

export const hasStore = (d: Digital | undefined, store: string): boolean => !!d?.stores.some((s) => storeKey(s) === storeKey(store))

export function withStore(d: Digital | undefined, store: string): Digital | undefined {
  const name = cleanStore(store)
  if (!name || hasStore(d, name)) return d
  return { ...d, stores: [...(d?.stores ?? []), name] }
}

/** Sans ce service ; `undefined` s'il n'en reste aucun (la fiche redevient un objet). */
export function withoutStore(d: Digital | undefined, store: string): Digital | undefined {
  const stores = (d?.stores ?? []).filter((s) => storeKey(s) !== storeKey(store))
  return stores.length ? { ...d, stores } : undefined
}

/** Étiquette courte des listes : « Kindle » (numérique seul), « + Kobo » (en plus de l'objet). */
export function digitalBadge(cd: Pick<Cd, 'digital'>): string {
  const text = storesText(cd.digital)
  return text && !isDigitalOnly(cd) ? `+ ${text}` : text
}

/** Services utilisés, du plus au moins fourni. */
export function storeCounts(items: Pick<Cd, 'digital'>[]): { store: string; n: number }[] {
  const n = new Map<string, number>()
  for (const cd of items) for (const s of cd.digital?.stores ?? []) n.set(s, (n.get(s) ?? 0) + 1)
  return [...n].map(([store, count]) => ({ store, n: count })).sort((a, b) => b.n - a.n || a.store.localeCompare(b.store))
}
