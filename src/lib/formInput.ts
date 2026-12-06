// Lecture des champs de formulaire saisis au clavier.

/** Liste séparée par des virgules (genres, styles…) ; les morceaux vides sont ignorés. */
export function toList(text: string): string[] {
  return text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

/** Nombre saisi (virgule ou point) ; vide ou illisible → undefined. */
export function toNumber(text: string): number | undefined {
  const n = Number(text.replace(',', '.'))
  return text.trim() && Number.isFinite(n) ? n : undefined
}
