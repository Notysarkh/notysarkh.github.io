import { normalizeText } from './text'

// Lignes lues par l'OCR local (lecture sans clé) : on garde les lignes sûres, une seule fois chacune.
// Une rangée de tranches est lue dans les deux sens (90° et 270°) : le mauvais sens donne du charabia
// avec un score bas, le bon sens donne le texte avec un score haut.

export interface OcrLine {
  text: string
  /** Confiance moyenne de la lecture, de 0 à 1. */
  score: number
}

/** Score minimal pour garder une ligne (HYPOTHÈSE : à ajuster sur de vraies photos). */
export const MIN_SCORE = 0.75

/** Garde les lignes assez sûres et assez longues, sans doublon (le meilleur score l'emporte), dans l'ordre de lecture. */
export function cleanOcrLines(lines: OcrLine[], minScore = MIN_SCORE): OcrLine[] {
  const best = new Map<string, OcrLine>()
  for (const line of lines) {
    const text = line.text.replace(/\s+/g, ' ').trim()
    const key = normalizeText(text).replace(/\s+/g, '')
    // Moins de 2 lettres ou chiffres : bruit (trait, reflet…).
    if (key.length < 2 || line.score < minScore) continue
    const known = best.get(key)
    if (!known || line.score > known.score) best.set(key, { text, score: line.score })
  }
  return [...best.values()]
}
