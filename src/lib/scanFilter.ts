import { canonicalBarcode, isValidGtin } from './barcode'

// Tri des codes-barres vus par la caméra, image après image.
//
// - Clé de contrôle bonne ET même code lu deux fois : une image floue donne parfois un faux code à la clé juste
//   (simulation du 23/12/2026 : 11 lectures sur 203), jamais deux fois le même.
// - Deux codes dans le cadre (étiquette de prix, boîte voisine) : le plus proche du centre, celui que tu vises.

export interface Detection {
  rawValue: string
  boundingBox?: { x: number; y: number; width: number; height: number }
}

/** Le même code doit être relu dans ce délai. */
const CONFIRM_MS = 1500
/** Un même code n'est pas renvoyé pendant ce délai. */
const REPEAT_MS = 4000

/** Renvoie, pour chaque image, le code confirmé (ou rien). `center` : le milieu de l'image analysée. */
export function createScanFilter() {
  const seen = new Map<string, number>()
  const sent = new Map<string, number>()
  return (found: Detection[], center: { x: number; y: number }, now = Date.now()): string | undefined => {
    const distance = ({ boundingBox: b }: Detection) => (b ? Math.hypot(b.x + b.width / 2 - center.x, b.y + b.height / 2 - center.y) : 0)
    const code = found
      .map((d) => ({ code: canonicalBarcode(d.rawValue), far: distance(d) }))
      .filter((d) => isValidGtin(d.code))
      .sort((a, b) => a.far - b.far)[0]?.code
    if (!code) return undefined
    const before = seen.get(code)
    if (before === undefined || now - before >= CONFIRM_MS) {
      for (const [k, at] of seen) if (now - at >= CONFIRM_MS) seen.delete(k)
      seen.set(code, now)
      return undefined
    }
    seen.delete(code)
    if ((sent.get(code) ?? -Infinity) > now - REPEAT_MS) return undefined
    sent.set(code, now)
    return code
  }
}
