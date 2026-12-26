import type { Candidate, Cd } from '../db/types'
import { db } from '../db/database'
import { mediaOf } from '../lib/media'
import { normalizeText } from '../lib/text'
import { searchBoardsByCode } from './boardSearch'
import { findByBarcode } from './collection'
import { searchByCode } from './completeItem'
import type { Loader } from './covers'
import { fillInfo, sameCodeMatches } from './missingSearch'

// Ajouter le code-barres d'une fiche qui n'en a pas (26/12/2026) : depuis la fiche, « Compléter en ligne », ou les fiches
// l'une après l'autre depuis « À remplir ». Le code est vérifié avant d'être écrit : celui d'un autre livre, ou d'un
// objet déjà là, demande un accord.

export interface CodeCheck {
  /** Autres fiches qui portent déjà ce code. */
  owned: Cd[]
  /**
   * `same` : les bases donnent bien cet objet ; `other` : elles donnent autre chose ;
   * `unknown` : elles ne connaissent pas ce code ; `failed` : elles n'ont pas répondu (hors connexion…).
   */
  verdict: 'same' | 'other' | 'unknown' | 'failed'
  /** Ce que les bases donnent pour ce code (les plus ressemblants d'abord). */
  candidates: Candidate[]
}

/** Numéro de tome d'une fiche, ou écrit dans son titre (« One Piece T03 », liste importée). */
function volumeOf(c: { title: string; volume?: number }): number | undefined {
  const written = normalizeText(c.title).match(/\b(?:t|tome|vol|volume|n)\s?0*(\d{1,3})\b/)?.[1]
  return c.volume ?? (written ? Number(written) : undefined)
}

/** Les résultats qui sont bien cette fiche : titre ressemblant, et pas un autre tome. */
function matching(cands: Candidate[], cd: Cd): Candidate[] {
  // Fiche sans vrai titre (« Code 978… ») : rien à comparer.
  if (/^(Code|ISBN) /.test(cd.title)) return cands
  const mine = volumeOf(cd)
  return sameCodeMatches(cands, cd).filter((c) => {
    const theirs = volumeOf(c.draft)
    return mine === undefined || theirs === undefined || mine === theirs
  })
}

/** Cherche à quoi correspond ce code, sans rien écrire. */
export async function checkCode(cd: Cd, code: string): Promise<CodeCheck> {
  const owned = (await findByBarcode(code)).filter((c) => c.id !== cd.id)
  try {
    // Jeux de société : plusieurs jeux possibles pour un code, ce n'est pas la preuve d'une erreur.
    const { sure, candidates } =
      mediaOf(cd) === 'societe'
        ? await searchBoardsByCode(code, 'high')
        : { sure: true, candidates: await searchByCode({ ...cd, barcode: code }, 'high') }
    const same = matching(candidates, cd)
    if (same.length) return { owned, verdict: 'same', candidates: same }
    return { owned, verdict: candidates.length && sure ? 'other' : 'unknown', candidates }
  } catch {
    return { owned, verdict: 'failed', candidates: [] }
  }
}

const isEqual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Remet les champs écrits ici comme ils étaient ; un champ modifié entre-temps est gardé.
 */
async function putBack(id: string, before: Cd, written: Partial<Cd>): Promise<void> {
  const now = await db.cds.get(id)
  if (!now) return
  const keys = (Object.keys(written) as (keyof Cd)[]).filter((k) => isEqual(now[k], written[k]))
  await db.cds.update(id, { ...Object.fromEntries(keys.map((k) => [k, before[k]])), updatedAt: Date.now() })
}

export interface CodeSaved {
  code: string
  /** Ce que ce code désigne, d'après les bases. */
  found?: Candidate
  undo: () => Promise<void>
  /** Finit quand les cases vides ont été remplies (`fill`). */
  done: Promise<void>
}

/**
 * Écrit le code (rien si la fiche en a reçu un entre-temps). `fill` : remplit aussi les cases vides, en arrière-plan,
 * avec ces résultats du code ; jamais une info déjà écrite.
 */
export async function saveCode(
  id: string,
  code: string,
  fill?: { byCode?: Candidate[]; loads?: Loader },
): Promise<Omit<CodeSaved, 'found'> | undefined> {
  const before = await db.cds.get(id)
  if (!before || before.barcode) return undefined
  // `infoSearched` effacé : avec un code, la recherche automatique mérite un nouvel essai.
  const written: Partial<Cd> = { barcode: code, noBarcode: undefined, infoSearched: undefined }
  await db.cds.update(id, { ...written, updatedAt: Date.now() })
  const done = fill
    ? fillInfo(id, fill.byCode, fill.loads).then(
        (more) => void Object.assign(written, more),
        () => undefined,
      )
    : Promise.resolve()
  return {
    code,
    done,
    undo: async () => {
      await done
      // (la date de recherche écrite par le remplissage est effacée aussi)
      await putBack(id, before, { ...written, infoSearched: (await db.cds.get(id))?.infoSearched })
    },
  }
}

/** Cet objet n'a vraiment pas de code-barres (vieux livre, promo…) : il ne ressort plus dans « À remplir ». */
export async function markNoCode(id: string): Promise<() => Promise<void>> {
  const before = await db.cds.get(id)
  if (!before) return async () => {}
  await db.cds.update(id, { noBarcode: true, updatedAt: Date.now() })
  return () => putBack(id, before, { noBarcode: true })
}

/** Ordre de passage : ce qui est rangé, étagère par étagère ; puis le reste par auteur, série, tome et titre. */
export function walkOrder(items: Cd[]): Cd[] {
  const place = (c: Cd) => (c.location ? `${c.location.furnitureId}|${c.location.slotId}` : '')
  const text = (a: string | undefined, b: string | undefined) => (a ?? '').localeCompare(b ?? '', 'fr', { numeric: true })
  return [...items].sort(
    (a, b) =>
      Number(!a.location) - Number(!b.location) ||
      text(place(a), place(b)) ||
      (a.location && b.location ? a.location.position - b.location.position : 0) ||
      text(a.artistSort, b.artistSort) ||
      text(a.series, b.series) ||
      (a.volume ?? 0) - (b.volume ?? 0) ||
      text(a.title, b.title),
  )
}
