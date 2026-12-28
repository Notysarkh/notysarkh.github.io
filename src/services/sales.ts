import { db, newId } from '../db/database'
import type { Cd, SoldItem } from '../db/types'
import { setDigital } from './digital'
import { saveSetting, settings } from './settings'
import { closeGaps } from './shelfGaps'

// Ventes : un objet vendu quitte la collection (il ne compte plus, ni dans le rangement, ni dans les statistiques
// de la collection) et rejoint l'historique des ventes, avec son prix de vente. Le bénéfice = vendu − payé.
// La vente peut être annulée : l'objet revient dans la collection (sans sa place dans les meubles).

/** Vend un objet : il sort de la collection et entre dans l'historique des ventes. */
export async function sellItem(id: string, sale: { price?: number; to?: string; at?: number }): Promise<SoldItem | undefined> {
  const cd = await db.cds.get(id)
  if (!cd) return undefined
  // Ni sa place dans les meubles, ni son prêt. Ta photo est gardée : elle revient si la vente est annulée.
  const { location: _location, shelvedAt: _shelved, loan: _loan, forTrade: _trade, ...rest } = cd
  // Aussi en numérique : l'objet est vendu, l'exemplaire numérique reste à moi. La vente prend un autre identifiant,
  // sinon la synchro du foyer retirerait la fiche restée (ou oublierait la vente).
  const kept = rest.digital && !rest.digital.only ? rest.digital : undefined
  const record: SoldItem = {
    item: { ...(JSON.parse(JSON.stringify(rest)) as Cd), ...(kept ? { id: newId() } : {}) },
    ...(kept ? { digitalOf: id } : {}),
    ...(sale.price != null ? { price: sale.price } : {}),
    ...(sale.to?.trim() ? { to: sale.to.trim() } : {}),
    soldAt: sale.at ?? Date.now(),
  }
  await saveSetting('soldItems', [record, ...settings.soldItems.filter((s) => s.item.id !== id)])
  if (kept) await setDigital(id, { ...kept, only: true })
  else {
    await db.cds.delete(id)
    await closeGaps([cd.location])
  }
  return record
}

/** Annule une vente : l'objet revient dans la collection (à ranger de nouveau). Renvoie de quoi remettre la vente. */
export async function cancelSale(id: string): Promise<(() => Promise<void>) | undefined> {
  const at = settings.soldItems.findIndex((s) => s.item.id === id)
  if (at < 0) return undefined
  const record = JSON.parse(JSON.stringify(settings.soldItems[at])) as SoldItem
  const back = record.digitalOf ?? id
  const now = await db.cds.get(back)
  const absent = !now
  // Vendu alors que je l'ai aussi en numérique : sa fiche était restée, elle redevient aussi un objet.
  const digital = now?.digital?.only ? now.digital : undefined
  if (absent) await db.cds.add({ ...record.item, id: back, updatedAt: Date.now() })
  else if (digital) {
    await db.cds.update(back, {
      digital: { stores: [...digital.stores] },
      noBox: record.item.noBox,
      condition: record.item.condition,
      region: record.item.region,
      updatedAt: Date.now(),
    })
  }
  await saveSetting(
    'soldItems',
    settings.soldItems.filter((s) => s.item.id !== id),
  )
  return async () => {
    if (absent) await db.cds.delete(back)
    else if (digital) await setDigital(back, digital)
    const list = settings.soldItems.filter((s) => s.item.id !== id)
    list.splice(at, 0, record)
    await saveSetting('soldItems', JSON.parse(JSON.stringify(list)))
  }
}

/** Bénéfice d'une vente (vendu − payé), si les deux prix sont connus. */
export function saleProfit(s: Pick<SoldItem, 'price' | 'item'>): number | undefined {
  const paid = s.item.purchase?.price
  return s.price != null && paid != null ? Math.round((s.price - paid) * 100) / 100 : undefined
}

export interface SalesSummary {
  count: number
  /** Total encaissé. */
  revenue: number
  /** Ventes dont on connaît le prix payé ET le prix de vente. */
  withBoth: number
  /** Bénéfice sur ces ventes-là. */
  profit: number
  /** Ventes de l'année en cours. */
  thisYear: { count: number; revenue: number; profit: number }
}

export function salesSummary(list: SoldItem[], now = Date.now()): SalesSummary {
  const year = new Date(now).getFullYear()
  const r: SalesSummary = { count: 0, revenue: 0, withBoth: 0, profit: 0, thisYear: { count: 0, revenue: 0, profit: 0 } }
  for (const s of list) {
    const p = saleProfit(s)
    const recent = new Date(s.soldAt).getFullYear() === year
    r.count++
    r.revenue += s.price ?? 0
    if (p != null) {
      r.withBoth++
      r.profit += p
    }
    if (recent) {
      r.thisYear.count++
      r.thisYear.revenue += s.price ?? 0
      r.thisYear.profit += p ?? 0
    }
  }
  const round = (n: number) => Math.round(n * 100) / 100
  r.revenue = round(r.revenue)
  r.profit = round(r.profit)
  r.thisYear.revenue = round(r.thisYear.revenue)
  r.thisYear.profit = round(r.thisYear.profit)
  return r
}

/** Fusion de deux historiques (import d'une sauvegarde) : chaque objet vendu une seule fois, la vente la plus récente. */
export function mergeSales(mine: SoldItem[], theirs: SoldItem[]): SoldItem[] {
  const byId = new Map<string, SoldItem>()
  for (const s of [...mine, ...theirs]) {
    if (!s?.item?.id) continue
    const prev = byId.get(s.item.id)
    if (!prev || s.soldAt > prev.soldAt) byId.set(s.item.id, s)
  }
  return [...byId.values()].sort((a, b) => b.soldAt - a.soldAt)
}

/** Prête un objet (à qui, depuis aujourd'hui). */
export async function lendItem(id: string, to: string, at = Date.now()): Promise<void> {
  await db.cds.update(id, { loan: { to: to.trim(), at }, updatedAt: Date.now() })
}
