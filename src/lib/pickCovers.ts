/** Tirage au sort des pochettes de l'accueil. Le tirage ne dépend que de la graine et des fiches : tant que la graine
 *  ne change pas, ajouter ou modifier une fiche ne fait pas sauter toutes les pochettes à l'écran. */

/** Rang d'une fiche pour cette graine (FNV-1a, puis mélange). */
function rank(id: string, seed: number): number {
  let h = 2166136261 ^ seed
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return (h ^ (h >>> 15)) >>> 0
}

/** `count` fiches au hasard ; celles de `avoid` (déjà vues la fois d'avant) seulement s'il n'y en a pas assez d'autres. */
export function pickRandom<T extends { id: string }>(items: T[], count: number, seed: number, avoid: ReadonlySet<string>): T[] {
  // Une seule lecture de la liste, sans la trier : on garde les meilleurs au fur et à mesure.
  const best: { item: T; score: number }[] = []
  for (const item of items) {
    const score = rank(item.id, seed) + (avoid.has(item.id) ? 2 ** 32 : 0)
    if (best.length === count && score >= best[count - 1]!.score) continue
    best.push({ item, score })
    best.sort((a, b) => a.score - b.score)
    if (best.length > count) best.pop()
  }
  return best.map((b) => b.item)
}
