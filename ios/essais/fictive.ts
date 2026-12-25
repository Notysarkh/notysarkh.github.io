import { computeLayout, applyLayout } from '../../src/services/layout'
import { computePlan } from '../../src/services/classification'
import { defaultFurniture } from '../../src/layout/furniture'
import { loadSettings, saveSetting } from '../../src/services/settings'
import { db } from '../../src/db/database'

// Commun aux essais : la collection FICTIVE, et de quoi attendre un élément à l'écran.

declare global {
  interface Window {
    __fictive: string
  }
}

export const en = navigator.language.startsWith('en')
export const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
export async function until<T>(find: () => T | null | undefined | false, ms = 25_000): Promise<T> {
  for (let t = 0; t < ms; t += 200) {
    const v = find()
    if (v) return v
    await wait(200)
  }
  throw new Error('attente trop longue')
}

export async function fill() {
  window.__fictive = `?lang=${en ? 'en' : 'fr'}&media=cd&view=liste&app=clair`
  // @ts-expect-error fichier fabriqué par construire.mjs
  await import('./sortie/collection-fictive')
  await loadSettings()
  // Un nouveau téléphone n'a pas de meuble : on en décrit un, et tout y est déjà rangé sauf le disque du 4e écran.
  await saveSetting('furniture', defaultFurniture())
  const plan = await computePlan('cd')
  await applyLayout(plan, computeLayout(plan, 'cd'), 'cd')
  await db.cds.filter((c) => c.media === 'cd' && c.title !== 'Blue Corners').modify({ shelvedAt: Date.now() })
}
