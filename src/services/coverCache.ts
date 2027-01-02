import Dexie, { type EntityTable } from 'dexie'
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { onMeteredNetwork, savesData } from '../lib/metered'
import type { Cd } from '../db/types'
import { isAppHidden, onAppVisibility } from '../lib/appVisible'
import { allItemsNow, onItemsChanged } from './allItems'
import { settings } from './settings'
import { titleDb } from './titleDb'

// Pochettes gardées sur le téléphone (2.0, lot B) : une petite vignette de chaque pochette de la collection,
// pour les voir hors ligne et ne plus dépendre des sites d'images. Base à part (« mediamwa-pochettes ») :
// elle ne part pas dans la sauvegarde (on la retrouve en ligne), et l'effacer ne touche pas à la collection.
// Les photos prises soi-même (coverPhoto) sont déjà sur le téléphone : rien à faire pour elles.
//
// Affichage immédiat (24/12/2026) : à l'ouverture, l'appli prépare la référence de toutes les vignettes gardées
// (l'image elle-même reste sur le disque), pour qu'une liste s'affiche avec ses pochettes, sans relire la base une à une.
// Téléchargement : tout ce qui manque en Wi-Fi ; sur le réseau mobile, seulement les pochettes déjà montrées à l'écran.

interface Thumb {
  url: string
  blob: Blob
  at: number
}
interface Failure {
  url: string
  at: number
  /** L'image n'existe pas (ou n'est qu'un point vide) : inutile de l'essayer avant les suivantes. */
  bad?: boolean
}

// Exportée pour les essais iPhone (ios/essais/captures.ts), que le contrôle des types de src ne voit pas.
export const coverDb = new Dexie('mediamwa-pochettes') as Dexie & {
  thumbs: EntityTable<Thumb, 'url'>
  failures: EntityTable<Failure, 'url'>
}
coverDb.version(1).stores({ thumbs: 'url', failures: 'url' })

/** Côté le plus long d'une vignette (≈ 10-20 Ko en JPEG). */
const THUMB_SIZE = 300
/** Image qui n'a pas pu être gardée : on ne réessaie pas avant 7 jours. */
const RETRY_AFTER_MS = 7 * 86_400_000

const objectUrls = new Map<string, string>()
/** Images qui n'existent pas : à l'affichage, on passe directement à la suivante. */
const badUrls = new Set<string>()
let known: Promise<Set<string>> | null = null
/** Vrai quand toutes les vignettes gardées sont prêtes : plus besoin d'interroger la base. */
let warm = false

function knownUrls(): Promise<Set<string>> {
  known ??= Promise.all([coverDb.thumbs.toCollection().primaryKeys(), coverDb.failures.toArray()])
    .then(([keys, failures]) => {
      for (const f of failures) if (isBad(f)) badUrls.add(f.url)
      return new Set(keys as string[])
    })
    .catch(() => new Set<string>())
  return known
}

/** Avant le 24/12/2026, la raison de l'échec n'était pas notée. Sur le site, c'était surtout un refus du site d'images
 *  (l'image existe et s'affiche) ; dans l'appli Android, une image absente. */
function isBad(f: Failure): boolean {
  return f.bad ?? Capacitor.isNativePlatform()
}

/** Vignettes prêtes : une simple référence, l'image reste sur le disque. L'adresse locale (plus lente à créer)
 *  n'est faite que pour une pochette vraiment affichée. */
const blobs = new Map<string, Blob>()
const isReady = (url: string) => blobs.has(url)

/**
 * La première adresse à montrer : on saute les images qui n'existent pas, tant qu'il en reste une autre.
 * Une pochette remplacée (nouvelle adresse en tête, pas encore gardée) passe donc avant l'ancienne.
 */
export function bestCover(urls: string[], bad: ReadonlySet<string> = badUrls): string | undefined {
  return urls.find((u) => !bad.has(u)) ?? urls[0]
}

/** Faux si on sait déjà qu'aucune de ces images n'existe. */
export const mayHaveCover = (urls: string[], bad: ReadonlySet<string> = badUrls): boolean => urls.some((u) => !bad.has(u))

/** Vignette gardée, sans attendre : undefined si elle n'est pas (encore) prête. */
export function coverNow(url: string): string | undefined {
  let local = objectUrls.get(url)
  const blob = blobs.get(url)
  if (!local && blob) {
    local = URL.createObjectURL(blob)
    objectUrls.set(url, local)
  }
  return local
}

/** Vrai si on sait déjà tout : ce que coverNow ne trouve pas n'est pas gardé. */
export const coversReady = (): boolean => warm

const isLocal = (url: string) => !url || url.startsWith('data:') || url.startsWith('blob:')

// Une liste demande ses 100 pochettes en même temps : une seule lecture de la base pour toutes.
let asked: Set<string> | null = null
let answer: Promise<void> | null = null
function readTogether(url: string): Promise<void> {
  if (!asked || !answer) {
    const mine = (asked = new Set())
    answer = Promise.resolve().then(async () => {
      asked = null
      for (const row of await coverDb.thumbs.bulkGet([...mine])) if (row) blobs.set(row.url, row.blob)
    })
  }
  asked.add(url)
  return answer
}

/** Adresse locale de la vignette gardée pour cette image, ou undefined. */
export async function cachedCoverUrl(url: string): Promise<string | undefined> {
  if (isLocal(url)) return undefined
  if (!isReady(url) && !warm && (await knownUrls()).has(url)) await readTogether(url).catch(() => {})
  return coverNow(url)
}

const PACKET = 1000
/** À l'ouverture : prépare toutes les vignettes, par paquets pour ne jamais bloquer l'écran. */
export async function warmCovers(): Promise<void> {
  try {
    await knownUrls()
    let last = ''
    for (;;) {
      const rows = await coverDb.thumbs.where('url').above(last).limit(PACKET).toArray()
      for (const row of rows) blobs.set(row.url, row.blob)
      if (rows.length < PACKET) break
      last = rows[rows.length - 1].url
    }
    warm = true
  } catch (e) {
    // Base illisible : les pochettes viendront d'internet, comme avant.
    console.warn('Pochettes gardées illisibles', e)
  }
}

/** Une fiche dont la pochette vient d'internet (pas de photo prise soi-même, pas de compilation sans pochette). */
function needsKeeping(cd: Pick<Cd, 'coverUrls' | 'coverPhoto'>): boolean {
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
  return countKept(await allItemsNow(), await knownUrls())
}

/** L'image n'existe pas : échec définitif, contrairement à une coupure ou à un site débordé. */
class NoImage extends Error {}
/** Site débordé ou injoignable : on réessaiera. */
class Unreachable extends Error {}
const RETRY_UNREACHABLE_MS = 3_600_000
const retryLater = new Map<string, number>()
const refuse = (status: number) => (status >= 400 && status < 500 && status !== 429 && status !== 408 ? new NoImage() : new Unreachable())

async function download(url: string): Promise<Blob> {
  if (Capacitor.isNativePlatform()) {
    // Appli Android : la requête part du téléphone, sans les limites des navigateurs (images d'autres sites).
    const r = await CapacitorHttp.get({ url, responseType: 'blob', connectTimeout: 15_000, readTimeout: 20_000 }).catch(() => {
      throw new Unreachable()
    })
    if (r.status < 200 || r.status >= 300 || typeof r.data !== 'string') throw refuse(r.status)
    const bin = atob(r.data)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes])
  }
  // Site : seuls les sites d'images qui l'autorisent (les autres restent affichés depuis internet).
  const r = await fetch(url, { mode: 'cors' })
  if (!r.ok) throw refuse(r.status)
  return r.blob()
}

async function shrink(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  if (bitmap.width < 50 || bitmap.height < 50) {
    bitmap.close()
    throw new NoImage()
  }
  const scale = Math.min(1, THUMB_SIZE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error())), 'image/jpeg', 0.72))
}

const inProgress = new Map<string, Promise<boolean>>()

/** Garde une image. true si c'est fait. */
function keep(url: string): Promise<boolean> {
  let p = inProgress.get(url)
  if (!p) {
    p = doKeep(url).finally(() => inProgress.delete(url))
    inProgress.set(url, p)
  }
  return p
}

async function doKeep(url: string): Promise<boolean> {
  const kept = await knownUrls()
  if (kept.has(url)) return true
  try {
    await coverDb.thumbs.put({ url, blob: await shrink(await download(url)), at: Date.now() })
    await coverDb.failures.delete(url)
    badUrls.delete(url)
    retryLater.delete(url)
    kept.add(url)
    // Relue depuis la base : l'image reste sur le disque, pas en mémoire.
    const row = await coverDb.thumbs.get(url)
    if (row) blobs.set(url, row.blob)
    return true
  } catch (e) {
    // Réseau coupé pendant le téléchargement : l'image n'y est pour rien, on la reprendra.
    if (!navigator.onLine) return false
    const bad = e instanceof NoImage
    if (bad) badUrls.add(url)
    // Site débordé ou coupure (appli Android) : nouvel essai dans une heure ou à la prochaine ouverture. Sur le site,
    // c'est en général un refus définitif du site d'images : pas de nouvelle demande à chaque ouverture.
    if (e instanceof Unreachable) retryLater.set(url, Date.now())
    else await coverDb.failures.put({ url, at: Date.now(), bad }).catch(() => {})
    return false
  }
}

/** Adresses utilisées par la collection et les envies. */
const wishCovers = (): string[][] => settings.wishlist.filter((w) => w.coverUrl).map((w) => [w.coverUrl!])
async function neededCovers(): Promise<{ lists: string[][]; used: Set<string> }> {
  const cds = await allItemsNow()
  const wishes = wishCovers()
  // Affiches des films d'un coffret : gardées une fois montrées, jamais téléchargées d'avance.
  const titles = await titleDb.infos.toArray().catch(() => [])
  return {
    lists: [...cds.filter(needsKeeping).map((c) => c.coverUrls), ...wishes],
    used: new Set([
      ...cds.flatMap((c) => c.coverUrls),
      ...wishes.flat(),
      ...titles.flatMap((x) => [...(x.coverUrls ?? []), ...(x.posterUrl ? [x.posterUrl] : [])]),
    ]),
  }
}

// --- Pochettes montrées à l'écran depuis internet : gardées tout de suite, même sur le réseau mobile (déjà regardées). ---

const shown = new Set<string>()
let shownTimer: ReturnType<typeof setTimeout> | undefined

/** Une image d'internet vient de s'afficher. Seules celles de la collection et des envies sont gardées. */
export function coverShown(url: string): void {
  // Sur le site, le service worker garde déjà ce qui est affiché.
  if (!Capacitor.isNativePlatform() || isLocal(url) || isReady(url)) return
  shown.add(url)
  shownTimer ??= setTimeout(() => {
    shownTimer = undefined
    void keepShown().catch((e: unknown) => console.warn('Pochettes à garder', e))
  }, 2000)
}

async function keepShown(): Promise<void> {
  if (savesData()) return shown.clear()
  const urls = [...shown]
  shown.clear()
  const { used } = await neededCovers()
  await inParallel(
    urls.filter((u) => used.has(u)),
    async (u) => void (await keep(u)),
  )
}

/** Images téléchargées en même temps. */
const LANES = 3
async function inParallel<T>(list: T[], work: (x: T) => Promise<void>, goOn = () => true): Promise<void> {
  let next = 0
  const lane = async () => {
    while (next < list.length && goOn()) await work(list[next++])
  }
  await Promise.all(Array.from({ length: LANES }, lane))
}

let job: Promise<number> | null = null

/** Garde les pochettes qui manquent (en tâche de fond). Rend le nombre de pochettes ajoutées. */
export function keepMissingCovers(): Promise<number> {
  job ??= runJob().finally(() => (job = null))
  return job
}

const canDownload = () => navigator.onLine && !onMeteredNetwork() && !isAppHidden()

async function runJob(): Promise<number> {
  if (typeof navigator !== 'undefined' && !canDownload()) return 0
  const kept = await knownUrls()
  const now = Date.now()
  const failed = new Map((await coverDb.failures.toArray()).map((f) => [f.url, f.at]))
  const recentlyFailed = (u: string) => now - (failed.get(u) ?? 0) < RETRY_AFTER_MS || now - (retryLater.get(u) ?? 0) < RETRY_UNREACHABLE_MS
  const { lists } = await neededCovers()
  let added = 0
  await inParallel(
    lists.map((urls) => toKeep(urls, kept, recentlyFailed)).filter((urls) => urls.length),
    async (urls) => {
      // Comme à l'affichage : la première adresse qui marche.
      for (const url of urls)
        if (await keep(url)) {
          added++
          break
        }
    },
    canDownload,
  )
  // Relu : des fiches ont pu être ajoutées pendant le téléchargement.
  await forgetUnused((await neededCovers()).used)
  return added
}

/**
 * Adresses à essayer pour une fiche (au plus deux par passage), dans l'ordre. Rien si la première qui compte est gardée.
 * Une nouvelle pochette mise en tête est donc gardée elle aussi, même si l'ancienne l'est déjà.
 */
export function toKeep(urls: string[], kept: ReadonlySet<string>, recentlyFailed: (url: string) => boolean): string[] {
  const out: string[] = []
  for (const u of urls) {
    if (kept.has(u)) break
    if (!recentlyFailed(u)) out.push(u)
  }
  return out.slice(0, 2)
}

/** Retire les vignettes des pochettes qui ne servent plus (fiche supprimée, pochette changée). */
async function forgetUnused(used: Set<string>): Promise<void> {
  const kept = await knownUrls()
  const unused = [...kept].filter((u) => !used.has(u))
  if (!unused.length) return
  await coverDb.thumbs.bulkDelete(unused)
  for (const u of unused) {
    kept.delete(u)
    const o = objectUrls.get(u)
    if (o) URL.revokeObjectURL(o)
    objectUrls.delete(u)
    blobs.delete(u)
  }
}

/** Au démarrage : les pochettes manquantes, peu après l'ouverture, puis au retour du réseau ou dans l'appli,
 *  et après un ajout (la fiche scannée garde sa pochette sans attendre la prochaine ouverture). */
export function startCoverKeeping(): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const soon = (ms: number) => {
    clearTimeout(timer)
    timer = setTimeout(() => void keepMissingCovers().catch((e: unknown) => console.warn('Pochettes à garder', e)), ms)
  }
  soon(10_000)
  window.addEventListener('online', () => soon(3000))
  onAppVisibility(() => {
    if (!isAppHidden()) soon(10_000)
  })
  onItemsChanged(() => soon(10_000))
}
