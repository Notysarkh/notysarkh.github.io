import type { Platform } from '../db/types'
import type { OcrBox, OcrTextLine } from './ocrItems'

// Codes produit imprimés sur les tranches Sony (SLES 02688, BLES-01016, ULES 01505, SLPS 02364~5…).
// Lus sur la photo, ils donnent le titre exact (base libretro / Redump), la console et la région,
// même quand le titre est en japonais ou illisible.

/** Préfixe → console. Les préfixes S*** servent à la PS1 et à la PS2 : le numéro tranche (voir platformOfCode). */
const PREFIXES: Record<string, Platform> = {
  SLES: 'ps1',
  SCES: 'ps1',
  SLUS: 'ps1',
  SCUS: 'ps1',
  SLPS: 'ps1',
  SLPM: 'ps1',
  SCPS: 'ps1',
  SCED: 'ps1',
  SLKA: 'ps2',
  SCAJ: 'ps2',
  SCKA: 'ps2',
  BLES: 'ps3',
  BCES: 'ps3',
  BLUS: 'ps3',
  BCUS: 'ps3',
  BLJM: 'ps3',
  BCJS: 'ps3',
  BLJS: 'ps3',
  BCAS: 'ps3',
  BLAS: 'ps3',
  BCKS: 'ps3',
  ULES: 'psp',
  UCES: 'psp',
  ULUS: 'psp',
  UCUS: 'psp',
  ULJM: 'psp',
  ULJS: 'psp',
  UCJS: 'psp',
  ULAS: 'psp',
  UCAS: 'psp',
  PCSB: 'vita',
  PCSE: 'vita',
  PCSF: 'vita',
  PCSG: 'vita',
  PCSH: 'vita',
  CUSA: 'ps4',
  PLAS: 'ps4',
  PPSA: 'ps5',
  ECAS: 'ps5',
  ELAS: 'ps5',
}

export interface SerialMark {
  /** « SLES02688 » : préfixe et 5 chiffres, sans tiret. */
  code: string
  box?: OcrBox
}

/** Console d'un code produit, sans base : PS1 et PS2 se partagent les préfixes S***, le numéro les sépare. */
export function platformOfCode(code: string): Platform | undefined {
  const prefix = code.slice(0, 4)
  const p = PREFIXES[prefix]
  if (p !== 'ps1') return p
  const n = Number(code.slice(4))
  if (prefix === 'SLPM') return n >= 80000 ? 'ps1' : n >= 60000 ? 'ps2' : 'ps1'
  return n >= 20000 ? 'ps2' : 'ps1'
}

/** Chiffres lus avec des lettres qui leur ressemblent (« RLO15 », « 0I388 »). */
const digits = (s: string) =>
  s
    .replace(/[Oo]/g, '0')
    .replace(/[IlL|]/g, '1')
    .replace(/[Ss]/g, '5')
    .replace(/B/g, '8')

// 5 chiffres ; un 6e chiffre est le n° de disque mal lu (« SLPS 01160~1 » lu « 011601 »).
const FULL = /\b([A-Z]{4})\s*[-_.]?\s*([0-9OIl]{5})/
// Préfixe seul en fin de ligne, parfois après l'éditeur (« SOUARESOFT SLPs » puis « 00400-~1 » en dessous).
const PREFIX_ONLY = /(?:^|\s)\(?([A-Z]{4})[-\s]?$/
// Le 5 de tête est parfois lu « S » (« S3819 » pour 53819) : le code n'est gardé que s'il existe dans la base.
const NUMBER_ONLY = /^\(?([0-9OIlS][0-9OIl]{4})/

const centre = (b: OcrBox) => [(b.left + b.right) / 2, (b.top + b.bottom) / 2]

/**
 * Codes produit lus sur la photo : sur une ligne (« SLES-02966 », « SLPS 02364~5 »), ou en deux lignes
 * l'une au-dessus de l'autre (« BLES » puis « 01016 ») : on associe alors le préfixe au numéro le plus proche.
 */
export function findSerials(lines: OcrTextLine[]): SerialMark[] {
  const found: SerialMark[] = []
  const prefixes: { prefix: string; box: OcrBox }[] = []
  const numbers: { n: string; box: OcrBox; used?: boolean }[] = []
  for (const line of lines) {
    const text = line.text.trim()
    const full = FULL.exec(text.toUpperCase().replace(/^\(/, ''))
    if (full && PREFIXES[full[1]]) {
      found.push({ code: full[1] + digits(full[2]), box: line.box })
      continue
    }
    const pre = PREFIX_ONLY.exec(text.toUpperCase())
    if (pre && PREFIXES[pre[1]] && line.box) {
      prefixes.push({ prefix: pre[1], box: line.box })
      continue
    }
    const num = NUMBER_ONLY.exec(text)
    if (num && line.box) numbers.push({ n: digits(num[1]), box: line.box })
  }
  for (const { prefix, box } of prefixes) {
    const [x, y] = centre(box)
    const w = box.right - box.left
    const h = box.bottom - box.top
    // Le numéro est imprimé juste sous le préfixe, sur la même tranche : aligné avec lui dans le sens de lecture,
    // décalé d'une ou deux lignes en travers. Un numéro sur la tranche voisine n'est jamais pris.
    const horizontal = w >= h
    const near = numbers
      .filter((n) => !n.used)
      .map((n) => {
        const [nx, ny] = centre(n.box)
        const along = horizontal ? Math.abs(nx - x) : Math.abs(ny - y)
        const across = horizontal ? Math.abs(ny - y) : Math.abs(nx - x)
        // Sur la même ligne, juste après (« SOUARESOFT SLPS » puis « 00400~1 ») : écart entre les deux cadres.
        const after = horizontal
          ? Math.max(n.box.left - box.right, box.left - n.box.right)
          : Math.max(n.box.top - box.bottom, box.top - n.box.bottom)
        return { n, along, across, after }
      })
      .filter(
        (c) =>
          (c.along <= 0.6 * Math.max(w, h) && c.across <= 2.5 * Math.min(w, h)) ||
          (c.across <= 0.6 * Math.min(w, h) && c.after <= 2 * Math.min(w, h)),
      )
      .map((c) => ({ n: c.n, d: Math.hypot(c.along, c.across) }))
      .sort((a, b) => a.d - b.d)[0]
    if (!near) continue
    near.n.used = true
    found.push({
      code: prefix + near.n.n,
      box: {
        left: Math.min(box.left, near.n.box.left),
        top: Math.min(box.top, near.n.box.top),
        right: Math.max(box.right, near.n.box.right),
        bottom: Math.max(box.bottom, near.n.box.bottom),
      },
    })
  }
  // Même code lu deux fois au même endroit : un seul. Ailleurs sur la photo : un 2e exemplaire du même jeu.
  const overlap = (a?: OcrBox, b?: OcrBox) => !a || !b || (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
  return found.filter((s, i) => found.findIndex((o) => o.code === s.code && overlap(o.box, s.box)) === i)
}

/** Retire les codes produit d'une ligne (« SOUARESOFT SLPS 00400~~1 » → « SOUARESOFT »). */
export function stripSerials(text: string): string {
  return text
    .replace(/\(?\b([A-Z]{4})\s*[-_.]?\s*[0-9OIl]{5}[0-9~\-–/A-Z]*\)?/g, (m, prefix: string) => (PREFIXES[prefix] ? '' : m))
    .replace(/\s+/g, ' ')
    .trim()
}

/** Est-ce le préfixe d'un code produit (ligne à écarter des titres) ? */
export function isSerialPrefix(word: string): boolean {
  return !!PREFIXES[word.toUpperCase()]
}

/** Préfixe de code mal lu (« SGES » pour SCES, « SLFS » pour SLES) : 4 capitales, une seule lettre de différence. */
export function nearSerialPrefix(word: string): boolean {
  if (!/^[A-Z]{2}(ES|US|PS|PM|JM|JS)$/.test(word)) return false
  return Object.keys(PREFIXES).some((p) => [...p].filter((c, i) => c !== word[i]).length <= 1)
}
