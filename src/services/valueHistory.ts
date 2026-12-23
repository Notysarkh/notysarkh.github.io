import { isAppHidden, onAppVisibility } from '../lib/appVisible'
import { allItemsNow } from './allItems'
import type { Cd, ValuePoint } from '../db/types'
import { MEDIA, mediaOf, type MediaKind } from '../lib/media'
import { totalValue } from './prices'
import { saveSetting, settings } from './settings'

// Valeur de la collection dans le temps : chaque mois, l'appli note la valeur totale de chaque univers
// (la dernière relevée du mois). La valeur vient de « Ma valeur » et des prix Discogs, comme partout ailleurs.
// Relevé au démarrage, quand l'appli passe en arrière-plan et à l'ouverture des Statistiques.

/** « 2026-12 ». */
export function monthKey(time: number): string {
  const d = new Date(time)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/**
 * L'historique avec le relevé du mois en cours pour chaque univers. Renvoie le MÊME tableau si rien n'a changé
 * (rien à enregistrer). Un univers sans aucune valeur n'est pas noté (sauf s'il l'était déjà ce mois-ci).
 */
export function withSnapshot(history: ValuePoint[], cds: Cd[], now: number, currency: string): ValuePoint[] {
  const month = monthKey(now)
  let next = history
  for (const m of MEDIA) {
    const { sum, counted } = totalValue(cds.filter((c) => mediaOf(c) === m.id))
    const prev = next.find((p) => p.month === month && p.media === m.id)
    if (!counted && !prev) continue
    const value = Math.round(sum * 100) / 100
    if (prev && prev.value === value && prev.counted === counted && prev.currency === currency) continue
    next = [...next.filter((p) => p !== prev), { month, media: m.id, value, counted, currency, at: now }]
  }
  return next === history ? history : next.sort((a, b) => a.month.localeCompare(b.month) || a.media.localeCompare(b.media))
}

/** Fusion de deux historiques (import d'une sauvegarde) : un relevé par mois et par univers, le plus récent. */
export function mergeHistory(mine: ValuePoint[], theirs: ValuePoint[]): ValuePoint[] {
  const byKey = new Map<string, ValuePoint>()
  for (const p of [...mine, ...theirs]) {
    if (!p?.month || !p.media || typeof p.value !== 'number') continue
    const k = `${p.month}|${p.media}`
    const prev = byKey.get(k)
    if (!prev || (p.at ?? 0) > (prev.at ?? 0)) byKey.set(k, p)
  }
  return [...byKey.values()].sort((a, b) => a.month.localeCompare(b.month) || a.media.localeCompare(b.media))
}

/** La courbe d'un univers : ses relevés dans la monnaie de la collection, les `months` derniers mois. */
export function historyFor(history: ValuePoint[], media: MediaKind, currency: string, months = 24): ValuePoint[] {
  return history.filter((p) => p.media === media && p.currency === currency).slice(-months)
}

/** Note la valeur du mois en cours (enregistré seulement si elle a changé). */
export async function recordValues(now = Date.now()): Promise<void> {
  const next = withSnapshot(settings.valueHistory, await allItemsNow(), now, settings.currency)
  if (next !== settings.valueHistory) await saveSetting('valueHistory', next)
}

/** Relevés automatiques : peu après le démarrage, puis chaque fois que l'appli passe en arrière-plan. */
export function startValueHistory(): void {
  const run = () => void recordValues().catch((e) => console.error('Relevé de la valeur impossible', e))
  setTimeout(run, 5000)
  onAppVisibility(() => {
    if (isAppHidden()) run()
  })
}

/**
 * La courbe de toute la collection : chaque mois, la somme des relevés des univers (monnaie de la collection).
 * Un univers sans relevé ce mois-là compte pour sa dernière valeur connue (sinon la courbe ferait des trous).
 */
export function historyForAllMedia(history: ValuePoint[], currency: string, months = 24): ValuePoint[] {
  const points = history.filter((p) => p.currency === currency)
  const monthList = [...new Set(points.map((p) => p.month))].sort()
  const last = new Map<MediaKind, ValuePoint>()
  const out: ValuePoint[] = []
  for (const month of monthList) {
    for (const p of points) if (p.month === month) last.set(p.media, p)
    const list = [...last.values()]
    out.push({
      month,
      media: 'cd',
      value: Math.round(list.reduce((s, p) => s + p.value, 0) * 100) / 100,
      counted: list.reduce((n, p) => n + p.counted, 0),
      currency,
      at: Math.max(...list.map((p) => p.at ?? 0)),
    })
  }
  return out.slice(-months)
}
