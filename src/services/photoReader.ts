import type { Platform } from '../db/types'
import type { MediaKind } from '../lib/media'
import { saveSetting, settings } from './settings'
import { canReadWithClaude, hasAnthropicKey, preloadVision, readItemsFromPhoto, type SeenItem } from './vision'
import { demo, demoReady, ensureDemoConsent, ensureKeyConsent, prefetchDemoToken, setDemoWanted, startDemoWarmUp } from './demo'

// Qui lit les photos ? Deux lecteurs, un seul point d'entrée pour tous les écrans (Scanner, Par photo, Brocante) :
// - « téléphone » : ML Kit de Google (Android) ou Vision d'Apple (iPhone), sur l'appareil (gratuit, sans clé, hors ligne).
//   Seulement dans les vraies applis (Capacitor) : elle s'enregistre ici au démarrage avec registerPhoneReader. Sur le web, il n'existe pas.
// - « claude » : Claude Haiku avec la clé de l'utilisateur (plus précis, payant), ou une lecture offerte (mode démo).
// Une photo peut montrer un seul objet (couverture) ou toute une rangée : les deux lecteurs le trouvent eux-mêmes.

export type PhotoReader = 'telephone' | 'claude'

type PhoneRead = (dataUrl: string, media: MediaKind, hint?: Platform) => Promise<SeenItem[]>
let phoneRead: PhoneRead | undefined

/** Appelé par l'appli Android native quand ML Kit est là. */
export function registerPhoneReader(read: PhoneRead | undefined): void {
  phoneRead = read
}

/** Lecture sur le téléphone possible ici (appli Android native seulement). */
export function phoneReaderAvailable(): boolean {
  return !!phoneRead
}

/** Le lecteur choisi ; sans choix : Claude (choix de Florian, 16/12/2026), même dans l'appli Android. */
export function currentReader(): PhotoReader {
  return settings.photoReader || 'claude'
}

export function setReader(reader: PhotoReader): Promise<void> {
  return saveSetting('photoReader', reader)
}

/** 2160p permis ? Pas en lecture offerte (Claude sans clé) : elle reste en 1080p (choix de Florian, 29/12/2026). */
export function can2160(reader: PhotoReader = currentReader()): boolean {
  return reader === 'telephone' || hasAnthropicKey()
}

/** Photo à prendre en 2160p : choisi, et permis avec ce lecteur. */
export const wants2160 = (reader: PhotoReader = currentReader()): boolean => settings.photo2160 && can2160(reader)

/**
 * Plus grand côté de la photo à lire (pixels), le même sur tous les écrans : le téléphone a besoin d'une grande image
 * pour les petits codes produit (SLES 01234) ; Claude lit en 1568 (choix de Florian), ou en 2576 avec 2160p
 * (le plus que Claude Haiku 5.5 regarde : au-delà, il réduit l'image lui-même).
 */
export function photoSize(reader: PhotoReader = currentReader()): number {
  if (wants2160(reader)) return reader === 'telephone' ? 3840 : 2576
  return reader === 'telephone' ? 3072 : 1568
}

/** Ce lecteur peut-il lire maintenant ? (Sinon l'écran l'explique et propose la solution, sans rien cacher.) */
export function readerReady(reader: PhotoReader = currentReader()): boolean {
  return reader === 'claude' ? canReadWithClaude() : phoneReaderAvailable()
}

/**
 * Juste avant de prendre une photo à lire. En lecture offerte (Claude sans clé), l'accord est demandé maintenant,
 * pas après la photo : la vérification anti-robot se prépare pendant qu'on cadre (1re lecture plus rapide).
 * Renvoie false si l'utilisateur refuse.
 */
export async function prepareRead(reader: PhotoReader = currentReader()): Promise<boolean> {
  if (reader === 'claude' && hasAnthropicKey()) preloadVision()
  if (reader === 'claude' && hasAnthropicKey()) return ensureKeyConsent()
  if (reader !== 'claude' || !demoReady()) return true
  if (!(await ensureDemoConsent())) return false
  prefetchDemoToken()
  return true
}

/** Lecture offerte utile : Claude choisi, sans clé. */
const demoWanted = () => currentReader() === 'claude' && !hasAnthropicKey()

/** Au démarrage de l'appli : la vérification anti-robot se prépare tout de suite (si l'accord est déjà donné). */
export function warmUpPhotoReading(): void {
  setDemoWanted(demoWanted)
  startDemoWarmUp()
}

/** Ouverture de l'écran photo : l'accord est demandé tout de suite (1re fois), pour préparer la vérification. */
export async function askDemoConsentEarly(): Promise<void> {
  if (!demo.consent && demoWanted() && demoReady()) await prepareRead('claude')
}

/** Lit une photo avec le lecteur demandé (par défaut, celui des réglages). */
export async function readPhoto(
  dataUrl: string,
  media: MediaKind,
  hint?: Platform,
  reader: PhotoReader = currentReader(),
): Promise<SeenItem[]> {
  if (reader === 'telephone') {
    if (!phoneRead) throw new Error('La lecture sur l’appareil n’existe que dans l’appli.')
    return phoneRead(dataUrl, media, hint)
  }
  // Sans clé, readItemsFromPhoto passe par une lecture offerte s'il en reste (sinon : message clair).
  return readItemsFromPhoto(dataUrl, media, hint)
}

/** Lecture douteuse : à relire avec Claude. Un code de jeu lu (confiance haute) n'est jamais douteux. */
export function isDoubtful(item: SeenItem): boolean {
  return item.confidence !== 'haute'
}

/**
 * Relecture avec Claude : on garde les lectures sûres du téléphone, on remplace les douteuses par celles de Claude.
 * `same` dit si deux lectures désignent le même objet (pour ne pas ajouter deux fois un objet déjà lu sûrement).
 */
export function mergeReread<T extends SeenItem>(
  previous: T[],
  fromClaude: SeenItem[],
  same: (a: SeenItem, b: SeenItem) => boolean,
): { kept: T[]; added: SeenItem[] } {
  const kept = previous.filter((p) => !isDoubtful(p))
  const added = fromClaude.filter((c) => !kept.some((k) => same(k, c)))
  return { kept, added }
}

/** Coût moyen réel d'une photo lue par Claude sur cet appareil, en dollars US (undefined tant qu'aucune n'est lue). */
export function averageClaudeCostUsd(): number | undefined {
  const s = settings.visionSpend
  return s.photos ? s.usd / s.photos : undefined
}
