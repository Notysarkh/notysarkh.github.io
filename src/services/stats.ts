import type { Cd } from '../db/types'

// Statistiques d'un univers (écran « Statistiques ») : chiffres-clés et répartitions.
// Fonction pure : les libellés (thème, support, mois…) sont fournis par l'écran, dans la langue choisie.

export interface StatBar {
  key: string
  label: string
  n: number
  /** Couleur de la barre (thèmes) ; sinon la couleur principale de l'appli. */
  color?: string
}

export interface MonthBar {
  key: string
  label: string
  /** Nombre d'achats notés ce mois-là. */
  n: number
  /** Total dépensé ce mois-là (monnaie de la collection). */
  spent: number
}

export interface CollectionStats {
  count: number
  addedThisMonth: number
  /** Objets dont le prix payé est noté. */
  bought: number
  spent: number
  spentThisYear: number
  byTheme: StatBar[]
  byDecade: StatBar[]
  byFormat: StatBar[]
  topCreators: StatBar[]
  /** Les 12 derniers mois, du plus ancien au mois en cours. */
  months: MonthBar[]
}

export interface StatsLabels {
  theme: (cd: Cd) => { id: string; name: string; color: string }
  format: (cd: Cd) => string
  /** Artiste ou auteur compté dans « Les plus présents » (undefined = ne compte pas). */
  creator: (cd: Cd) => string | undefined
  decade: (decade: number) => string
  unknownYear: string
  month: (d: Date) => string
  /** Clé du thème « à classer », toujours en dernier. */
  unclassifiedId?: string
}

function countBy(cds: Cd[], keyOf: (cd: Cd) => { key: string; label: string; color?: string } | undefined): StatBar[] {
  const map = new Map<string, StatBar>()
  for (const cd of cds) {
    const k = keyOf(cd)
    if (!k) continue
    const bar = map.get(k.key) ?? { ...k, n: 0 }
    bar.n++
    map.set(k.key, bar)
  }
  return [...map.values()]
}

const byCountDesc = (a: StatBar, b: StatBar) => b.n - a.n || a.label.localeCompare(b.label)

export function collectionStats(cds: Cd[], l: StatsLabels, now = Date.now()): CollectionStats {
  const today = new Date(now)
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1).getTime()
  const yearStart = new Date(today.getFullYear(), 0, 1).getTime()

  const bought = cds.filter((cd) => cd.purchase?.price != null)
  const spentOf = (list: Cd[]) => list.reduce((s, cd) => s + (cd.purchase?.price ?? 0), 0)

  const byTheme = countBy(cds, (cd) => {
    const th = l.theme(cd)
    return { key: th.id, label: th.name, color: th.color }
  }).sort((a, b) => Number(a.key === l.unclassifiedId) - Number(b.key === l.unclassifiedId) || byCountDesc(a, b))

  const byDecade = countBy(cds, (cd) => {
    if (!cd.year) return { key: 'inconnue', label: l.unknownYear }
    const d = Math.floor(cd.year / 10) * 10
    return { key: String(d), label: l.decade(d) }
  }).sort((a, b) => (a.key === 'inconnue' ? 1 : b.key === 'inconnue' ? -1 : Number(a.key) - Number(b.key)))

  const byFormat = countBy(cds, (cd) => {
    const f = l.format(cd)
    return { key: f, label: f }
  }).sort(byCountDesc)

  const topCreators = countBy(cds, (cd) => {
    const c = l.creator(cd)?.trim()
    return c ? { key: c.toLowerCase(), label: c } : undefined
  })
    .sort(byCountDesc)
    .slice(0, 5)

  const months: MonthBar[] = []
  for (let i = 11; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1)
    months.push({ key: `${d.getFullYear()}-${d.getMonth() + 1}`, label: l.month(d), n: 0, spent: 0 })
  }
  for (const cd of bought) {
    const at = cd.purchase?.date
    if (!at) continue
    const d = new Date(at)
    const m = months.find((x) => x.key === `${d.getFullYear()}-${d.getMonth() + 1}`)
    if (!m) continue
    m.n++
    m.spent += cd.purchase?.price ?? 0
  }

  return {
    count: cds.length,
    addedThisMonth: cds.filter((cd) => cd.createdAt >= monthStart).length,
    bought: bought.length,
    spent: spentOf(bought),
    spentThisYear: spentOf(bought.filter((cd) => (cd.purchase?.date ?? 0) >= yearStart)),
    byTheme,
    byDecade,
    byFormat,
    topCreators,
    months,
  }
}
