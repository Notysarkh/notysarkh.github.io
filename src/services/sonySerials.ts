import type { Platform } from '../db/types'

// Base des codes produit Sony (public/data/sony-serials.json, ~1,5 Mo, chargée seulement si un code est lu).
// Source : libretro-database / Redump.org, licence CC BY-SA 4.0 (voir sony-serials.NOTICE.txt).

let base: Promise<Record<string, [string, Platform]>> | undefined

/** La base entière (pour essayer des codes à un chiffre près). */
export async function serialBase(): Promise<(code: string) => { title: string; platform: Platform } | undefined> {
  await lookupSerial('')
  const all = await base!
  return (code) => (all[code] ? { title: all[code][0], platform: all[code][1] } : undefined)
}

/** Titre et console d'un code produit (« SLES02688 » → Theme Park World, PS1), ou rien si inconnu / hors ligne. */
export async function lookupSerial(code: string): Promise<{ title: string; platform: Platform } | undefined> {
  base ??= fetch(`${import.meta.env.BASE_URL}data/sony-serials.json`)
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => {
      base = undefined
      return {}
    })
  const hit = (await base)[code]
  return hit ? { title: hit[0], platform: hit[1] } : undefined
}
