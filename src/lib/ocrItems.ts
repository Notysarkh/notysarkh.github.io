import { editDistance } from './fuzzy'
import { normalizeText } from './text'

// Lecture sans clé : des lignes de texte lues sur une photo (OCR) → des titres à chercher.
// L'OCR ne sait pas ce qu'est un titre : on écarte les éditeurs, consoles et mentions légales,
// et on recolle un titre coupé sur deux lignes (« The Legend of Zelda: Breath of » + « the Wild »).

export interface OcrTextLine {
  text: string
  /** Bloc de texte (paragraphe) donné par l'OCR : deux lignes d'un même titre sont dans le même bloc. */
  block?: number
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

function isNotTitle(line: string): boolean {
  const key = normalizeText(line)
  // Moins de 3 lettres ou chiffres (PEGI « 12 », traits, reflets) : pas un titre.
  if (key.replace(/\s/g, '').length < 3 || /^\d+$/.test(key.replace(/\s/g, ''))) return true
  const words = key.split(' ')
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
  return text
    .replace(/["“”™®©]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–:.,;|)(]+|[\s\-–:.,;|)(]+$/g, '')
    .trim()
}

/**
 * Titres d'une rangée vue par la tranche : une ligne = un titre, sauf si elle continue la précédente (même bloc,
 * et la précédente finit par « of », « de », « : »… ou la suivante commence par une minuscule).
 */
export function titlesFromSpines(lines: OcrTextLine[]): string[] {
  const titles: { text: string; block?: number }[] = []
  for (const line of lines) {
    if (isNotTitle(line.text)) continue
    const text = cleanOcrTitle(line.text)
    const last = titles.at(-1)
    const sameBlock = last && line.block !== undefined && last.block === line.block
    if (last && sameBlock && (CONTINUES.test(last.text) || /^[a-zà-ÿ]/.test(text))) last.text = `${last.text} ${text}`
    else titles.push({ text, block: line.block })
  }
  // Sans doublon (le même titre lu dans les deux sens de lecture).
  const seen = new Set<string>()
  return titles
    .map((t) => cleanOcrTitle(t.text))
    .filter((t) => {
      const key = normalizeText(t)
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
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
