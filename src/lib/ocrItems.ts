import { editDistance } from './fuzzy'
import type { Platform } from '../db/types'
import { platformFromText } from './platforms'
import { normalizeText } from './text'

// Lecture sans clé : des lignes de texte lues sur une photo (OCR) → des titres à chercher.
// L'OCR ne sait pas ce qu'est un titre : on écarte les éditeurs, consoles et mentions légales,
// et on recolle un titre coupé sur deux lignes (« The Legend of Zelda: Breath of » + « the Wild »).

export interface OcrTextLine {
  text: string
  /** Bloc de texte (paragraphe) donné par l'OCR : deux lignes d'un même titre sont dans le même bloc. */
  block?: number
  /** Sens de lecture (0 = photo droite, 1, 2, 3 = tournée d'un, deux, trois quarts de tour). */
  pass?: number
  /** Haut et bas de la ligne sur l'image tournée : une tranche est une bande horizontale. */
  top?: number
  bottom?: number
}

/** Un titre lu sur une tranche, avec son sens de lecture et sa bande sur l'image (pour trouver sa console). */
export interface SpineTitle {
  title: string
  pass?: number
  top?: number
  bottom?: number
}

/** Début des numéros de produit imprimés sur les tranches (PPSA 01234…) : la console, jamais un titre. */
const SERIALS: Record<string, Platform> = {
  ppsa: 'ps5',
  ecas: 'ps5',
  elas: 'ps5',
  cusa: 'ps4',
  plas: 'ps4',
  bles: 'ps3',
  bces: 'ps3',
  blus: 'ps3',
  hac: 'switch',
}

/** Console d'après un numéro de produit lu (« PPSA o8668 » → PS5). */
export function platformFromSerial(line: string): Platform | undefined {
  return SERIALS[normalizeText(line).split(' ')[0]]
}

/** Éditeurs, labels, consoles et mentions qui ne sont jamais des titres (comparés avec une faute de lecture permise). */
const NOT_TITLES = [
  // Jeux
  'nintendo',
  'nintendo switch',
  'switch',
  'square enix',
  'the pokemon company',
  'ubisoft',
  'sega',
  'capcom',
  'bandai namco',
  'konami',
  'electronic arts',
  'activision',
  'bethesda',
  'warner bros games',
  'atlus',
  'koei tecmo',
  'rockstar games',
  'playstation',
  'playstation 2',
  'playstation 3',
  'playstation 4',
  'playstation 5',
  'ps2',
  'ps3',
  'ps4',
  'ps5',
  'ps vita',
  'psp',
  'xbox series x',
  'xbox',
  'xbox one',
  'xbox 360',
  'wii',
  'wii u',
  'nintendo ds',
  'nintendo 3ds',
  'game boy',
  // Films et musique
  'dvd',
  'blu ray',
  'blu ray disc',
  'ultra hd',
  '4k ultra hd',
  'compact disc',
  'digital audio',
  'stereo',
  // Livres
  'folio',
  'pocket',
  'le livre de poche',
  'gallimard',
  'casterman',
  'dargaud',
  'dupuis',
  'glenat',
  'delcourt',
  'kana',
]
/** Mots qui signalent un éditeur ou une mention légale, même mal lus autour. */
const PUBLISHER_WORDS = /\b(company|entertainment|interactive|studios|records|editions)\b/
const LEGAL_WORDS = /\b(pegi|www|http|https|licensed)\b|\b(com|fr|info|org)$/

/** Mots qui ne terminent jamais un titre : la ligne suivante en est la suite. */
const CONTINUES = /\b(of|the|and|de|du|des|la|le|les|et|a|an|in|on|to|for)$|[:\-–&,+]$/i

export function isNotTitle(line: string): boolean {
  const key = normalizeText(line)
  // Moins de 3 lettres ou chiffres (PEGI « 12 », traits, reflets) : pas un titre.
  if (key.replace(/\s/g, '').length < 3 || /^\d+$/.test(key.replace(/\s/g, ''))) return true
  const words = key.split(' ')
  // Numéro de produit (« PPSA o8668 », « CUSA 12345 ») : il dit la console, pas le titre.
  if (SERIALS[words[0]]) return true
  const letters = key.replace(/[^a-z]/g, '').length
  // Reste d'un numéro de produit (« o8668 ») : surtout des chiffres, au plus une lettre.
  if (letters <= 1 && key.replace(/\D/g, '').length >= 3) return true
  // Fragments lus de travers (« SSe ») : moins de 4 lettres et aucun chiffre.
  if (letters < 4 && !/\d/.test(key)) return true
  // Charabia d'un texte lu à l'envers : aucun mot d'au moins 3 lettres avec une voyelle.
  if (!words.some((w) => /^[a-z]{3,}$/.test(w) && /[aeiouy]/.test(w)) && letters >= 4 && !/\d/.test(key)) return true
  if (LEGAL_WORDS.test(key)) return true
  if (PUBLISHER_WORDS.test(key) && words.length <= 5) return true
  // « Gintendo », « lintendo », « SQUARG ENIX » : une ou deux lettres mal lues.
  const close = (text: string, n: string) => {
    const allowed = n.length >= 8 ? 2 : n.length >= 5 ? 1 : 0
    return editDistance(text, n, allowed) <= allowed
  }
  if (NOT_TITLES.some((n) => close(key, n))) return true
  // « SWITCH ID0 » : une console suivie d'un mot illisible.
  return words.length <= 2 && NOT_TITLES.some((n) => !n.includes(' ') && close(words[0], n))
}

/** Nettoie un titre lu : guillemets parasites (« Mario Kart" 8 »), ™ ®, espaces. */
export function cleanOcrTitle(text: string): string {
  return (
    text
      .replace(/["“”™®©]/g, '')
      // Un zéro collé à des lettres est un O (« 0CTOPATH », « STAR 0CEAN ») ; « 2019 » ou « 8 » restent des nombres.
      .replace(/0(?=[A-Za-zÀ-ÿ])|(?<=[A-Za-zÀ-ÿ])0/g, (_, at: number, all: string) => (/[a-zà-ÿ]/.test(all[at - 1] ?? '') ? 'o' : 'O'))
      .replace(/\s+/g, ' ')
      .replace(/^[\s\-–:.,;|)(]+|[\s\-–:.,;|)(]+$/g, '')
      .trim()
  )
}

/** Deux lectures du même titre (même sens ou un autre) : identiques à une ou deux lettres près, ou l'une dans l'autre. */
function sameTitle(a: string, b: string): boolean {
  const x = normalizeText(a).replace(/\s/g, '')
  const y = normalizeText(b).replace(/\s/g, '')
  if (!x || !y) return false
  if (x === y) return true
  const [short, long] = x.length <= y.length ? [x, y] : [y, x]
  if (short.length >= 6 && long.includes(short)) return true
  const allowed = short.length >= 10 ? 2 : short.length >= 6 ? 1 : 0
  return allowed > 0 && editDistance(x, y, allowed) <= allowed
}

/**
 * Titres d'une rangée vue par la tranche : une ligne = un titre, sauf si elle continue la précédente (même bloc,
 * et la précédente finit par « of », « de », « : »… ou la suivante commence par une minuscule).
 * Chaque titre garde le sens de lecture où il a été trouvé.
 */
export function spineTitles(lines: OcrTextLine[]): SpineTitle[] {
  const titles: { text: string; block?: number; pass?: number; top?: number; bottom?: number }[] = []
  for (const line of lines) {
    if (isNotTitle(line.text)) continue
    const text = cleanOcrTitle(line.text)
    const last = titles.at(-1)
    const sameBlock = last && line.block !== undefined && last.block === line.block
    if (last && sameBlock && (CONTINUES.test(last.text) || /^[a-zà-ÿ]/.test(text))) {
      last.text = `${last.text} ${text}`
      if (line.top !== undefined) last.top = Math.min(last.top ?? line.top, line.top)
      if (line.bottom !== undefined) last.bottom = Math.max(last.bottom ?? line.bottom, line.bottom)
    } else titles.push({ text, block: line.block, pass: line.pass, top: line.top, bottom: line.bottom })
  }
  // Sans doublon : le même titre relu dans un autre sens, parfois avec une lettre de différence.
  const kept: SpineTitle[] = []
  for (const t of titles) {
    const title = cleanOcrTitle(t.text)
    if (!normalizeText(title)) continue
    const twin = kept.find((k) => sameTitle(k.title, title))
    // On garde la lecture la plus longue (la plus complète).
    if (twin) {
      if (title.length > twin.title.length) twin.title = title
    } else kept.push({ title, pass: t.pass, top: t.top, bottom: t.bottom })
  }
  return kept
}

/** Deux lignes sur la même tranche : même sens de lecture, et leurs bandes se recouvrent au moins de moitié. */
function sameSpine(a: OcrTextLine | SpineTitle, b: OcrTextLine): boolean {
  if (a.pass !== b.pass || a.top === undefined || a.bottom === undefined || b.top === undefined || b.bottom === undefined) return false
  const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  const smaller = Math.min(a.bottom - a.top, b.bottom - b.top)
  return smaller > 0 && overlap >= smaller / 2
}

/**
 * Console de chaque titre, cherchée sur SA tranche (« PS5 », « PPSA 08668 » dans la même bande) :
 * un jeu PS5 sur une pile de jeux Switch ne change pas les autres. Rien sur la tranche : la console choisie (hint).
 */
export function spinePlatforms(lines: OcrTextLine[], titles: SpineTitle[], hint?: Platform): (Platform | undefined)[] {
  const marks = lines
    .map((line) => ({ line, platform: platformFromText(line.text) ?? platformFromSerial(line.text) }))
    .filter((m) => m.platform)
  return titles.map((t) => {
    const found = new Set(marks.filter((m) => sameSpine(t, m.line)).map((m) => m.platform))
    return found.size === 1 ? [...found][0] : hint
  })
}

/** Titres seuls d'une rangée vue par la tranche. */
export function titlesFromSpines(lines: OcrTextLine[]): string[] {
  return spineTitles(lines).map((t) => t.title)
}

/** Titre d'une couverture : les lignes restantes, dans l'ordre, en une seule (« Xenoblade Chronicles Definitive Edition »). */
export function titleFromCover(lines: OcrTextLine[]): string {
  return cleanOcrTitle(
    lines
      .filter((l) => !isNotTitle(l.text))
      .map((l) => cleanOcrTitle(l.text))
      .join(' ')
      .split(' ')
      .slice(0, 12)
      .join(' '),
  )
}
