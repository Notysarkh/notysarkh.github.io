import Dexie, { type EntityTable } from 'dexie'
import { Capacitor } from '@capacitor/core'
import type { Cd } from '../db/types'
import { db } from '../db/database'

// Pochettes gardées sur le téléphone (2.0, lot B) : une petite vignette de chaque pochette de la collection,
// pour les voir hors ligne et ne plus dépendre des sites d'images. Base à part (« mediamwa-pochettes ») :
// elle ne part pas dans la sauvegarde (on la retrouve en ligne), et l'effacer ne touche pas à la collection.
// Les photos prises soi-même (coverPhoto) sont déjà sur le téléphone : rien à faire pour elles.

interface Thumb {
  url: string
  blob: Blob
  at: number
}
interface Failure {
  url: string
  at: number
}

export const coverDb = new Dexie('mediamwa-pochettes') as Dexie & {
  thumbs: EntityTable<Thumb, 'url'>
  failures: EntityTable<Failure, 'url'>
}
coverDb.version(1).stores({ thumbs: 'url', failures: 'url' })

/** Côté le plus long d'une vignette (≈ 10-20 Ko en JPEG). */
export const THUMB_SIZE = 300
/** Image qui n'a pas pu être gardée : on ne réessaie pas avant 7 jours. */
export const RETRY_AFTER_MS = 7 * 86_400_000

const objectUrls = new Map<string, string>()
let known: Promise<Set<string>> | null = null

function knownUrls(): Promise<Set<string>> {
  known ??= coverDb.thumbs
    .toCollection()
    .primaryKeys()
    .then((keys) => new Set(keys as string[]))
    .catch(() => new Set<string>())
  return known
}

/** Adresse locale de la vignette gardée pour cette image, ou undefined. */
export async function cachedCoverUrl(url: string): Promise<string | undefined> {
  if (!url || url.startsWith('data:') || url.startsWith('blob:')) return undefined
  const hit = objectUrls.get(url)
  if (hit) return hit
  if (!(await knownUrls()).has(url)) return undefined
  const row = await coverDb.thumbs.get(url).catch(() => undefined)
  if (!row) return undefined
  const local = URL.createObjectURL(row.blob)
  objectUrls.set(url, local)
  return local
}

/** Une fiche dont la pochette vient d'internet (pas de photo prise soi-même, pas de compilation sans pochette). */
export function needsKeeping(cd: Pick<Cd, 'coverUrls' | 'coverPhoto'>): boolean {
  return !cd.coverPhoto && cd.coverUrls.length > 0
}

/** Pochettes gardées sur le téléphone / fiches qui ont une pochette. */
export function countKept(cds: Pick<Cd, 'coverUrls' | 'coverPhoto'>[], kept: Set<string>): { kept: number; total: number } {
  let k = 0
  let total = 0
  for (const cd of cds) {
    if (cd.coverPhoto) {
      total++
      k++
    } else if (cd.coverUrls.length) {
      total++
      if (cd.coverUrls.some((u) => kept.has(u))) k++
    }
  }
  return { kept: k, total }
}

export async function coverStats(): Promise<{ kept: number; total: number }> {
  return countKept(await db.cds.toArray(), await knownUrls())
}

/** Réseau mobile (données comptées) : on attend le Wi-Fi pour télécharger les pochettes. */
function onMeteredNetwork(): boolean {
  const c = (navigator as Navigator & { connection?: { type?: string; saveData?: boolean } }).connection
  return !!c && (c.saveData === true || c.type === 'cellular')
}

async function download(url: string): Promise<Blob> {
  if (Capacitor.isNativePlatform()) {
    // Appli Android : la requête part du téléphone, sans les limites des navigateurs (images d'autres sites).
    const { CapacitorHttp } = await import('@capacitor/core')
    const r = await CapacitorHttp.get({ url, responseType: 'blob' })
    if (r.status < 200 || r.status >= 300 || typeof r.data !== 'string') throw new Error(`HTTP ${r.status}`)
    const bin = atob(r.data)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes])
  }
  // Site : seuls les sites d'images qui l'autorisent (les autres restent affichés depuis internet).
  const r = await fetch(url, { mode: 'cors' })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.blob()
}

async function shrink(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  if (bitmap.width < 50 || bitmap.height < 50) {
    bitmap.close()
    throw new Error()
  }
  const scale = Math.min(1, THUMB_SIZE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error())), 'image/jpeg', 0.72))
}

/** Garde une image. true si c'est fait. */
async function keep(url: string): Promise<boolean> {
  try {
    const blob = await shrink(await download(url))
    await coverDb.thumbs.put({ url, blob, at: Date.now() })
    await coverDb.failures.delete(url)
    ;(await knownUrls()).add(url)
    return true
  } catch {
    await coverDb.failures.put({ url, at: Date.now() }).catch(() => {})
    return false
  }
}

let job: Promise<number> | null = null

/** Garde les pochettes qui manquent (une à la fois, en tâche de fond). Rend le nombre de pochettes ajoutées. */
export function keepMissingCovers(): Promise<number> {
  job ??= runJob().finally(() => (job = null))
  return job
}

async function runJob(): Promise<number> {
  if (typeof navigator !== 'undefined' && (!navigator.onLine || onMeteredNetwork())) return 0
  const kept = await knownUrls()
  const now = Date.now()
  const failed = new Map((await coverDb.failures.toArray()).map((f) => [f.url, f.at]))
  const recentlyFailed = (u: string) => now - (failed.get(u) ?? 0) < RETRY_AFTER_MS
  const cds = await db.cds.toArray()
  let added = 0
  for (const cd of cds) {
    if (!needsKeeping(cd) || cd.coverUrls.some((u) => kept.has(u))) continue
    // Comme à l'affichage : la première adresse qui marche (au plus deux essais par fiche).
    for (const url of cd.coverUrls.filter((u) => !recentlyFailed(u)).slice(0, 2)) {
      if (await keep(url)) {
        added++
        break
      }
    }
    if (!navigator.onLine || onMeteredNetwork()) break
  }
  await forgetUnused(cds)
  return added
}

/** Retire les vignettes des pochettes qui ne servent plus (fiche supprimée, pochette changée). */
async function forgetUnused(cds: Pick<Cd, 'coverUrls'>[]): Promise<void> {
  const used = new Set(cds.flatMap((c) => c.coverUrls))
  const kept = await knownUrls()
  const unused = [...kept].filter((u) => !used.has(u))
  if (!unused.length) return
  await coverDb.thumbs.bulkDelete(unused)
  for (const u of unused) {
    kept.delete(u)
    const o = objectUrls.get(u)
    if (o) URL.revokeObjectURL(o)
    objectUrls.delete(u)
  }
}

/** Au démarrage : les pochettes manquantes, un peu après l'ouverture, puis quand le réseau revient. */
export function startCoverKeeping(): void {
  setTimeout(() => void keepMissingCovers(), 30_000)
  window.addEventListener('online', () => void keepMissingCovers())
}
