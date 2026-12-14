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
  /** Cadre de la ligne sur la photo d'origine (pas tournée). */
  box?: OcrBox
}

export interface OcrBox {
  left: number
  top: number
  right: number
  bottom: number
}

/** Un titre lu sur une tranche, avec son sens de lecture et sa bande sur l'image (pour trouver sa console). */
export interface SpineTitle {
  title: string
  pass?: number
  box?: OcrBox
  /** Tranche rouge autour du titre (la couleur des boîtes Switch). */
  red?: boolean
  /** Autre lecture à chercher si le titre ne donne rien (« ARMST™ » → « ARMS », « ZeldaM: » → « Zelda: »). */
  retry?: string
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
      // Espace manquant devant une initiale : « BANDICOOTN.SANE » → « BANDICOOT N.SANE ».
      .replace(/([A-Z]{4,})([A-Z])\.(?=[A-Z])/g, '$1 $2.')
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
  const titles: { text: string; raw: string; block?: number; pass?: number; box?: OcrBox }[] = []
  for (const line of lines) {
    if (isNotTitle(line.text)) continue
    const text = cleanOcrTitle(line.text)
    const last = titles.at(-1)
    const sameBlock = last && line.block !== undefined && last.block === line.block
    if (last && sameBlock && (CONTINUES.test(last.text) || /^[a-zà-ÿ]/.test(text))) {
      last.text = `${last.text} ${text}`
      last.raw = `${last.raw} ${line.text}`
      last.box = union(last.box, line.box)
    } else titles.push({ text, raw: line.text, block: line.block, pass: line.pass, box: line.box })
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
    } else {
      const retry = cleanOcrTitle(tmMisread(t.raw))
      kept.push({ title, pass: t.pass, box: t.box, ...(retry !== title ? { retry } : {}) })
    }
  }
  return kept
}

/** Le ™ lu comme une lettre collée au mot (« ARMST™ », « ZeldaM: ») : la lecture sans cette lettre. */
export function tmMisread(raw: string): string {
  return raw.replace(/([A-Za-zÀ-ÿ]{3,})[TM]™/g, '$1').replace(/([a-zà-ÿ]{3,})M(?=[\s:]|$)/g, '$1')
}

function union(a: OcrBox | undefined, b: OcrBox | undefined): OcrBox | undefined {
  if (!a || !b) return a ?? b
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }
}

/**
 * Une mention (« PS5 », « PPSA 08668 ») est sur la tranche d'un titre : la tranche est la bande qui suit le titre
 * (horizontale pour un titre plus large que haut, verticale sinon), et la mention la recouvre au moins de moitié.
 * Les cadres sont sur la photo d'origine : peu importe le sens où chaque ligne a été lue.
 */
function sameSpine(title: SpineTitle, mark: OcrTextLine): boolean {
  const a = title.box
  const b = mark.box
  if (!a || !b) return false
  const horizontal = a.right - a.left >= a.bottom - a.top
  const [a0, a1, b0, b1] = horizontal ? [a.top, a.bottom, b.top, b.bottom] : [a.left, a.right, b.left, b.right]
  const overlap = Math.min(a1, b1) - Math.max(a0, b0)
  const smaller = Math.min(a1 - a0, b1 - b0)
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
  // Logo « Nintendo » (souvent mal lu : « Nintendo) », « Ninterndo ») sur la tranche.
  const nintendo = lines.filter((l) => editDistance(normalizeText(l.text).replace(/\s/g, ''), 'nintendo', 2) <= 2)
  return titles.map((t) => {
    const found = new Set(marks.filter((m) => sameSpine(t, m.line)).map((m) => m.platform))
    if (found.size === 1) return [...found][0]
    // Les tranches Switch n'écrivent pas la console : boîte rouge, ou logo Nintendo, c'est une Switch.
    if (found.size === 0 && (t.red || nintendo.some((l) => sameSpine(t, l)))) return 'switch'
    return hint
  })
}

/** Part des pixels rouge vif (boîte Switch) parmi des pixels RGBA : au-delà d'un tiers, la tranche est rouge. */
export function isRedSpine(rgba: ArrayLike<number>): boolean {
  let red = 0
  let total = 0
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]]
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    total++
    if (max === r && max > 90 && (max - min) / max > 0.45 && g - b < 40 && b - g < 60) red++
  }
  return total > 0 && red / total > 0.33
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
