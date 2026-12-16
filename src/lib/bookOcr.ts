import { cleanOcrTitle, fitDistance, isNotTitle, type OcrBox, type OcrTextLine } from './ocrItems'
import { normalizeText } from './text'

// Livres sans clé : une tranche ou une couverture porte plusieurs lignes (titre sur 2 lignes, sous-titre, auteur).
// ML Kit les rend une par une : on les regroupe par objet d'après leur place sur la photo et la taille des lettres,
// puis on garde le plus gros texte comme titre et un nom comme auteur.

export interface BookRead {
  title: string
  creator?: string
  box: OcrBox
}

/** Éditeurs et logos courants sur les tranches et couvertures (pas des titres). */
const PUBLISHERS = [
  'larousse',
  'hachette',
  'marabout',
  'gallimard',
  'flammarion',
  'pocket',
  'folio',
  'livre de poche',
  'jai lu',
  'points',
  'seuil',
  'albin michel',
  'actes sud',
  'grasset',
  'fayard',
  'robert laffont',
  'glenat',
  'dargaud',
  'dupuis',
  'casterman',
  'delcourt',
  'soleil',
  'kana',
  'pika',
  'ki oon',
  'penguin',
  'vintage',
  'harpercollins',
  'phaidon',
  'taschen',
  'solar',
  'first',
  'mango',
  'potter',
  'clarkson potter',
  'ten speed press',
  'chronicle books',
  'national geographic',
  'la decouverte',
  'libretto',
  'payot',
  'rivages',
  'stock',
  'denoel',
  'julliard',
  'belfond',
  'milan',
  'nathan',
  'bayard',
  'ecole des loisirs',
  'futuropolis',
  'lombard',
  'bamboo',
  'urban comics',
  'panini',
]

/** Texte illisible : casse mélangée dans un mot (« anVNAREINVHGIIS »), pas de voyelle, ou presque que des chiffres. */
export function isGarbled(text: string): boolean {
  const t = text.trim()
  if (/[a-z]{2}[A-Z]{3}|[A-Z]{2}[a-z][A-Z]{2}/.test(t)) return true
  const letters = t.replace(/[^\p{L}]/gu, '')
  if (letters.length >= 5 && !/[aeiouyàâäéèêëîïôöùûü]/i.test(letters)) return true
  return false
}

/** Logo d'éditeur (« LAROUSSE », « NATIONAL GEOGRAPHIC », ou un morceau : « APHIC », « GEOCDAS »). */
function isPublisher(text: string): boolean {
  const key = normalizeText(text)
    .replace(/[^a-z ]/g, '')
    .trim()
  if (!key) return false
  const flat = key.replace(/\s/g, '')
  return PUBLISHERS.some((p) => {
    const pf = p.replace(/\s/g, '')
    if (flat === pf) return true
    // Le nom entier mal lu (une faute pour 5 lettres), ou un morceau d'un long nom (« aphic » dans « geographic »).
    if (flat.length >= 5 && Math.abs(flat.length - pf.length) <= 1 && fitDistance(flat, pf) <= Math.floor(flat.length / 5)) return true
    if (pf.length >= 10 && flat.length >= 5 && pf.includes(flat)) return true
    return pf.length >= 10 && flat.length >= 6 && !key.includes(' ') && fitDistance(flat, pf) <= Math.ceil(flat.length / 3)
  })
}

/** Ligne à ignorer complètement : charabia, éditeur, numéro (ISBN, prix), lettre seule. */
function isNoise(text: string): boolean {
  const letters = text.replace(/[^\p{L}]/gu, '')
  if (letters.length < 2) return true
  if (text.replace(/\D/g, '').length > letters.length) return true
  return isGarbled(text) || isPublisher(text)
}

interface Placed {
  line: OcrTextLine
  box: OcrBox
  horizontal: boolean
  /** Taille des lettres : hauteur de la ligne (ou largeur si elle se lit de haut en bas). */
  font: number
  length: number
}

function place(line: OcrTextLine & { box: OcrBox }): Placed {
  const w = line.box.right - line.box.left
  const h = line.box.bottom - line.box.top
  const horizontal = w >= h
  return { line, box: line.box, horizontal, font: Math.max(1, horizontal ? h : w), length: horizontal ? w : h }
}

/** Écart entre deux cadres (0 s'ils se touchent). */
function gap(a: OcrBox, b: OcrBox): number {
  const dx = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right))
  const dy = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom))
  return Math.hypot(dx, dy)
}

function overlap(a0: number, a1: number, b0: number, b1: number): number {
  return Math.min(a1, b1) - Math.max(a0, b0)
}

/** Deux lignes du même objet : l'une sous l'autre (ou à la suite) avec des lettres de même taille. */
function together(a: Placed, b: Placed): boolean {
  if (a.horizontal !== b.horizontal) return false
  const ratio = Math.max(a.font, b.font) / Math.min(a.font, b.font)
  if (ratio > 1.4) return false
  const f = Math.max(a.font, b.font)
  const [a0, a1, b0, b1] = a.horizontal
    ? [a.box.left, a.box.right, b.box.left, b.box.right]
    : [a.box.top, a.box.bottom, b.box.top, b.box.bottom]
  const [c0, c1, d0, d1] = a.horizontal
    ? [a.box.top, a.box.bottom, b.box.top, b.box.bottom]
    : [a.box.left, a.box.right, b.box.left, b.box.right]
  // L'une sous l'autre : elles se chevauchent dans le sens de lecture, séparées de moins d'une ligne.
  const stacked = overlap(a0, a1, b0, b1) > 0 && -overlap(c0, c1, d0, d1) <= 1.5 * f
  // À la suite sur la même ligne : même hauteur, petit blanc entre les deux.
  const inline = overlap(c0, c1, d0, d1) >= 0.7 * Math.min(a.font, b.font) && -overlap(a0, a1, b0, b1) <= 0.6 * f
  return stacked || inline
}

/** La ligne c est entre a et b (dans le sens où elles s'empilent), en face des deux. */
function between(a: Placed, b: Placed, c: Placed): boolean {
  const [lo, hi] = a.horizontal
    ? [Math.min(a.box.bottom, b.box.bottom), Math.max(a.box.top, b.box.top)]
    : [Math.min(a.box.right, b.box.right), Math.max(a.box.left, b.box.left)]
  const mid = a.horizontal ? (c.box.top + c.box.bottom) / 2 : (c.box.left + c.box.right) / 2
  if (!(mid > lo && mid < hi)) return false
  return a.horizontal
    ? overlap(a.box.left, a.box.right, c.box.left, c.box.right) > 0 && overlap(b.box.left, b.box.right, c.box.left, c.box.right) > 0
    : overlap(a.box.top, a.box.bottom, c.box.top, c.box.bottom) > 0 && overlap(b.box.top, b.box.bottom, c.box.top, c.box.bottom) > 0
}

/** Ligne posée sur la tranche d'un long titre (auteur en travers en haut de la tranche, éditeur en bas). */
function onSpineOf(spine: Placed, p: Placed): boolean {
  if (spine.length < 6 * spine.font || p.font > spine.font) return false
  const vertical = !spine.horizontal
  const centre = vertical ? (p.box.left + p.box.right) / 2 : (p.box.top + p.box.bottom) / 2
  const mid = vertical ? (spine.box.left + spine.box.right) / 2 : (spine.box.top + spine.box.bottom) / 2
  // En travers (auteur en haut de la tranche) : n'importe où sur la largeur de la tranche. Dans le même sens :
  // dans l'alignement du titre (« À la table d'une famille chinoise | Éliane Cheung »), pas sur la tranche voisine.
  const across = p.horizontal !== spine.horizontal
  if (Math.abs(centre - mid) > (across ? 2 : 0.6) * spine.font) return false
  return gap(spine.box, p.box) <= spine.length * 0.6
}

const STOP =
  /^(de|du|des|la|le|les|et|à|a|au|aux|of|the|and|to|from|in|for|on|pour|avec|sur|dans|un|une|en|my|your|our|his|her|their|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|votre|nos|vos|leur|leurs|je|tu|il|elle|nous|vous|ils|elles|c'est|cest|ce|qui|que|is|are|we|you)$/i

/** Ressemble à un ou plusieurs noms : 1 à 8 mots qui commencent par une capitale, sans petits mots. */
function looksLikeNames(text: string): boolean {
  const words = text.replace(/[.,&]/g, ' ').split(/\s+/).filter(Boolean)
  if (!words.length || words.length > 8) return false
  return words.every((w) => /^\p{Lu}[\p{L}'’-]*$/u.test(w) && !STOP.test(w) && w.length >= 2) && !/\d/.test(text)
}

/** Ordre de lecture des lignes d'un objet. */
function readingOrder(a: Placed, b: Placed): number {
  if (a.horizontal) return Math.abs(a.box.top - b.box.top) < 0.5 * a.font ? a.box.left - b.box.left : a.box.top - b.box.top
  return a.box.left - b.box.left || a.box.top - b.box.top
}

export function bookItems(lines: OcrTextLine[]): BookRead[] {
  const placed = lines.filter((l): l is OcrTextLine & { box: OcrBox } => !!l.box && !isNoise(l.text)).map(place)
  // Regroupement (union-find) : même bloc ML Kit, lignes voisines de même taille, lignes posées sur une tranche.
  const parent = placed.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i]
      const b = placed[j]
      const sameBlock = a.line.block !== undefined && a.line.block === b.line.block && a.line.pass === b.line.pass
      const near = sameBlock && gap(a.box, b.box) <= 2 * Math.max(a.font, b.font)
      // Deux lignes l'une sous l'autre ne vont ensemble que si aucune ligne n'est entre elles
      // (« SALOMÉ SAQUÉ » au-dessus de « C'EST DANS » ne rejoint pas « VOTRE TÊTE » en sautant une ligne).
      const stacked = together(a, b) && !placed.some((c) => c !== a && c !== b && between(a, b, c))
      if (near || stacked || onSpineOf(a, b) || onSpineOf(b, a)) parent[find(i)] = find(j)
    }
  }
  const groups = new Map<number, Placed[]>()
  placed.forEach((p, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), p]))
  const parts: Part[] = [...groups.values()].map(makePart)
  // Petit texte près d'un titre (auteur, sous-titre) ou nom seul (« SALOMÉ SAQUÉ ») : il va avec le titre voisin.
  // Seul un groupe qui a un vrai titre accueille les autres (« BMK » n'attire pas « CUISINES D'AFRIQUE… »).
  // On recommence tant que des noms s'ajoutent : « Bill Leung » rejoint le titre via « Kaitlin Leung ».
  parts.sort((a, b) => b.font - a.font)
  let changed = true
  while (changed) {
    changed = false
    for (const part of parts) {
      if (part.host || part.guest) continue
      const names = part.names && part.members.length <= 3
      const host = parts
        .filter((k) => k !== part && !k.host && !!k.title && !k.names && (part.font <= 0.7 * k.font || names))
        // Tout près du titre (deux lignes de titre au plus) et en face de lui : sous un titre couché, à côté d'un
        // titre debout. Un nom peut être décalé (« Éliane Cheung » dans l'alignement du titre, sur sa tranche).
        .filter((k) => (names && gap(k.home, part.box) <= 2 * k.font) || facing(k, part))
        .sort((a, b) => gap(a.home, part.box) - gap(b.home, part.box))[0]
      if (!host) continue
      host.minor.push(...part.members)
      host.guest = true
      // Le titre s'étend de proche en proche (« Bill Leung / Judy Leung / … », sous-titre sur plusieurs lignes).
      host.home = union(host.home, part.box)
      host.box = union(host.box, part.box)
      part.host = host
      changed = true
    }
  }
  const out: BookRead[] = []
  for (const part of parts) {
    if (part.host || !part.title) continue
    // Auteur : le texte plus petit qui ressemble à des noms (« Sandra Thomann », « Bill Leung Judy Leung… »).
    const small = [...part.minor, ...part.members.filter((m) => !part.big.includes(m))].sort(readingOrder)
    const names = small.map((m) => cleanOcrTitle(m.line.text)).filter(looksLikeNames)
    // Le premier nom (« Sandra Thomann »), ou les deux premiers mots d'une liste coupée ligne par ligne (« Bill » « Leung »).
    const first = names[0]?.split(' ') ?? []
    const creator = first.length >= 2 ? first.slice(0, 4).join(' ') : names.join(' ').split(' ').slice(0, 2).join(' ')
    out.push({ title: part.title, ...(creator ? { creator } : {}), box: part.box })
  }
  // Ordre de la photo : de gauche à droite pour une rangée de tranches debout, sinon de haut en bas.
  const standing = out.filter((o) => o.box.bottom - o.box.top > o.box.right - o.box.left).length > out.length / 2
  return out.sort((a, b) => (standing ? a.box.left - b.box.left : a.box.top - b.box.top || a.box.left - b.box.left))
}

interface Part {
  members: Placed[]
  /** Lignes venues d'un groupe voisin plus petit (auteur, sous-titre). */
  minor: Placed[]
  /** Lignes du titre : les plus grosses lettres du groupe. */
  big: Placed[]
  font: number
  box: OcrBox
  /** Cadre du titre (plus les noms ajoutés), pour juger ce qui est « tout près ». */
  home: OcrBox
  title: string
  /** Le groupe n'est fait que de noms (« SALOMÉ SAQUÉ », « Bill Leung »). */
  names: boolean
  host?: Part
  /** Le groupe a déjà accueilli un voisin : il ne peut plus être accueilli lui-même. */
  guest?: boolean
}

/** « The », « of », « de » : petits mots gardés dans un titre en plusieurs lignes (« The / Woks / of / Life »). */
const titleish = (p: Placed) => !isNotTitle(p.line.text) || p.line.text.split(/\s+/).every((w) => STOP.test(w))

function makePart(members: Placed[]): Part {
  const usable = members.filter(titleish)
  const font = Math.max(0, ...usable.map((m) => m.font))
  // Lignes du titre : lettres au moins à moitié aussi grosses que les plus grosses (« Requiem » + « pour Gaza »).
  // Les petits mots écartés seuls (« LES », « BOUTS ») restent dans le titre quand ils ont la taille du titre.
  const big = members.filter((m) => m.font >= 0.5 * font).sort(readingOrder)
  const title = cleanOcrTitle(big.map((m) => m.line.text).join(' '))
  const box = members.map((m) => m.box).reduce(union)
  // Le titre seul (sans l'auteur en travers en haut de la tranche) : sert à juger ce qui est en face.
  const home = (big.length ? big : members).map((m) => m.box).reduce(union)
  return {
    members,
    minor: [],
    big,
    font: font || Math.max(...members.map((m) => m.font)),
    box,
    home,
    // Titre jugé en entier (« The Woks of Life »), pas mot par mot.
    title: title && !isNotTitle(title) ? title : '',
    names: isNameList(members),
  }
}

/** Noms écrits en minuscules (« Sandra Thomann ») : un titre en capitales (« PLUIE ALCIDE ») n'est pas pris pour un nom. */
function isNameList(members: Placed[]): boolean {
  const t = cleanOcrTitle(
    [...members]
      .sort(readingOrder)
      .map((m) => m.line.text)
      .join(' '),
  )
  return looksLikeNames(t) && /\p{Ll}/u.test(t)
}

/**
 * Le morceau est en face du titre. Titre couché (couverture) : dessous ou dessus, dans la même colonne.
 * Titre debout (tranche) : dans la colonne de la tranche, ou collé à côté (même tranche). Un titre debout voisin,
 * sur la tranche d'à côté, n'est jamais pris.
 */
function facing(k: Part, part: Part): boolean {
  const column = overlap(k.home.left, k.home.right, part.box.left, part.box.right) > 0
  const d = gap(k.home, part.box)
  if (k.big.every((m) => m.horizontal)) return column && d <= 2.5 * k.font
  return (column && d <= 2.5 * k.font) || d <= 0.5 * k.font
}

function union(a: OcrBox, b: OcrBox): OcrBox {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }
}
