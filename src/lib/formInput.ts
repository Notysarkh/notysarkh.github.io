// Lecture des champs de formulaire saisis au clavier.

/** Genre Discogs dont le nom contient des virgules : une seule valeur. */
const FOLK = 'Folk, World, & Country'
const FOLK_TYPED = /folk\s*,\s*world\s*,\s*&\s*country/gi

/** Liste séparée par des virgules (genres, styles…) ; les morceaux vides sont ignorés. */
export function toList(text: string): string[] {
  return text
    .replace(FOLK_TYPED, '\u0000')
    .split(',')
    .map((s) => s.trim().replace('\u0000', FOLK))
    .filter(Boolean)
}

/** Nombre saisi (virgule ou point) ; vide ou illisible → undefined. */
export function toNumber(text: string): number | undefined {
  const n = Number(text.replace(',', '.'))
  return text.trim() && Number.isFinite(n) ? n : undefined
}
