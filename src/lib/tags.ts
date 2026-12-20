import { normalizeText } from './text'

// Étiquettes libres sur les objets (« Dédicacé », « Édition limitée », « À revendre »…), 2.2, option B.
// Une étiquette est un court texte ; deux écritures qui ne diffèrent que par les majuscules ou les accents
// sont la même étiquette (la première écriture rencontrée est gardée).

/** Longueur maximale d'une étiquette. */
export const TAG_MAX = 30

/** Nettoie une étiquette tapée : espaces en trop retirés, longueur limitée. Vide si rien d'utile. */
export function cleanTag(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, TAG_MAX).trim()
}

/** Clé de comparaison : sans majuscules ni accents. */
export const tagKey = (tag: string): string => normalizeText(tag)

/** Vrai si l'objet porte cette étiquette. */
export function hasTag(item: { tags?: string[] }, tag: string): boolean {
  const k = tagKey(tag)
  return !!item.tags?.some((x) => tagKey(x) === k)
}

/** Liste avec l'étiquette ajoutée (inchangée si elle y est déjà). */
export function withTag(tags: string[] | undefined, tag: string): string[] {
  const clean = cleanTag(tag)
  const list = tags ?? []
  if (!clean || list.some((x) => tagKey(x) === tagKey(clean))) return [...list]
  return [...list, clean]
}

/** Liste sans l'étiquette ; `undefined` s'il n'en reste aucune (le champ disparaît de la fiche). */
export function withoutTag(tags: string[] | undefined, tag: string): string[] | undefined {
  const k = tagKey(tag)
  const rest = (tags ?? []).filter((x) => tagKey(x) !== k)
  return rest.length ? rest : undefined
}

/** Étiquettes utilisées, avec le nombre d'objets de chacune, par ordre alphabétique. */
export function tagCounts(items: { tags?: string[] }[]): { name: string; n: number }[] {
  const found = new Map<string, { name: string; n: number }>()
  for (const it of items)
    for (const tag of new Set((it.tags ?? []).map(tagKey))) {
      const name = it.tags!.find((x) => tagKey(x) === tag)!
      const e = found.get(tag)
      if (e) e.n++
      else found.set(tag, { name, n: 1 })
    }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }))
}

/** Les étiquettes connues, puis les suggestions de départ qui n'y sont pas encore (sans doublon). */
export function tagChoices(known: string[], starters: string[]): string[] {
  const keys = new Set(known.map(tagKey))
  return [...known, ...starters.filter((s) => !keys.has(tagKey(s)))]
}
