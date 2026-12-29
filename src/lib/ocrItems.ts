import { editDistance } from './fuzzy'
import type { Platform } from '../db/types'
import { findSerials, isSerialPrefix, nearSerialPrefix, platformOfCode, stripSerials } from './consoleSerials'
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
  /** Console écrite devant le titre sur la même ligne (« PlayStation 2 Freedom Fighters ») ; family seule si le numéro manque. */
  console?: { platform?: Platform; family: 'playstation' }
  /** Tranche rouge autour du titre (la couleur des boîtes Switch). */
  red?: boolean
  /** Autre lecture à chercher si le titre ne donne rien (« ARMST™ » → « ARMS », « ZeldaM: » → « Zelda: »). */
  retries?: string[]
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

/** Console d'après un numéro de produit lu (« PPSA o8668 » → PS5, « SLES 50114 » → PS2, « BLES » → PS3). */
export function platformFromSerial(line: string): Platform | undefined {
  const code = findSerials([{ text: line }])[0]
  if (code) return platformOfCode(code.code)
  const first = normalizeText(line).split(' ')[0]
  // Préfixe seul : PS1 ou PS2 pour S*** (le numéro manque), sinon la console du préfixe.
  return SERIALS[first] ?? (isSerialPrefix(first) && !first.startsWith('s') ? platformOfCode(`${first.toUpperCase()}00000`) : undefined)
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
  // Mentions des tranches PlayStation / PSP
  'playstation network',
  'umd',
  'platinum',
  'essentials',
  'psp essentials',
  'squaresoft',
  'move',
  'network',
  'playstation move',
  'ntsc',
  'ntsc j',
  'namco',
  'playonline',
  'square',
  'enix',
  '2k sports',
  // Éditeurs vus sur des tranches
  '505 games',
  'marvelous',
  'nis america',
  'spike chunsoft',
]
/** Classification d'âge (« CERO », souvent lu « GERO ») : jamais un titre. */
const RATINGS = /^([cg]ero|esrb|usk|pegi)( [a-z0-9]{1,2})?$/
/** Code de produit imprimé sur la tranche (« RL015-J1 », lu « RLO15-J1 ») ou numéro (« CUSA 01234 »). */
const PRODUCT_CODE = /^[A-Z]{2,5}[0-9OIl]{2,6}-[A-Z0-9]{1,3}$|^[A-Z]{4}[\s-]?\d{5}$/
/** Mots qui signalent un éditeur ou une mention légale, même mal lus autour. */
const PUBLISHER_WORDS = /\b(company|entertainment|interactive|studios|records|editions)\b/
const LEGAL_WORDS = /\b(pegi|www|http|https|licensed)\b|\b(com|fr|info|org)$/

/** « 2 DISCS », « 3 DISCs » : nombre de disques sur la tranche. */
const DISCS = /\b\d\s*(discs?|disques?|disks?|discos?|dischi)\b/gi

/**
 * Deux lignes du même titre sur une tranche : même bande, même sens d'écriture, même taille de texte (à 2× près),
 * et proches. Un titre écrit en travers d'une autre tranche (pile couchée à côté d'une rangée debout) n'en fait pas partie.
 */
function sameLineOfSpine(a: OcrBox, b: OcrBox | undefined): boolean {
  if (!b) return false
  const aw = a.right - a.left
  const ah = a.bottom - a.top
  const bw = b.right - b.left
  const bh = b.bottom - b.top
  const horizontal = aw >= ah
  if (horizontal !== bw >= bh && Math.max(bw, bh) > 2 * Math.min(bw, bh)) return false
  const [ac, bc] = horizontal ? [ah, bh] : [aw, bw]
  if (bc > 2 * ac || ac > 2 * bc) return false
  const gap = horizontal ? Math.max(a.left, b.left) - Math.min(a.right, b.right) : Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)
  if (gap > 4 * ac) return false
  return sameSpine({ title: '', box: a }, { text: '', box: b })
}

/** Mention d'édition, qui suit toujours le titre. */
const EDITION = /^(é|e)dition\b|^(deluxe|remastered|definitive|complete|goty|game of the year)\b/i

/** Mots qui ne terminent jamais un titre : la ligne suivante en est la suite. */
const CONTINUES = /\b(of|the|and|de|du|des|la|le|les|et|a|an|in|on|to|for)$|[:\-–&,+]$/i

/** Distance de « pattern » au morceau de « target » qui lui ressemble le plus (« aystatio » tient dans « playstation »). */
export function fitDistance(pattern: string, target: string): number {
  let prev = Array.from({ length: target.length + 1 }, () => 0)
  for (let i = 1; i <= pattern.length; i++) {
    const cur = [i]
    for (let j = 1; j <= target.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (pattern[i - 1] === target[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return Math.min(...prev)
}

/** Un mot lu ressemble-t-il à « PlayStation » (ou à un morceau assez long) malgré les fautes de lecture ? */
function looksLikePlayStation(word: string): boolean {
  const w = word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[5$]/g, 's').replace(/0/g, 'o').replace(/1/g, 'l')
  if (w.length < 5 || !/stat|tati|ation|play|ayst/.test(w)) return false
  const allowed = w.length >= 9 ? 3 : w.length >= 7 ? 2 : 1
  return fitDistance(w, 'playstation') <= allowed && (w.length >= 7 || 'playstation'.includes(w))
}

/**
 * Console écrite en tête de ligne, collée au titre et souvent mal lue (« Paystation2Prince of Persia »,
 * « Play5tation.2 Guitar Hero », « PlayStatlon. Theme Park World ») : la console et le reste de la ligne.
 */
export function consolePrefix(text: string): { platform?: Platform; family: 'playstation'; rest: string } | undefined {
  // Logo « PS3 » collé au titre, souvent mal lu (« PSB. », « 2S3. ») : la console, puis le titre.
  // Logo « PSP » mal lu (« PJP », « PIP », « PP ») collé au titre.
  const psp = /^\s*P[SJI5l1]?P[.:,]?\s+(?=\S{2})/.exec(text)
  if (psp) return { platform: 'psp', family: 'playstation', rest: text.slice(psp[0].length) }
  // Logo « PS3 » réduit à « PB. » (le S perdu).
  const pb = /^\s*P[B3][.:,]\s+(?=\S{2})/.exec(text)
  if (pb) return { platform: 'ps3', family: 'playstation', rest: text.slice(pb[0].length) }
  const logo = /^\s*[P2][S5]B?[1-5B][.:,]?\s+(?=\S{2})/i.exec(text)
  if (logo) {
    const n = logo[0]
      .trim()
      .replace(/[.:,]$/, '')
      .slice(-1)
      .toUpperCase()
    return { platform: `ps${n === 'B' ? 3 : n}` as Platform, family: 'playstation', rest: text.slice(logo[0].length) }
  }
  const fuzzy = (t: string) => {
    const m = /^[^\p{L}\d$]*(?:[\p{L}\d][^\p{L}\d]+(?=[Pp]))?([\p{L}5$0]+)[\s.:·,'"?]*(\S(?=\s|$)|\d(?=\p{L}))?\s*/u.exec(t)
    if (!m || !looksLikePlayStation(m[1])) return undefined
    const n = m[2] && /^[1-5]$/.test(m[2]) ? Number(m[2]) : undefined
    const platform = n ? (`ps${n}` as Platform) : undefined
    return { ...(platform ? { platform } : {}), family: 'playstation' as const, rest: t.slice(m[0].length), size: m[1].length }
  }
  // « PlayS tation.2 », « PlayS ta tion.2 » : le mot coupé par des espaces. On essaie aussi en recollant les morceaux,
  // et on garde la lecture qui donne la console, sinon le mot le plus long.
  const tries = [text, text.replace(/\s+/, ''), text.replace(/\s+/, '').replace(/\s+/, '')]
  const best = tries
    .map(fuzzy)
    .filter((r) => r !== undefined)
    .sort((a, b) => Number(!!b.platform) - Number(!!a.platform) || b.size - a.size)[0]
  if (!best) return undefined
  return { ...(best.platform ? { platform: best.platform } : {}), family: best.family, rest: best.rest }
}

function looksLikeUpsideSerial(word: string): boolean {
  if (!/^[A-Z0-9]{4,5}$/.test(word) || !/^[SBU]/.test(word) || !word.endsWith('S')) return false
  const allowed = /\d/.test(word) || word.length === 5 ? 2 : 1
  return ['SLES', 'SCES', 'SLUS', 'SCUS', 'BLES', 'BCES', 'BLUS', 'ULES', 'UCES'].some((p) => editDistance(word, p, allowed) <= allowed)
}

export function isNotTitle(raw: string): boolean {
  // Code produit dans la ligne (« SOUARESOFT SLPS 00400~~1 ») : on juge le reste. « 2 DISCS » n'est jamais un titre.
  const line = stripSerials(raw).replace(DISCS, '').trim()
  if (!line) return true
  // Seulement la console (« aystatio », « PlayStation.2 ») : pas un titre.
  const prefix = consolePrefix(line)
  if (prefix && normalizeText(prefix.rest).replace(/\s/g, '').length < 3) return true
  // « Playstacion2Tekken 4 » : on juge le titre, sans la console collée devant.
  const key = normalizeText(prefix ? prefix.rest : line)
  // Moins de 3 lettres ou chiffres (PEGI « 12 », traits, reflets) : pas un titre.
  if (key.replace(/\s/g, '').length < 3 || /^\d+$/.test(key.replace(/\s/g, ''))) return true
  const words = key.split(' ')
  if (RATINGS.test(key) || PRODUCT_CODE.test(line.replace(/^[\s|.,;:]+|[\s|.,;:]+$/g, ''))) return true
  // Numéro de produit (« PPSA o8668 », « CUSA 12345 ») : il dit la console, pas le titre.
  if (SERIALS[words[0]] || isSerialPrefix(words[0])) return true
  const letters = key.replace(/[^a-z]/g, '').length
  // Reste d'un numéro de produit (« o8668 ») : surtout des chiffres, au plus une lettre.
  if (letters <= 1 && key.replace(/\D/g, '').length >= 3) return true
  // Fragments lus de travers (« SSe ») : moins de 4 lettres et aucun chiffre.
  if (letters < 4 && !/\d/.test(key)) return true
  // Charabia d'un texte lu à l'envers : aucun mot d'au moins 3 lettres avec une voyelle.
  if (!words.some((w) => /^[a-z]{3,}$/.test(w) && /[aeiouy]/.test(w)) && letters >= 4 && !/\d/.test(key)) return true
  // Codes, barres et numéros lus comme du texte (« CU66503 », « L916E2-22B1J23E », « 890-R-IY ») : aucun vrai mot, et
  // un mot mêlant lettres et chiffres, ou au moins 3 chiffres sans sigle en capitales (« NBA 2K22 » reste un titre).
  const realWord = words.some((w) => /^[a-z]{3,}$/.test(w) && /[aeiouy]/.test(w))
  const mixed = words.some((w) => /[a-z]/.test(w) && /\d/.test(w) && w.length >= 3)
  const acronym = /\b[A-Z]{3,}\b/.test(line)
  if (!realWord && (mixed || (key.replace(/\D/g, '').length >= 3 && !acronym))) {
    // « DRIV3R » : un 3 pour un E, c'est un mot.
    const asWord = (w: string) => w.replace(/3/g, 'e')
    if (!words.some((w) => /^[a-z]{4,}$/.test(asWord(w)) && /[aeiouy]/.test(asWord(w)))) return true
  }
  // Mot court seul, à la casse bizarre ou tout en minuscules (« osIN », « NomoN », « ontis ») : texte à l'envers mal lu.
  const single = line.trim().split(/\s+/)
  if (single.length === 1 && nearSerialPrefix(single[0])) return true
  // « SLES » lu à l'envers ou de travers (« S3TS », « SELLS », « ST1S ») : un seul mot en capitales, proche d'un préfixe.
  if (single.length === 1 && looksLikeUpsideSerial(single[0])) return true
  // « ōkami » : une lettre accentuée ou à macron, c'est un vrai mot, pas du texte à l'envers.
  const accented = /[à-ÿĀ-ž]/i.test(single[0]) && letters >= 4
  if (
    single.length === 1 &&
    letters <= 5 &&
    !accented &&
    !/^([A-ZÀ-Ý0-9]+|[A-ZÀ-Ý][a-zà-ÿ0-9]+)$/.test(single[0].replace(/[^\p{L}\d]/gu, ''))
  )
    return true
  // Morceau de « PlayStation » (« Staion ») seul sur sa ligne.
  if (words.length === 1 && words[0].length >= 5 && fitDistance(words[0], 'playstation') <= 1) return true
  // Charabia (« DaRN DNNNUNN ») : presque pas de voyelles.
  if (letters >= 8 && key.replace(/[^aeiouy]/g, '').length / letters < 0.2) return true
  if (LEGAL_WORDS.test(key)) return true
  if (PUBLISHER_WORDS.test(key) && words.length <= 5) return true
  // « Gintendo », « lintendo », « SQUARG ENIX » : une ou deux lettres mal lues.
  const close = (text: string, n: string) => {
    const allowed = n.length >= 8 ? 2 : n.length >= 5 ? 1 : 0
    // Comparé sans espaces : « SE5GAMES » est « 505 Games ».
    return editDistance(text.replace(/\s/g, ''), n.replace(/\s/g, ''), allowed) <= allowed
  }
  if (NOT_TITLES.some((n) => close(key, n))) return true
  // « SWITCH ID0 » : une console suivie d'un mot illisible.
  return words.length <= 2 && NOT_TITLES.some((n) => !n.includes(' ') && close(words[0], n))
}

/** Autant de « ( » que de « ) ». */
function balanced(text: string): boolean {
  return (text.match(/\(/g) ?? []).length === (text.match(/\)/g) ?? []).length
}

/** Nettoie un titre lu : guillemets parasites (« Mario Kart" 8 »), ™ ®, espaces. */
export function cleanOcrTitle(text: string): string {
  return (
    stripSerials(text)
      .replace(DISCS, '')
      // « II » lu comme deux barres : « Soulcalibur ||» → « Soulcalibur II ».
      .replace(/(?<=\s)(?:\|[|Il1]{1,2}|[Il1]\|[|Il1]?)(?=\s*$)/, (m) => 'I'.repeat(m.length))
      // ™ lu « "m » après un guillemet : « destinée"m » → « destinée ».
      .replace(/["”]\s?[mM]\b/g, '')
      // ® collé entre un mot et un chiffre : « Solid®4 » → « Solid 4 ».
      .replace(/(?<=\p{L})[™®](?=\d)/gu, ' ')
      .replace(/["“”™®©°]/g, '')
      // « Solid 4 :Guns » → « Solid 4: Guns ».
      .replace(/\s+:\s*(?=\S)/g, ': ')
      // ® lu « o » collé à un mot en capitales (« FANTASYo ») ; lettre minuscule seule en fin (« FANTASY i »).
      .replace(/([A-Z]{3,})o\b/g, '$1')
      .replace(/([A-Z]{3,}) [a-z]$/, '$1')
      // Première lettre lue en minuscule devant un mot en capitales : « sOUTH PARK » → « SOUTH PARK ».
      .replace(/^([a-z])(?=[A-Z]{3})/, (c: string) => c.toUpperCase())
      // ™ lu en lettres, collé au mot : « HeroesTM » → « Heroes ».
      .replace(/([a-zà-ÿ]{2,})TM\b/g, '$1')
      .replace(/([A-Z]{3,})TM\b/g, '$1')
      // « VIL » en fin de titre : le dernier I lu « L » (« FINAL FANTASY VIL » → « FINAL FANTASY VII »).
      .replace(/\b([IVX]{2,})[L|]$/, '$1I')
      // Espace manquant devant une initiale : « BANDICOOTN.SANE » → « BANDICOOT N.SANE ».
      .replace(/([A-Z]{4,})([A-Z])\.(?=[A-Z])/g, '$1 $2.')
      // Point à la place d'une espace devant un numéro : « Final Fantasy.X » → « Final Fantasy X ».
      .replace(/([a-z]{2,})\.(?=(?:[IVX]+|\d+)\b)/g, '$1 ')
      // Un zéro collé à des lettres est un O (« 0CTOPATH », « STAR 0CEAN ») ; « 2019 » ou « 8 » restent des nombres.
      .replace(/(?<!\d)0(?=[A-Za-zÀ-ÿ])|(?<=[A-Za-zÀ-ÿ])0(?!\d)/g, (_, at: number, all: string) =>
        /[a-zà-ÿ]/.test(all[at - 1] ?? '') ? 'o' : 'O',
      )
      .replace(/\s+/g, ' ')
      // Reste d'un tiret de fin lu avec un reflet (« FANTASY VII -! ») : pas un « ! » de titre (« Buzz! » reste).
      .replace(/\s[-–]+\s?[!?]+$/, '')
      .replace(/^[\s\-–:.,;|]+|[\s\-–:.,;|]+$/g, '')
      // Parenthèse seule au bord (reflet, bord de boîte) : retirée ; « (Original Soundtrack) » complète reste.
      .replace(/^[()]+|[()]+$/g, (m: string, _at: number, all: string) => (balanced(all) ? m : ''))
      .trim()
  )
}

/**
 * Logos d'éditeur ou de console : la même courte ligne lue sur au moins 3 tranches (« Nintendo », « SQUARE ENIX »,
 * « KONAMI »…), même avec une lettre mal lue. Marche pour un éditeur absent de la liste : deux jeux n'ont jamais le même titre.
 */
function repeatedLines(lines: OcrTextLine[]): Set<OcrTextLine> {
  const keys = lines.map((l) => normalizeText(l.text).replace(/\s/g, ''))
  const out = new Set<OcrTextLine>()
  keys.forEach((k, i) => {
    // Un logo est court et sans chiffre (« Just Dance 2019 » et « 2020 » sont deux jeux, pas un logo).
    if (k.length < 3 || k.length > 20 || /\d/.test(k) || lines[i].text.trim().split(/\s+/).length > 3) return
    const allowed = k.length >= 8 ? 2 : k.length >= 5 ? 1 : 0
    const twins = keys.filter((o) => editDistance(k, o, allowed) <= allowed).length
    if (twins >= 3) out.add(lines[i])
  })
  return out
}

/** Deux lectures du même titre (même sens ou un autre) : identiques à une ou deux lettres près, ou l'une dans l'autre. */
function sameTitle(a: string, b: string): boolean {
  const x = normalizeText(a).replace(/\s/g, '')
  const y = normalizeText(b).replace(/\s/g, '')
  if (!x || !y) return false
  if (x === y) return true
  // « ARMORED CORE 4 » et « Armored Core V » : numéros différents, deux jeux différents.
  const numbers = (t: string) =>
    normalizeText(t)
      .split(' ')
      .filter((w) => /^(\d+|[ivx]{1,4})$/.test(w))
      .join(' ')
  if (numbers(a) !== numbers(b)) return false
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
  const titles: { text: string; raw: string; block?: number; pass?: number; box?: OcrBox; console?: SpineTitle['console'] }[] = []
  const logos = repeatedLines(lines)
  for (const line of lines) {
    if (isNotTitle(line.text) || logos.has(line)) continue
    // « PlayStation 2 Freedom Fighters » : la console part du titre, elle sert à la console du jeu.
    const prefix = consolePrefix(line.text)
    const raw = prefix ? prefix.rest : line.text
    const text = cleanOcrTitle(raw)
    const console = prefix ? { ...(prefix.platform ? { platform: prefix.platform } : {}), family: prefix.family } : undefined
    const last = titles.at(-1)
    const sameBlock = last && line.block !== undefined && last.block === line.block
    // Même titre sur deux lignes : même bloc et suite évidente, ou même tranche sur la photo
    // (« Eiyuden Chronicle: Hundred » + « Heroes », « DRAGON QUEST XI S… » + « Édition ultime »).
    const continued = last && sameBlock && (CONTINUES.test(last.text) || /^[a-zà-ÿ]/.test(text)) ? last : undefined
    const host = prefix ? undefined : (continued ?? titles.find((t) => t.pass === line.pass && t.box && sameLineOfSpine(t.box, line.box)))
    if (host) {
      // « Édition ultime » lu avant le titre de sa tranche : la mention d'édition va à la fin.
      const before = EDITION.test(host.text) && !EDITION.test(text)
      host.text = before ? `${text} ${host.text}` : `${host.text} ${text}`
      host.raw = before ? `${raw} ${host.raw}` : `${host.raw} ${raw}`
      host.box = union(host.box, line.box)
    } else titles.push({ text, raw, block: line.block, pass: line.pass, box: line.box, ...(console ? { console } : {}) })
  }
  // Sans doublon : le même titre relu dans un autre sens, parfois avec une lettre de différence.
  const kept: SpineTitle[] = []
  for (const t of titles) {
    const title = cleanOcrTitle(t.text)
    if (!normalizeText(title)) continue
    // Positions connues : un doublon est le même endroit relu ; ailleurs, c'est une 2e boîte (« Kessen II » ×2) ou un
    // autre jeu de la série (« DYNASTY WARRIORS 2 » et « 5 »).
    const overlap = (a?: OcrBox, b?: OcrBox) => !a || !b || (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
    const twin = kept.find((k) => overlap(k.box, t.box) && sameTitle(k.title, title))
    // On garde la lecture la plus longue (la plus complète).
    if (twin) {
      if (title.length > twin.title.length) twin.title = title
    } else {
      const retries = ocrVariants(t.raw, title)
      kept.push({ title, pass: t.pass, box: t.box, ...(t.console ? { console: t.console } : {}), ...(retries.length ? { retries } : {}) })
    }
  }
  return kept
}

/**
 * Console lue sur une ligne : « PlayStation 2 » même mal lu, sinon le nom écrit (« Xbox One »), sinon le numéro de produit.
 * « PlayStation.2 » mal lu n'est jamais pris pour la PS1 : sans numéro lisible, pas de console.
 */
export function lineConsole(text: string): Platform | undefined {
  const prefix = consolePrefix(text)
  if (prefix) return prefix.platform
  return platformFromText(text) ?? platformFromSerial(text)
}

const ROMAN = /^(I{1,3}|IV|VI{0,3}|IX|XI{0,3})$/

/**
 * Autres lectures plausibles d'un titre, à chercher si le titre lu ne trouve rien d'identique (3 au plus) :
 * ™ ou ® lus comme une lettre (« ARMST™ », « OCEANO »), chiffre romain avec un I perdu ou en trop
 * (« FINAL FANTASY XI » pour XII), dernière lettre parasite (« STORY RH » pour « STORY R™ »).
 * La recherche ne garde une variante que si elle trouve un titre identique : une variante fausse ne coûte qu'une recherche.
 */
export function ocrVariants(raw: string, title: string): string[] {
  const out: string[] = [cleanOcrTitle(tmMisread(raw))]
  // Logo lu comme du texte devant un titre en capitales (« DiEp sosor KINGDOM HEARTS ») : le titre seul.
  const caps = /^(.+?)\s((?:[A-Z][A-Z0-9'&.:-]+(?:\s|$)){2,}.*)$/.exec(title)
  if (caps && /[a-z]/.test(caps[1]) && !/\b[A-Z]{3,}\b/.test(caps[1])) out.push(caps[2].trim())
  // Lettre parasite collée devant un mot en capitales (« HDARKNESS II », reste du « THE » en petit).
  const lead = /^[A-Z]([A-Z]{5,})\b(.*)$/.exec(title)
  if (lead) out.push(lead[1] + lead[2])
  // Petite lettre collée à la fin d'un mot en capitales : « TALES OF GRACESf » → « TALES OF GRACES f ».
  if (/[A-Z]{3,}[a-z]$/.test(title)) out.push(title.replace(/([A-Z]{3,})([a-z])$/, '$1 $2'))
  // ™ lu « M » au bout d'un mot en capitales (« LA VÉRITÉM ! »).
  if (/[A-ZÀ-Ý]{4,}M(?=\s*[!?]?$)/.test(title)) out.push(title.replace(/([A-ZÀ-Ý]{4,})M(?=\s*[!?]?$)/, '$1'))
  // Reste d'un ™ en fin de titre (« LA VÉRITÉ 9E ») : le titre sans ce bout.
  if (/\s\d[A-Z]$/.test(title)) out.push(title.replace(/\s\d[A-Z]$/, ''))
  // ™ lu « TH » collé au mot (« STAR OCEANTH ») ; ® lu « , » entre deux mots en capitales (« FANTASY, ORIGINS »).
  if (/[A-Z]{4,}TH\b/.test(title)) out.push(title.replace(/([A-Z]{4,})TH\b/, '$1'))
  if (/[A-Z]{3,}, [A-Z]{3,}/.test(title)) out.push(title.replace(/([A-Z]{3,}), (?=[A-Z]{3,})/, '$1 '))
  const words = title.split(' ')
  const roman = words.findIndex((w) => ROMAN.test(w.replace(/[:.,]$/, '')))
  if (roman >= 0) {
    const w = words[roman]
    const end = /[:.,]$/.test(w) ? w.slice(-1) : ''
    const core = end ? w.slice(0, -1) : w
    const swap = (to: string) => [...words.slice(0, roman), to + end, ...words.slice(roman + 1)].join(' ')
    if (core.endsWith('I') && core.length <= 3) out.push(swap(`${core}I`))
    if (core.length > 1 && core.endsWith('I')) out.push(swap(core.slice(0, -1)))
  }
  // Lettres parasites collées devant le titre (« OZHeavenly Sword »).
  const glued = /^[A-Z0-9]{1,2}(?=[A-Z][a-z])/.exec(title)
  if (glued) out.push(title.slice(glued[0].length))
  const last = words.at(-1) ?? ''
  if (/^[A-Z]{2}$/.test(last) && words.length > 1) out.push([...words.slice(0, -1), last[0]].join(' '))
  return [...new Set(out)].filter((v) => v && v !== title).slice(0, 3)
}

/** Le ™ lu comme une lettre collée au mot (« ARMST™ », « ZeldaM: ») : la lecture sans cette lettre. */
export function tmMisread(raw: string): string {
  // « ® » lu « O » collé au mot en capitales (« OCEANO », « QUESTO ») : seulement pour le 2e essai de recherche.
  return (
    raw
      .replace(/([A-Za-zÀ-ÿ]{3,})[TM]™/g, '$1')
      .replace(/([a-zà-ÿ]{3,})M(?=[\s:]|$)/g, '$1')
      .replace(/\b([A-Z0]{3,}[A-Z])O\b/g, '$1')
      // « Chroniclesi: » : ™ lu « i » avant les deux-points.
      .replace(/([a-z]{3,})i(?=:)/g, '$1')
  )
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
  const marks = lines.map((line) => ({ line, platform: lineConsole(line.text) })).filter((m) => m.platform)
  // Logo « Nintendo » (souvent mal lu : « Nintendo) », « Ninterndo ») sur la tranche.
  const nintendo = lines.filter((l) => editDistance(normalizeText(l.text).replace(/\s/g, ''), 'nintendo', 2) <= 2)
  // Console écrite sans numéro lisible (« PlayStation.? ») : celle de la même famille la plus lue sur la photo.
  const counts = new Map<Platform, number>()
  for (const t of titles) if (t.console?.platform) counts.set(t.console.platform, (counts.get(t.console.platform) ?? 0) + 1)
  const usual = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
  return titles.map((t) => {
    if (t.console?.platform) return t.console.platform
    if (t.console) return usual ?? (hint && /^ps\d$/.test(hint) ? hint : undefined)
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

/** Titre lisible : au moins 2 vrais mots (4 lettres et plus, avec une voyelle). Du japonais lu en lettres ne l'est pas. */
function readable(title: string): boolean {
  return (
    normalizeText(title)
      .split(' ')
      .filter((w) => /^[a-z]{4,}$/.test(w) && /[aeiouy]/.test(w)).length >= 2
  )
}

/** Le titre lu et celui de la base ont-ils au moins un mot en commun (à une lettre près) ? */
function shareWord(read: string, known: string): boolean {
  const k = titleWords(known)
  return titleWords(read).some((w) => w.length >= 4 && k.some((x) => editDistance(w, x, 1) <= 1))
}

/**
 * Vérifie chaque code lu avec le titre lu sur sa tranche : « BLUS 30504 » lu « 30604 » donne NASCAR sur la tranche de
 * « FIST OF THE NORTH STAR » : on cherche alors le code à un chiffre près qui colle au titre (Ken's Rage), sinon on
 * garde le code lu : le code du jeu passe avant le titre lu (règle de l'utilisateur). Un titre illisible (japonais) ne contredit rien : le code est gardé.
 */
export function checkSerials(
  titles: SpineTitle[],
  serials: KnownSerial[],
  lookup: (code: string) => { title: string; platform: Platform } | undefined,
): KnownSerial[] {
  return serials.flatMap((s) => {
    const read = s.box ? titles.filter((t) => t.box && sameSpine(t, { text: '', box: s.box })).map((t) => t.title) : []
    const legible = read.filter(readable)
    if (!legible.length || legible.some((t) => shareWord(t, s.title))) return [s]
    for (let i = 4; i < s.code.length; i++) {
      for (let d = 0; d <= 9; d++) {
        const code = s.code.slice(0, i) + d + s.code.slice(i + 1)
        const hit = code !== s.code ? lookup(code) : undefined
        if (hit && legible.some((t) => shareWord(t, hit.title))) return [{ ...s, code, ...hit }]
      }
    }
    // Règle de l'utilisateur : le code du jeu est la base fiable. Sans réparation possible, on garde le code lu.
    return [s]
  })
}

/** Un code produit lu, avec ce que la base en dit (titre exact, console). */
export interface KnownSerial {
  code: string
  box?: OcrBox
  title: string
  platform: Platform
}

/** Les mots d'un titre (sans « the », « of »…) : pour rapprocher un titre lu du titre de la base. */
const titleWords = (t: string) =>
  normalizeText(t)
    .split(' ')
    .filter((w) => w.length > 2 && !['the', 'and', 'les', 'des'].includes(w))

/**
 * Titres lus + codes produit reconnus : le code donne le titre exact et la console. Il remplace le titre lu sur la
 * même tranche (ou qui lui ressemble) ; un code sans titre lu (titre japonais, illisible) devient un objet à part.
 */
export function mergeSerials(
  titles: SpineTitle[],
  serials: KnownSerial[],
): { title: string; platform?: Platform; fromSerial?: string; index?: number }[] {
  const claimed = new Map<number, KnownSerial>()
  const absorbed = new Set<number>()
  const extra: KnownSerial[] = []
  for (const s of serials) {
    const words = titleWords(s.title)
    const close = (t: SpineTitle) => {
      const read = titleWords(t.title)
      return read.length > 0 && read.filter((w) => words.some((x) => editDistance(w, x, 1) <= 1)).length / read.length >= 0.5
    }
    const free = titles.map((t, i) => ({ t, i })).filter(({ i }) => !claimed.has(i))
    const onSpine = s.box ? free.find(({ t }) => t.box && sameSpine(t, { text: '', box: s.box })) : undefined
    // Sans position (code lu seul) : le titre qui lui ressemble. Avec position : seulement sa tranche, car un code
    // ailleurs sur la photo est un autre exemplaire (« Xenogears » + « ゼノギアス », deux boîtes du même jeu).
    const match = s.box ? onSpine : free.find(({ t }) => close(t))
    if (match) {
      claimed.set(match.i, s)
      // Le reste lu sur cette tranche (japonais lu en lettres, sous-titre, mentions) est absorbé par le code.
      if (s.box) for (const { t, i } of free) if (i !== match.i && t.box && sameSpine(t, { text: '', box: s.box })) absorbed.add(i)
      // Compilation (« Tales of Symphonia Chronicles + Tales of Graces f ») : chaque jeu du coffret est lu comme un
      // titre à part sur la tranche. Ils sont absorbés par le code, même si leur ligne déborde de sa tranche.
      const parts = s.title.split(/\s[+/]\s/).map(titleWords)
      if (parts.length > 1)
        for (const { t, i } of free) {
          const read = titleWords(t.title)
          const inPart = parts.some((p) => read.length > 0 && read.every((w) => p.some((x) => editDistance(w, x, 1) <= 1)))
          if (i !== match.i && inPart) absorbed.add(i)
        }
    } else extra.push(s)
  }
  return [
    ...titles.flatMap((t, i) => {
      if (absorbed.has(i)) return []
      const s = claimed.get(i)
      return [s ? { title: s.title, platform: s.platform, fromSerial: s.code, index: i } : { title: t.title, index: i }]
    }),
    ...extra.map((s) => ({ title: s.title, platform: s.platform, fromSerial: s.code })),
  ]
}

/** Ordre de la photo : de gauche à droite si les tranches sont debout, sinon de haut en bas. Sans cadre : à la fin. */
export function photoOrder<T>(items: T[], boxOf: (item: T) => OcrBox | undefined): T[] {
  const placed = items.flatMap((item) => {
    const box = boxOf(item)
    return box ? [{ item, box }] : []
  })
  const standing = placed.filter(({ box }) => box.bottom - box.top > box.right - box.left).length > placed.length / 2
  placed.sort((a, b) => (standing ? a.box.left - b.box.left : a.box.top - b.box.top || a.box.left - b.box.left))
  return [...placed.map((p) => p.item), ...items.filter((i) => !boxOf(i))]
}
