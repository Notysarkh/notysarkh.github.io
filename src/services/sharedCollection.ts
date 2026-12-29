import Dexie, { type EntityTable } from 'dexie'
import { shareFileNatively } from './nativeShare'
import type { Cd, Platform } from '../db/types'
import { canonicalBarcode, digitsOnly } from '../lib/barcode'
import { isDigitalOnly } from '../lib/digital'
import { MEDIA, mediaOf, type MediaKind } from '../lib/media'
import { t } from '../i18n'
import { activeWishes, type Wish } from './wishlist'
import { webShare } from './webShare'

// « Partager ma collection » (cadeaux) : la liste de ce que j'ai déjà, à envoyer à mes proches
// pour qu'ils évitent de m'offrir un objet que je possède.
// - Pas de serveur : la liste voyage dans un petit fichier (WhatsApp, mail…).
// - Lecture seule : le fichier ne contient que de quoi reconnaître un objet (univers, code-barres, titre,
//   auteur, console, série). Ni prix, ni emplacement, ni notes, ni photos.
// - Le proche ouvre le fichier sur la page « Collection partagée » (#/partage) : elle est gardée dans son
//   navigateur, dans une base à part, jamais mélangée à sa propre collection.

/** Repère du format, pour reconnaître le fichier. */
export const SHARE_APP = 'mediamwa-collection'
const SHARE_VERSION = 1

/** Un objet partagé (noms courts : le fichier reste petit). */
export interface SharedItem {
  /** Univers. */
  m: MediaKind
  /** Code-barres (forme canonique). */
  b?: string
  /** Titre. */
  t: string
  /** Artiste, auteur ou réalisateur (absent pour les jeux : c'est l'éditeur). */
  c?: string
  /** Console (jeux). */
  p?: Platform
  /** Série et tome (livres, séries TV). */
  s?: string
  v?: number
  /** Coffret : titres des films qu'il contient (pour la recherche). */
  x?: string[]
  /** En numérique seulement (pas d'objet) : l'offrir en vrai a encore un sens. */
  d?: boolean
}

/** Une idée cadeau (une envie). */
export interface SharedWish {
  m: MediaKind
  t: string
  c?: string
  p?: Platform
  b?: string
  /** Précision (« édition originale »…). */
  n?: string
}

export interface SharedCollection {
  app: typeof SHARE_APP
  v: number
  /** Identifiant de l'envoyeur : un nouveau fichier du même envoyeur remplace l'ancien chez le proche. */
  id: string
  /** Prénom ou surnom choisi par l'envoyeur. */
  from: string
  /** Date de création du fichier. */
  at: number
  items: SharedItem[]
  wishes: SharedWish[]
}

/** Collection reçue, gardée dans le navigateur du proche. */
export interface ReceivedCollection extends SharedCollection {
  receivedAt: number
}

const str = (s: string | undefined): string | undefined => {
  const v = s?.trim()
  return v ? v : undefined
}

/** Ce que le fichier dit d'un objet de la collection. */
function sharedItem(cd: Cd): SharedItem {
  const m = mediaOf(cd)
  const code = cd.barcode && !cd.noBarcode ? canonicalBarcode(cd.barcode) : ''
  const item: SharedItem = { m, t: cd.title.trim() }
  if (code) item.b = code
  if (m !== 'jeu') {
    const c = str(cd.artist)
    if (c) item.c = c
  }
  if (cd.platform) item.p = cd.platform
  const s = str(cd.series)
  if (s) item.s = s
  if (cd.volume != null) item.v = cd.volume
  if (isDigitalOnly(cd)) item.d = true
  if (cd.contents?.length) item.x = cd.contents.map((x) => x.trim()).filter(Boolean)
  return item
}

/** Une envie, devenue idée cadeau (sans le prix maximum, qui ne regarde que moi). */
function sharedWish(w: Wish): SharedWish {
  const wish: SharedWish = { m: w.media, t: w.title.trim() }
  const c = str(w.creator)
  if (c) wish.c = c
  if (w.platform) wish.p = w.platform
  if (w.barcode) wish.b = canonicalBarcode(w.barcode)
  const n = str(w.note)
  if (n) wish.n = n
  return wish
}

/** Le contenu du fichier à envoyer : toute la collection et les envies en cours. */
export function buildShare(all: Cd[], wishlist: Wish[], from: string, id: string, now = Date.now()): SharedCollection {
  return {
    app: SHARE_APP,
    v: SHARE_VERSION,
    id,
    from: from.trim(),
    at: now,
    items: all.filter((c) => c.title?.trim()).map(sharedItem),
    wishes: activeWishes(wishlist)
      .filter((w) => w.title?.trim())
      .map(sharedWish),
  }
}

/**
 * Nom du fichier : « collection-mediamwa-2026-12-13.txt ».
 * En .txt (texte simple) et pas en .json : Chrome refuse de partager un .json par le menu de partage d'Android
 * (seuls quelques types sont permis), et le fichier était alors téléchargé. Le contenu reste du JSON.
 */
export function shareFileName(now = Date.now()): string {
  return `collection-mediamwa-${new Date(now).toISOString().slice(0, 10)}.txt`
}

/** Le fichier prêt à être envoyé. */
export function shareFile(c: SharedCollection): File {
  return new File([JSON.stringify(c)], shareFileName(c.at), { type: 'text/plain' })
}

const MEDIA_IDS = new Set<string>(MEDIA.map((m) => m.id))
const isText = (x: unknown): x is string => typeof x === 'string'
const optText = (x: unknown): string | undefined => (isText(x) && x.trim() ? x.trim().slice(0, 300) : undefined)
const optCode = (x: unknown): string | undefined => {
  const d = isText(x) ? digitsOnly(x) : ''
  return d ? canonicalBarcode(d) : undefined
}

/** Enlève les clés vides (fichier propre, comparaisons simples). */
function compact<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k]
  return o
}

/**
 * Relit un fichier reçu. Tout est vérifié : un fichier abîmé ou d'un autre type est refusé,
 * et rien d'inattendu n'est gardé.
 */
export function parseShare(text: string): SharedCollection {
  const notShare = new Error('Ce fichier n’est pas une collection partagée MediaMwa.')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw notShare
  }
  const o = raw as Partial<Record<keyof SharedCollection, unknown>>
  if (!o || typeof o !== 'object' || o.app !== SHARE_APP || !Array.isArray(o.items)) throw notShare
  if (typeof o.v !== 'number' || o.v > SHARE_VERSION)
    throw new Error('Fichier créé par une version plus récente de MediaMwa : mets la page à jour.')
  const items: SharedItem[] = []
  for (const x of o.items as Record<string, unknown>[]) {
    if (!x || typeof x !== 'object' || !MEDIA_IDS.has(x.m as string)) continue
    const title = optText(x.t)
    if (!title) continue
    items.push(
      compact({
        m: x.m as MediaKind,
        t: title,
        b: optCode(x.b),
        c: optText(x.c),
        p: optText(x.p) as Platform | undefined,
        s: optText(x.s),
        v: typeof x.v === 'number' && Number.isFinite(x.v) ? x.v : undefined,
        d: x.d === true ? true : undefined,
        x: Array.isArray(x.x) ? (x.x.map(optText).filter(Boolean) as string[]) : undefined,
      }),
    )
  }
  const wishes: SharedWish[] = []
  for (const x of (Array.isArray(o.wishes) ? o.wishes : []) as Record<string, unknown>[]) {
    if (!x || typeof x !== 'object' || !MEDIA_IDS.has(x.m as string)) continue
    const title = optText(x.t)
    if (!title) continue
    wishes.push(
      compact({
        m: x.m as MediaKind,
        t: title,
        c: optText(x.c),
        p: optText(x.p) as Platform | undefined,
        b: optCode(x.b),
        n: optText(x.n),
      }),
    )
  }
  return {
    app: SHARE_APP,
    v: SHARE_VERSION,
    id: optText(o.id) ?? 'inconnu',
    from: optText(o.from) ?? '',
    at: typeof o.at === 'number' ? o.at : 0,
    items,
    wishes,
  }
}

/** Résultat d'un scan en magasin. */
export interface ScanCheck {
  /** Objets de la collection qui ont ce code-barres. */
  owned: SharedItem[]
  /** Idées cadeaux qui ont ce code-barres. */
  wished: SharedWish[]
}

/** Le code scanné est-il déjà dans la collection, ou dans les idées cadeaux ? */
export function checkBarcode(c: Pick<SharedCollection, 'items' | 'wishes'>, raw: string): ScanCheck {
  const code = canonicalBarcode(raw)
  if (!code) return { owned: [], wished: [] }
  return {
    owned: c.items.filter((i) => i.b === code),
    wished: c.wishes.filter((w) => w.b === code),
  }
}

/** Le texte qui sert à la recherche d'un objet (titre, auteur, série, contenu d'un coffret). */
export function searchText(i: SharedItem | SharedWish): string {
  const x = 'x' in i && i.x ? i.x.join(' ') : ''
  const s = 's' in i && i.s ? i.s : ''
  return [i.t, i.c ?? '', s, x].join(' ')
}

/** Nom affiché d'une collection reçue. */
export function collectionName(c: Pick<SharedCollection, 'from'>): string {
  return c.from ? t('Collection de {name}', { name: c.from }) : t('Collection partagée')
}

// --- Collections reçues : base à part dans le navigateur du proche ---

const sharedDb = new Dexie('mediamwa-partages') as Dexie & {
  collections: EntityTable<ReceivedCollection, 'id'>
}
sharedDb.version(1).stores({ collections: 'id, receivedAt' })

/** Garde une collection reçue (remplace la précédente du même envoyeur). */
export async function saveReceived(c: SharedCollection, now = Date.now()): Promise<ReceivedCollection> {
  const row: ReceivedCollection = { ...JSON.parse(JSON.stringify(c)), receivedAt: now }
  await sharedDb.collections.put(row)
  return row
}

/** Les collections reçues, la plus récente d'abord. */
export async function listReceived(): Promise<ReceivedCollection[]> {
  return (await sharedDb.collections.orderBy('receivedAt').reverse().toArray()) as ReceivedCollection[]
}

export function removeReceived(id: string): Promise<void> {
  return sharedDb.collections.delete(id)
}

// --- Envoi ---

/** Adresse de la page où le proche ouvre le fichier. */
export function shareLink(loc: Pick<Location, 'origin' | 'pathname'> = location): string {
  // Appli iPhone : son adresse interne (capacitor://…) ne s'ouvre nulle part ailleurs ; le lien mène au site.
  return `${loc.origin.replace(/^capacitor:/, 'https:')}${loc.pathname}#/partage`
}

/** Le petit message qui accompagne le fichier. */
export function shareMessage(link: string): string {
  return t(
    'Ma collection MediaMwa, pour éviter les cadeaux en double. Ne touche pas le fichier joint : ouvre d’abord {link}, puis « Ouvrir le fichier » et choisis-le.',
    { link },
  )
}

/**
 * Envoie le fichier par le menu de partage du téléphone (WhatsApp, mail…), avec le message.
 * Sur ordinateur, ou si le partage de fichiers n'existe pas : téléchargement du fichier.
 */
export async function sendShare(file: File, text: string): Promise<'partage' | 'telecharge' | 'annule'> {
  // Appli Android native : menu « Partager » d'Android (la page seule ne sait pas envoyer le fichier).
  const native = await shareFileNatively(file, t('Ma collection MediaMwa'), text)
  if (native) return native
  const touch =
    (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) || /Android|iPhone|iPad|iPod/.test(navigator.userAgent)
  if (touch && navigator.canShare?.({ files: [file] })) {
    // (Refus faute de toucher récent, sur iPhone : bouton « Envoyer le fichier », voir services/webShare.ts.)
    const shared = await webShare({ files: [file], text, title: t('Ma collection MediaMwa') })
    if (shared) return shared
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'telecharge'
}

let nativeShared: string | null = null
/** Appli Android native : garde le texte d'un fichier reçu par « Partager > MediaMwa » pour la page « Collection partagée ». */
export function keepSharedText(text: string): void {
  nativeShared = text
}

/**
 * Fichier arrivé par « Partager > MediaMwa » (appli installée) : le service worker l'a mis de côté.
 * Rend son texte une seule fois (il est effacé ensuite), ou null s'il n'y en a pas.
 */
export async function takeSharedFile(): Promise<string | null> {
  // Appli Android native : pas de service worker, le fichier a été remis directement (keepSharedText).
  if (nativeShared !== null) {
    const text = nativeShared
    nativeShared = null
    return text
  }
  if (typeof caches === 'undefined') return null
  const cache = await caches.open('partage-recu')
  const res = await cache.match('/partage-recu')
  if (!res) return null
  await cache.delete('/partage-recu')
  return res.text()
}
