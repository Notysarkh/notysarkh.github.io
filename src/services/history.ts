import { db } from '../db/database'
import type { Cd } from '../db/types'
import { mediaOf, type MediaKind } from '../lib/media'
import { fmtDate, fmtMonth, t } from '../i18n'

// Historique : les fois où je l'ai vu, lu, écouté ou joué.
// - enjoyedAt : dates exactes (bouton « Lu / Vu / Écouté / Joué ce soir ») ;
// - enjoyedPast : souvenirs plus anciens, dont on ne se rappelle que l'année (« 2015 ») ou le mois (« 2021-03 »).

export interface Enjoyment {
  kind: 'exact' | 'past'
  /** Valeur enregistrée : la date (exacte) ou « 2015 » / « 2021-03 » (passée). */
  value: number | string
  year: number
  /** Mois de 1 à 12, si connu. */
  month?: number
  /** Moment qui la représente, pour trier et pour « oublié depuis longtemps » : la date exacte, sinon le milieu de la
   *  période (jamais dans le futur). */
  at: number
}

/** « 2015 » ou « 2021-03 » → année et mois ; rien si la valeur est illisible. */
export function parsePast(value: string): { year: number; month?: number } | undefined {
  const m = /^(\d{4})(?:-(\d{2}))?$/.exec(value)
  if (!m) return undefined
  const year = Number(m[1])
  const month = m[2] ? Number(m[2]) : undefined
  if (month != null && (month < 1 || month > 12)) return undefined
  return { year, month }
}

const pastValue = (year: number, month?: number): string => (month ? `${year}-${String(month).padStart(2, '0')}` : String(year))

function pastAt(year: number, month: number | undefined, now: number): number {
  const at = month ? new Date(year, month - 1, 15, 12).getTime() : new Date(year, 6, 1, 12).getTime()
  return Math.min(at, now)
}

/** Toutes les fois, de la plus ancienne à la plus récente. */
export function enjoymentsOf(cd: Cd, now = Date.now()): Enjoyment[] {
  const list: Enjoyment[] = (cd.enjoyedAt ?? []).map((at) => {
    const d = new Date(at)
    return { kind: 'exact', value: at, year: d.getFullYear(), month: d.getMonth() + 1, at }
  })
  for (const value of cd.enjoyedPast ?? []) {
    const p = parsePast(value)
    if (p) list.push({ kind: 'past', value, year: p.year, month: p.month, at: pastAt(p.year, p.month, now) })
  }
  return list.sort((a, b) => a.at - b.at)
}

export const enjoyCount = (cd: Cd): number => (cd.enjoyedAt?.length ?? 0) + (cd.enjoyedPast?.length ?? 0)

/** « le 09/12/2026 », « en mars 2021 », « en 2015 ». */
export function whenLabel(e: Enjoyment): string {
  if (e.kind === 'exact') return t('le {date}', { date: fmtDate(e.at) })
  if (e.month) return t('en {month}', { month: fmtMonth(new Date(e.year, e.month - 1, 15), { month: 'long', year: 'numeric' }) })
  return t('en {year}', { year: e.year })
}

/** Dans la liste d'une année : « 09/12/2026 », « mars », ou rien (l'année seule est connue). */
export function inYearLabel(e: Enjoyment): string {
  if (e.kind === 'exact') return fmtDate(e.at)
  if (e.month) return fmtMonth(new Date(e.year, e.month - 1, 15), { month: 'long' })
  return ''
}

/** Ajoute une fois passée (année, et mois s'il est connu). Un jeu jamais commencé passe « en cours ». */
export async function addPastEnjoyment(id: string, year: number, month?: number, now = Date.now()): Promise<void> {
  const cd = await db.cds.get(id)
  if (!cd) return
  const changes: Partial<Cd> = { enjoyedPast: [...(cd.enjoyedPast ?? []), pastValue(year, month)], updatedAt: now }
  if (mediaOf(cd) === 'jeu' && (!cd.playStatus || cd.playStatus === 'jamais')) changes.playStatus = 'en_cours'
  await db.cds.update(id, changes)
}

/** Efface une fois (exacte ou passée). */
export async function removeEnjoyment(id: string, e: Enjoyment, now = Date.now()): Promise<void> {
  const cd = await db.cds.get(id)
  if (!cd) return
  if (e.kind === 'exact') {
    const i = (cd.enjoyedAt ?? []).lastIndexOf(e.value as number)
    if (i < 0) return
    const rest = cd.enjoyedAt!.filter((_, j) => j !== i)
    await db.cds.update(id, { enjoyedAt: rest.length ? rest : undefined, updatedAt: now })
  } else {
    const i = (cd.enjoyedPast ?? []).lastIndexOf(e.value as string)
    if (i < 0) return
    const rest = cd.enjoyedPast!.filter((_, j) => j !== i)
    await db.cds.update(id, { enjoyedPast: rest.length ? rest : undefined, updatedAt: now })
  }
}

// --- Écran « Mon historique » ---

interface HistoryEntry {
  cd: Cd
  e: Enjoyment
}
export interface HistoryYear {
  year: number
  entries: HistoryEntry[]
  /** Nombre de fois par univers. */
  byMedia: Map<MediaKind, number>
}

/** Les fois de toute la collection, par année (la plus récente d'abord), chaque année de la plus récente à la plus ancienne. */
export function historyByYear(all: Cd[], media: MediaKind | 'any' = 'any', now = Date.now()): HistoryYear[] {
  const years = new Map<number, HistoryEntry[]>()
  for (const cd of all) {
    if (media !== 'any' && mediaOf(cd) !== media) continue
    for (const e of enjoymentsOf(cd, now)) {
      const entries = years.get(e.year)
      if (entries) entries.push({ cd, e })
      else years.set(e.year, [{ cd, e }])
    }
  }
  return [...years.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, entries]) => {
      // L'année seule connue : en fin d'année (après les dates précises).
      const key = (x: HistoryEntry) => (x.e.kind === 'past' && !x.e.month ? -1 : x.e.at)
      entries.sort((a, b) => key(b) - key(a) || a.cd.title.localeCompare(b.cd.title))
      const byMedia = new Map<MediaKind, number>()
      for (const x of entries) byMedia.set(mediaOf(x.cd), (byMedia.get(mediaOf(x.cd)) ?? 0) + 1)
      return { year, entries, byMedia }
    })
}
