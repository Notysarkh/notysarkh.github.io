import { db, itemsOf } from '../db/database'
import type { Cd, MarketPrice } from '../db/types'
import { isDigitalOnly } from '../lib/digital'
import { mediaOf } from '../lib/media'
import { HttpError } from '../lib/throttle'
import * as discogs from './discogs'
import { settings } from './settings'
import { locale } from '../i18n'

// Valeur des disques (musique) sur le marché Discogs (étude du 17/11/2026, phase 1) :
// - avec ton jeton (Discogs refuse toute demande sans jeton depuis décembre 2026) : prix le plus bas en vente
//   (dans la monnaie choisie dans les Réglages) et nombre d'exemplaires en vente ;
// - avec ton jeton ET tes paramètres de vendeur remplis sur Discogs : prix conseillé pour un exemplaire
//   en état « Very Good (VG) », sinon « Good Plus (G+) », sinon « Good (G) » (choix de l'utilisateur du 09/12/2026).
//   Le prix médian des ventes, affiché sur le site Discogs, n'est pas fourni par son API officielle.
// « Ma valeur », saisie à la main sur la fiche (tous univers), passe avant l'estimation.

/** États retenus pour le prix conseillé, dans l'ordre de préférence. */
export const SUGGESTED_CONDITIONS = ['Very Good (VG)', 'Good Plus (G+)', 'Good (G)']
/** Version de cette règle : un prix conseillé enregistré avec une règle plus ancienne est remis à jour. */
export const SUGGESTED_RULE = 2

/** Le prix conseillé retenu parmi ceux de Discogs (un par état). */
export function pickSuggestion(all: discogs.DgPriceSuggestions): { condition: string; value: number; currency: string } | undefined {
  for (const condition of SUGGESTED_CONDITIONS) {
    const s = all[condition]
    if (s && s.value > 0) return { condition, value: Math.round(s.value * 100) / 100, currency: s.currency }
  }
  return undefined
}

/** Abréviation d'un état Discogs : « Very Good (VG) » → « VG ». */
export const conditionShort = (condition?: string) => condition?.match(/\(([^)]+)\)\s*$/)?.[1] ?? condition ?? ''

export interface Estimate {
  value: number
  currency: string
  source: 'moi' | 'conseille' | 'plus-bas'
  /** État du prix conseillé (« VG », « G+ », « G »). */
  condition?: string
}

/** La valeur retenue d'un objet : la tienne, sinon le prix conseillé, sinon le prix le plus bas. */
export function estimatedValue(cd: Pick<Cd, 'myValue' | 'market' | 'digital'>): Estimate | undefined {
  // Un fichier ou un achat en ligne ne se revend pas.
  if (isDigitalOnly(cd)) return undefined
  // Les montants saisis sont dans la monnaie de la collection (Réglages → Pays et monnaie).
  if (cd.myValue != null) return { value: cd.myValue, currency: settings.currency, source: 'moi' }
  const m = cd.market
  if (m?.suggested != null && m.suggestedCondition && SUGGESTED_CONDITIONS.includes(m.suggestedCondition))
    return {
      value: m.suggested,
      currency: m.suggestedCurrency ?? 'EUR',
      source: 'conseille',
      condition: conditionShort(m.suggestedCondition),
    }
  if (m?.lowest != null) return { value: m.lowest, currency: m.lowestCurrency ?? 'EUR', source: 'plus-bas' }
  return undefined
}

/** Montant lisible : « 12,50 € », « 8,00 $US » (par défaut dans la monnaie de la collection). */
export function money(value: number, currency: string = settings.currency): string {
  return new Intl.NumberFormat(locale(), { style: 'currency', currency, maximumFractionDigits: value >= 100 ? 0 : 2 }).format(value)
}

/** Valeur totale d'une liste (dans la monnaie de la collection ; les prix en autre monnaie sont comptés à part). */
export function totalValue(cds: Cd[]): { sum: number; counted: number; other: number } {
  let sum = 0
  let counted = 0
  let other = 0
  for (const cd of cds) {
    const e = estimatedValue(cd)
    if (!e) continue
    if (e.currency === settings.currency) {
      sum += e.value
      counted++
    } else other++
  }
  return { sum, counted, other }
}

/** Prix à chercher : jamais cherché, ou prix conseillé choisi selon une ancienne règle (VG+, puis G seul). */
export function needsPrice(cd: Cd): boolean {
  if (isDigitalOnly(cd)) return false
  return !cd.market?.at || (cd.market.suggested != null && cd.market.suggestedRule !== SUGGESTED_RULE)
}

/** Ce disque peut-il avoir un prix Discogs (jeton, et édition connue ou code-barres à chercher) ? */
export function canPrice(cd: Cd): boolean {
  return mediaOf(cd) === 'cd' && discogs.hasDiscogsToken() && (!!cd.discogsReleaseId || !!cd.barcode)
}

/** État partagé pendant une mise à jour : les prix conseillés ne sont demandés que s'ils sont accessibles. */
export interface PriceRun {
  suggestions: 'inconnu' | 'ok' | 'refuse'
}

/** Prix d'un disque : on retrouve son édition Discogs (par le code-barres) si besoin, puis on lit le marché. */
export async function priceFor(cd: Cd, run: PriceRun): Promise<Partial<Cd>> {
  let releaseId = cd.discogsReleaseId
  if (!releaseId && cd.barcode && discogs.hasDiscogsToken()) {
    releaseId = (await discogs.searchByBarcode(cd.barcode)).find((r) => r.type === 'release')?.id
  }
  const at = Date.now()
  if (!releaseId || !discogs.hasDiscogsToken()) return { market: { at } }
  const stats = await discogs.marketStats(releaseId)
  const market: MarketPrice = {
    lowest: stats.lowest_price?.value,
    lowestCurrency: stats.lowest_price?.currency,
    forSale: stats.num_for_sale,
    at,
  }
  if (discogs.hasDiscogsToken() && run.suggestions !== 'refuse') {
    try {
      const s = pickSuggestion(await discogs.priceSuggestions(releaseId))
      run.suggestions = 'ok'
      if (s) {
        market.suggested = s.value
        market.suggestedCurrency = s.currency
        market.suggestedCondition = s.condition
        market.suggestedRule = SUGGESTED_RULE
      }
    } catch (e) {
      // Paramètres de vendeur pas remplis (ou jeton refusé) : on n'insiste pas pour les disques suivants.
      if (e instanceof HttpError && (e.status === 401 || e.status === 403)) run.suggestions = 'refuse'
    }
  }
  return { discogsReleaseId: releaseId, market }
}

export interface PricesProgress {
  done: number
  total: number
  found: number
  suggestions: PriceRun['suggestions']
  /** Pause imposée par Discogs (trop de demandes en une minute) : reprise à cette heure. */
  pausedUntil?: number
}

/**
 * Discogs limite le nombre de demandes par minute (mesuré le 17/11/2026 : 25 par minute sans jeton).
 * Au-delà, il répond « 429 » SANS l'autorisation qui permet à une page web de lire la réponse :
 * le navigateur ne voit alors qu'une erreur réseau. On traite donc les deux comme « trop de demandes ».
 */
export function isRateLimited(e: unknown, online = typeof navigator === 'undefined' || navigator.onLine): boolean {
  if (e instanceof HttpError) return e.status === 429
  return online && e instanceof Error && /Pas de réponse du service/.test(e.message)
}

/** Pause après un refus de Discogs (un peu plus d'une minute, le temps que sa fenêtre se vide). */
const RATE_PAUSE_MS = 62_000
/** Rythme prudent ensuite : 25 demandes par minute au plus (2,5 s par demande). */
const SAFE_MS_PER_REQUEST = 2500
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Met à jour le prix des disques (musique) : tous, ou seulement ceux qui n'en ont jamais eu (`onlyMissing`). */
export async function refreshPrices(
  onProgress: (p: PricesProgress) => void,
  options: { shouldStop?: () => boolean; onlyMissing?: boolean; since?: number } = {},
): Promise<PricesProgress> {
  // since : reprise d'une mise à jour interrompue, sans relire les prix déjà relus depuis.
  const items = (await itemsOf('cd')).filter(
    (c) => canPrice(c) && (!options.onlyMissing || needsPrice(c)) && !(options.since && (c.market?.at ?? 0) >= options.since),
  )
  const run: PriceRun = { suggestions: 'inconnu' }
  const p: PricesProgress = { done: 0, total: items.length, found: 0, suggestions: run.suggestions }
  onProgress({ ...p })
  /** Rythme prudent : activé au premier refus de Discogs (2 demandes par disque avec le jeton). */
  let slow = false
  for (const cd of items) {
    if (options.shouldStop?.()) break
    for (let attempt = 0; attempt < 3; attempt++) {
      const started = Date.now()
      try {
        const changes = await priceFor(cd, run)
        if (changes.market?.lowest != null || changes.market?.suggested != null) p.found++
        await db.cds.update(cd.id, JSON.parse(JSON.stringify({ ...changes, updatedAt: Date.now() })))
        if (slow) {
          // Une ou deux demandes par disque : on attend de quoi rester sous 25 par minute.
          const requests = discogs.hasDiscogsToken() && run.suggestions !== 'refuse' ? 2 : 1
          await sleep(Math.max(0, requests * SAFE_MS_PER_REQUEST - (Date.now() - started)))
        }
        break
      } catch (e) {
        if (!isRateLimited(e)) break // Discogs injoignable pour ce disque : il garde son ancien prix.
        // Trop de demandes : pause d'une minute (affichée), rythme prudent, puis on réessaie ce disque.
        slow = true
        p.pausedUntil = Date.now() + RATE_PAUSE_MS
        onProgress({ ...p })
        for (let waited = 0; waited < RATE_PAUSE_MS && !options.shouldStop?.(); waited += 1000) await sleep(1000)
        p.pausedUntil = undefined
        if (options.shouldStop?.()) break
      }
    }
    p.done++
    p.suggestions = run.suggestions
    onProgress({ ...p })
  }
  return p
}
