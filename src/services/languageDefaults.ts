import { defaultBoardRules, defaultBookRules, defaultGameRules, defaultRules, defaultVideoRules } from '../classification/themes'
import { tEn } from '../i18n'
import type { Lang } from '../i18n/lang'
import { addV2Furniture, defaultFurniture } from '../layout/furniture'
import { saveSetting, settings } from './settings'

// Changer de langue : les thèmes et les meubles qui portent encore leur nom par défaut (« Musique française »,
// « Meuble CD »…) prennent le nom de la nouvelle langue. Un nom choisi par toi n'est jamais touché.

/** Les noms par défaut, en français (thèmes des 5 univers et meubles). */
export function defaultNames(): string[] {
  const rules = [defaultRules(), defaultBookRules(), defaultVideoRules(), defaultGameRules(), defaultBoardRules()]
  return [
    ...new Set([
      ...rules.flatMap((r) => r.themes.map((t) => t.name)),
      'Autres consoles',
      ...addV2Furniture(defaultFurniture()).map((f) => f.name),
    ]),
  ]
}

/** Le nom dans la langue voulue, s'il s'agit d'un nom par défaut (sinon inchangé). */
export function defaultNameIn(name: string, to: Lang, names = defaultNames()): string {
  if (to === 'en') return names.includes(name) ? tEn(name) : name
  return names.find((fr) => fr !== name && tEn(fr) === name) ?? name
}

/** Choisit la langue de l'appli et renomme les thèmes et meubles restés à leur nom par défaut. */
export async function setLanguage(to: Lang): Promise<void> {
  await saveSetting('language', to)
  const names = defaultNames()
  for (const key of ['classification', 'bookClassification', 'videoClassification', 'gameClassification', 'boardClassification'] as const) {
    const rules = settings[key]
    const themes = rules.themes.map((th) => ({ ...th, name: defaultNameIn(th.name, to, names) }))
    if (themes.some((th, i) => th.name !== rules.themes[i].name)) await saveSetting(key, { ...rules, themes })
  }
  const furniture = settings.furniture.map((f) => ({ ...f, name: defaultNameIn(f.name, to, names) }))
  if (furniture.some((f, i) => f.name !== settings.furniture[i].name)) await saveSetting('furniture', furniture)
}
