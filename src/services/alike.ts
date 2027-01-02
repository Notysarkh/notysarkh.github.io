import type { Cd } from '../db/types'
import { t } from '../i18n'
import { mediaOf } from '../lib/media'
import { sagaFromBoxTitle } from '../lib/saga'
import { normalizeText } from '../lib/text'
import { affinities, affinityWord, knownRating } from './tonight'

// « Dans la même veine », en bas d'une fiche (02/01/2027) : ce que j'ai qui lui ressemble.
// - même univers : même créateur, ou genres en commun (le calcul de « Ce que j'aime », dans Ce soir) ;
// - un autre univers : seulement la même série ou saga (le roman d'un film, le jeu d'une BD) ;
// - les autres tomes ou films de sa série ont déjà leur page : ils n'y sont pas.

export interface Alike {
  cd: Cd
  why: string
}

const sagaOf = (cd: Cd) => normalizeText(sagaFromBoxTitle(cd.series ?? '') || (cd.series ?? ''))
/** Un nom trop court (« It », « Elle ») se retrouve dans trop de titres. */
const MIN_NAME = 4
/** Ce titre commence par le nom de la saga : « Harry Potter à l'école des sorciers ». */
const startsWith = (title: string, saga: string) =>
  saga.length >= MIN_NAME && (normalizeText(title) === saga || normalizeText(title).startsWith(`${saga} `))

/** La même saga, d'un univers à l'autre. Un disque ou un jeu n'a pas de série : son titre la dit. */
function sameSaga(a: Cd, b: Cd): boolean {
  const [x, y] = [sagaOf(a), sagaOf(b)]
  if (x && y) return x === y
  return x ? startsWith(b.title, x) : y ? startsWith(a.title, y) : false
}

export function alike(all: readonly Cd[], seed: Cd, max = 8): Alike[] {
  const media = mediaOf(seed)
  const saga = sagaOf(seed)
  const elsewhere = all.filter((c) => mediaOf(c) !== media && sameSaga(seed, c))
  const pool = all.filter((c) => mediaOf(c) === media && (c.id === seed.id || !saga || sagaOf(c) !== saga))
  const close = affinities(pool, [seed])
  const ranked = pool
    .filter((c) => close.has(c.id))
    .sort((a, b) => close.get(b.id)!.score - close.get(a.id)!.score || (knownRating(b) ?? 0) - (knownRating(a) ?? 0))

  const out: Alike[] = []
  /** Une seule fois chaque série (sans quoi vingt tomes du même auteur prendraient toute la place), et chaque titre. */
  const taken = new Set<string>([`${media} ${normalizeText(seed.title)}`])
  const add = (cd: Cd, why: string) => {
    const keys = [`${mediaOf(cd)} ${normalizeText(cd.title)}`, ...(sagaOf(cd) ? [`${mediaOf(cd)} s ${sagaOf(cd)}`] : [])]
    if (keys.some((k) => taken.has(k))) return
    keys.forEach((k) => taken.add(k))
    out.push({ cd, why })
  }
  for (const cd of elsewhere) if (out.length < Math.ceil(max / 2)) add(cd, t('même série'))
  for (const cd of ranked) if (out.length < max) add(cd, affinityWord(cd, close.get(cd.id)!))
  return out
}
