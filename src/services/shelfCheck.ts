import { reactive, watch } from 'vue'
import { db, newId } from '../db/database'
import type { Cd, ScanItem } from '../db/types'
import type { Furniture, Slot } from '../layout/furniture'
import { canonicalBarcode, isValidGtin } from '../lib/barcode'
import { isDigitalOnly } from '../lib/digital'
import { mediaOf, type MediaKind } from '../lib/media'
import { similarity } from '../lib/text'
import { addCd, findByBarcode } from './collection'
import { keepSnapshot, leave, takeSnapshot } from './freeShelving'
import { draftForPhotoItem, key, resolveSeenItem, sameItem, type PhotoItem } from './photoItems'
import { addScan, isReady, removeScan, validateReady } from './scanQueue'
import type { SeenItem } from './vision'

// « Scanner une étagère » : on scanne (codes-barres ou photo des tranches), puis un bilan dit ce qui va changer.
// RIEN n'est écrit dans la collection avant « Valider ce niveau » : jusque-là, tout tient dans un brouillon.
// - Un objet noté ici mais pas vu GARDE sa place (tranche illisible, scan incomplet) ; on le retire si on veut.
// - Un objet venu d'ailleurs, ou absent de la collection, est montré avant d'être déplacé ou ajouté.
// - Un code inconnu est identifié par la file du Scanner ; une tranche inconnue, par la recherche de « Par photo ».

interface Base {
  id: string
  slotId: string
}
/** Un objet de la collection, vu sur l'étagère. */
export interface OwnedEntry extends Base {
  kind: 'cd'
  cdId: string
  /** Lu sur une photo, sans certitude : ce qui a été lu. Il ne compte pas tant qu'on n'a pas dit « C'est lui ». */
  doubt?: { seen: SeenItem; media: MediaKind }
  /** Noté ailleurs, et on préfère l'y laisser. */
  stay?: boolean
}
/** Un code-barres absent de la collection, en cours d'identification dans la file du Scanner. */
export interface CodeEntry extends Base {
  kind: 'code'
  code: string
  /** Mis dans la file par ce scan (il en repart si on abandonne). */
  mine: boolean
  skip?: boolean
}
/** Une tranche lue, absente de la collection. */
export interface SpineEntry extends Base {
  kind: 'photo'
  media: MediaKind
  item: PhotoItem
  searching: boolean
  skip?: boolean
}
export type Entry = OwnedEntry | CodeEntry | SpineEntry

export interface ShelfDraft {
  furnitureId: string
  level: number
  entries: Entry[]
  /** Notés ici, pas vus, et qu'on veut retirer (ils passent « sans place »). */
  gone: string[]
}

// --- Les brouillons, gardés si l'appli est fermée au milieu d'une étagère ---

const DRAFTS_KEY = 'mediamwa-etageres-en-cours'
function stored(): Record<string, ShelfDraft> {
  try {
    return JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? '{}') as Record<string, ShelfDraft>
  } catch {
    return {}
  }
}
/** Un brouillon par niveau (« meuble:niveau »). */
export const shelfDrafts = reactive<Record<string, ShelfDraft>>(stored())
watch(
  shelfDrafts,
  (d) => {
    try {
      localStorage.setItem(DRAFTS_KEY, JSON.stringify(d))
    } catch {
      // Stockage plein ou indisponible : le brouillon reste en mémoire tant que l'appli est ouverte.
    }
  },
  { deep: true },
)
export const draftKey = (furnitureId: string, level: number) => `${furnitureId}:${level}`

export function openDraft(furnitureId: string, level: number): ShelfDraft {
  return (shelfDrafts[draftKey(furnitureId, level)] ??= { furnitureId, level, entries: [], gone: [] })
}

/** « Ne rien changer » : le brouillon s'en va, avec les codes qu'il avait mis dans la file. Renvoie de quoi le remettre. */
export async function dropDraft(d: ShelfDraft): Promise<() => Promise<void>> {
  const k = draftKey(d.furnitureId, d.level)
  const copy = JSON.parse(JSON.stringify(d)) as ShelfDraft
  const scans: ScanItem[] = []
  for (const e of copy.entries) {
    const s = e.kind === 'code' && e.mine ? await scanOf(e.code) : undefined
    if (s) scans.push(s)
  }
  delete shelfDrafts[k]
  for (const s of scans) await removeScan(s.id)
  return async () => {
    await db.scans.bulkPut(scans)
    shelfDrafts[k] = copy
  }
}

const scanOf = (code: string) => db.scans.where('barcode').equals(code).first()

// --- Codes-barres ---

export type CodeResult = { kind: 'vu'; cd: Cd } | { kind: 'deja'; title: string } | { kind: 'nouveau' } | { kind: 'invalide' }

/** Un code scanné ou tapé. Plusieurs exemplaires : celui de ce niveau d'abord, puis un sans place. */
export async function readCode(d: ShelfDraft, slotId: string, slots: Slot[], raw: string, media: MediaKind): Promise<CodeResult> {
  const code = canonicalBarcode(raw)
  const copies = (await findByBarcode(code)).filter((c) => !isDigitalOnly(c))
  if (copies.length) {
    const seen = seenIds(d)
    const here = new Set(slots.map((s) => s.id))
    const free = copies.filter((c) => !seen.has(c.id))
    const pick = free.find((c) => c.location && here.has(c.location.slotId)) ?? free.find((c) => !c.location) ?? free[0]
    if (!pick) return { kind: 'deja', title: copies[0].title }
    addOwned(d, slotId, pick.id)
    return { kind: 'vu', cd: pick }
  }
  if (!isValidGtin(code)) return { kind: 'invalide' }
  if (d.entries.some((e) => e.kind === 'code' && e.code === code)) return { kind: 'deja', title: code }
  const added = await addScan(code, media)
  if (added === 'invalide') return { kind: 'invalide' }
  d.entries.push({ kind: 'code', id: newId(), slotId, code, mine: added === 'ajoute' })
  return { kind: 'nouveau' }
}

/** Objets de la collection déjà vus sur ce niveau. */
export const seenIds = (d: ShelfDraft) => new Set(d.entries.flatMap((e) => (e.kind === 'cd' ? [e.cdId] : [])))

/** Ajoute un objet de la collection au brouillon (rien s'il y est déjà, sauf un doute, qui est levé). */
export function addOwned(d: ShelfDraft, slotId: string, cdId: string): void {
  d.gone = d.gone.filter((id) => id !== cdId)
  const same = d.entries.find((e): e is OwnedEntry => e.kind === 'cd' && e.cdId === cdId)
  if (same) delete same.doubt
  else d.entries.push({ kind: 'cd', id: newId(), slotId, cdId })
}

/** Retire une ligne du brouillon (et son code de la file, s'il y a été mis par ce scan). */
export async function removeEntry(d: ShelfDraft, e: Entry): Promise<void> {
  d.entries = d.entries.filter((x) => x.id !== e.id)
  if (e.kind !== 'code' || !e.mine) return
  const s = await scanOf(e.code)
  if (s) await removeScan(s.id)
}

// --- Photo des tranches ---

type Read = Pick<SeenItem, 'title' | 'creator' | 'platform' | 'volume'>

const otherVolume = (read: Read, c: Cd) => !!read.volume && !!c.volume && read.volume !== c.volume

/** Ce qui a été lu est-il cet objet ? Un tome se compare aussi à sa série, mais jamais à un autre numéro. */
function isSame(read: Read, c: Cd): boolean {
  if (otherVolume(read, c)) return false
  // « compilation » lu par Claude : la fiche dit « Various Artists ».
  if (/^compilation$/i.test(read.creator ?? '')) read = { ...read, creator: undefined }
  const who = { platform: c.platform, creator: c.artist }
  if (sameItem(read, { title: c.title, ...who })) return true
  if (!c.series || !c.volume || c.volume !== read.volume) return false
  return (
    sameItem(read, { title: c.series, ...who }) || sameItem({ ...read, title: `${read.title} T${read.volume}` }, { title: c.title, ...who })
  )
}

/** Assez ressemblant pour demander « C'est lui ? » (lettre mal lue, titre coupé). */
function looksLike(read: Read, c: Cd, atLeast: number): boolean {
  if (otherVolume(read, c)) return false
  const [a, b] = [key(read.title), key(c.title)]
  return similarity(a, b) >= atLeast || (a.length >= 5 && (b.startsWith(a) || a.startsWith(b)) && b.length >= 5)
}

/**
 * L'objet de la collection qui correspond à une tranche lue. Ceux déjà notés sur ce niveau passent d'abord : c'est
 * là qu'on s'attend à les voir. `sure: false` : à confirmer.
 */
export function matchRead(
  read: SeenItem,
  media: MediaKind,
  all: readonly Cd[],
  slots: Slot[],
  seen: ReadonlySet<string>,
): { cd: Cd; sure: boolean } | undefined {
  const here = new Set(slots.map((s) => s.id))
  const pool = all.filter((c) => mediaOf(c) === media && !isDigitalOnly(c) && !seen.has(c.id))
  const onLevel = pool.filter((c) => c.location && here.has(c.location.slotId))
  const clear = read.confidence !== 'basse'
  const known = onLevel.find((c) => isSame(read, c))
  if (known) return { cd: known, sure: clear }
  const others = pool.filter((c) => isSame(read, c))
  // Ailleurs : plusieurs fiches du même titre (éditions, exemplaires), à toi de dire si c'est la bonne.
  if (others.length) return { cd: others.find((c) => !c.location) ?? others[0], sure: clear && others.length === 1 }
  const near =
    onLevel.find((c) => looksLike(read, c, 0.7)) ??
    pool.find((c) => !otherVolume(read, c) && similarity(key(read.title), key(c.title)) >= 0.85)
  return near && { cd: near, sure: false }
}

/**
 * Les tranches lues sur une photo, dans l'ordre, entrent dans le brouillon. Celles qui sont déjà là (deux photos qui
 * se recouvrent) sont ignorées. Les inconnues sont cherchées en ligne ensuite (searchSpines).
 */
export function addReads(d: ShelfDraft, slotId: string, slots: Slot[], reads: SeenItem[], media: MediaKind, all: readonly Cd[]): number {
  let added = 0
  const byId = new Map(all.map((c) => [c.id, c]))
  for (const seen of reads) {
    const twin = d.entries.some((e) => {
      if (e.kind === 'photo') return e.media === media && sameItem(e.item.seen, seen)
      const cd = e.kind === 'cd' ? byId.get(e.cdId) : undefined
      return !!cd && mediaOf(cd) === media && (isSame(seen, cd) || (e.kind === 'cd' && !!e.doubt && sameItem(e.doubt.seen, seen)))
    })
    if (twin) continue
    const found = matchRead(seen, media, all, slots, seenIds(d))
    if (found) {
      addOwned(d, slotId, found.cd.id)
      if (!found.sure) (d.entries[d.entries.length - 1] as OwnedEntry).doubt = { seen, media }
    } else d.entries.push({ kind: 'photo', id: newId(), slotId, media, item: { seen, candidates: [] }, searching: true })
    added++
  }
  return added
}

/** « Autre » : ce n'est pas l'objet proposé, la tranche lue est cherchée en ligne à la même place. */
export function rejectDoubt(d: ShelfDraft, e: OwnedEntry): void {
  if (!e.doubt) return
  const { seen, media } = e.doubt
  d.entries = d.entries.map((x) =>
    x.id === e.id ? { kind: 'photo', id: newId(), slotId: e.slotId, media, item: { seen, candidates: [] }, searching: true } : x,
  )
}

const running = new Set<string>()
/** Cherche en ligne les tranches inconnues, trois à la fois. À rappeler sans risque (réouverture de l'écran). */
export async function searchSpines(d: ShelfDraft, slots: Slot[], all: () => readonly Cd[]): Promise<void> {
  const next = async (): Promise<void> => {
    const todo = d.entries.find((e): e is SpineEntry => e.kind === 'photo' && e.searching && !running.has(e.id))
    if (!todo) return
    running.add(todo.id)
    try {
      const item = await resolveSeenItem(todo.item.seen, todo.media)
      const e = d.entries.find((x): x is SpineEntry => x.id === todo.id && x.kind === 'photo')
      if (e) {
        // Le vrai titre est connu : l'objet est peut-être dans la collection, sous ce titre.
        const draft = item.chosen?.draft
        const owned = draft && matchRead({ ...item.seen, title: draft.title, creator: draft.artist }, e.media, all(), slots, seenIds(d))
        if (owned) {
          const { seen } = item
          d.entries = d.entries.map((x) =>
            x.id === e.id
              ? { kind: 'cd', id: e.id, slotId: e.slotId, cdId: owned.cd.id, ...(owned.sure ? {} : { doubt: { seen, media: e.media } }) }
              : x,
          )
        } else Object.assign(e, { item, searching: false, skip: !item.chosen })
      }
    } catch {
      // Jamais bloqué sur « Recherche… » : la tranche reste, décochée, avec le titre lu.
      const e = d.entries.find((x): x is SpineEntry => x.id === todo.id && x.kind === 'photo')
      if (e) Object.assign(e, { searching: false, skip: true })
    } finally {
      running.delete(todo.id)
    }
    return next()
  }
  await Promise.all([next(), next(), next()])
}

// --- Bilan ---

/** Une ligne du brouillon, avec l'objet ou le scan qu'elle désigne aujourd'hui. */
export type Line = { entry: Entry; cd?: Cd; scan?: ScanItem }

/** Relit le brouillon : un code validé entre-temps dans le Scanner est devenu un objet de la collection. */
export function linesOf(d: ShelfDraft, all: readonly Cd[], scans: readonly ScanItem[]): Line[] {
  const byId = new Map(all.map((c) => [c.id, c]))
  const taken = seenIds(d)
  return d.entries.flatMap((entry): Line[] => {
    if (entry.kind === 'photo') return [{ entry }]
    if (entry.kind === 'cd') {
      const cd = byId.get(entry.cdId)
      return cd ? [{ entry, cd }] : []
    }
    const scan = scans.find((s) => s.barcode === entry.code)
    if (scan) return [{ entry, scan }]
    const cd = all.find((c) => c.barcode === entry.code && !taken.has(c.id) && !isDigitalOnly(c))
    if (!cd) return []
    taken.add(cd.id)
    return [{ entry, cd }]
  })
}

/** Cette ligne prend-elle une place sur le niveau ? */
export const counts = (l: Line) => (l.entry.kind === 'cd' ? !l.entry.doubt && !l.entry.stay : !l.entry.skip)

/**
 * L'ordre final d'une rangée : ce qui a été vu, dans l'ordre vu, et ce qui n'a pas été vu juste à droite de son
 * ancien voisin de gauche. Scanner seulement deux nouveautés les pose donc à la suite, sans rien déplacer.
 */
export function mergeRow(before: string[], seen: string[]): string[] {
  const row = [...seen]
  const has = new Set(seen)
  let left: string | undefined
  for (const id of before) {
    if (!has.has(id)) row.splice(left === undefined ? 0 : row.indexOf(left) + 1, 0, id)
    left = id
  }
  return row
}

/**
 * « Valider ce niveau » : écrit tout d'un coup. Une photo des places est gardée avant (bouton « Annuler »).
 * Renvoie les objets ajoutés à la collection.
 */
export async function applyDraft(d: ShelfDraft, slots: Slot[], furniture: Furniture[]): Promise<string[]> {
  const draft = JSON.parse(JSON.stringify(d)) as ShelfDraft
  const levelIds = new Set(slots.map((s) => s.id))
  const read = async () => linesOf(draft, await db.cds.toArray(), await db.scans.toArray())
  const lines = await read()
  keepSnapshot(await takeSnapshot(slots, d.level))

  // 1. Les codes identifiés entrent dans la collection (rien d'autre ne sort de la file du Scanner).
  const ready = new Map<string, CodeEntry>()
  for (const l of lines) {
    if (l.entry.kind !== 'code' || !l.scan) continue
    if (l.entry.skip) {
      if (l.entry.mine) await removeScan(l.scan.id)
    } else if (isReady(l.scan)) {
      await db.scans.update(l.scan.id, { include: true })
      ready.set(l.scan.id, l.entry)
    }
  }
  const added = await validateReady(new Set(ready.keys()))
  const addedByCode = new Map((await db.cds.bulkGet(added)).flatMap((c) => (c?.barcode ? [[c.barcode, c.id] as const] : [])))

  // 2. Les places, en une fois.
  await db.transaction('rw', db.cds, db.scans, async () => {
    const now = Date.now()
    const seen = new Map<string, string[]>(slots.map((s) => [s.id, []]))
    const place = (slotId: string, id: string) => (seen.get(slotId) ?? seen.get(slots[0].id)!).push(id)
    for (const l of lines) {
      if (!counts(l)) continue
      const e = l.entry
      if (l.cd) place(e.slotId, `cd:${l.cd.id}`)
      else if (e.kind === 'code') {
        const id = addedByCode.get(e.code)
        if (id) place(e.slotId, `cd:${id}`)
        // Pas encore identifié : sa place l'attend dans la file du Scanner.
        else if (l.scan) place(e.slotId, `scan:${l.scan.id}`)
      } else if (e.kind === 'photo') {
        const id = await addCd(draftForPhotoItem(e.item, e.media))
        added.push(id)
        place(e.slotId, `cd:${id}`)
      }
    }
    const allSeen = new Set([...seen.values()].flat())
    const gone = new Set(draft.gone.map((id) => `cd:${id}`).filter((k) => !allSeen.has(k)))
    // Ceux qui viennent d'ailleurs quittent leur rangée : leurs anciens voisins se resserrent.
    for (const k of allSeen) {
      const cd = k.startsWith('cd:') ? await db.cds.get(k.slice(3)) : undefined
      if (cd?.location && !levelIds.has(cd.location.slotId)) await leave(cd, furniture, now)
    }
    for (const k of gone) await db.cds.update(k.slice(3), { location: undefined, shelvedAt: undefined, updatedAt: now })
    for (const slot of slots) {
      const before = [
        ...(await db.cds.filter((c) => c.location?.slotId === slot.id).toArray()).map((c) => ({
          k: `cd:${c.id}`,
          p: c.location!.position,
        })),
        ...(await db.scans.filter((s) => s.placeAt?.slotId === slot.id).toArray()).map((s) => ({
          k: `scan:${s.id}`,
          p: s.placeAt!.position,
        })),
      ]
        .sort((a, b) => a.p - b.p)
        .map((x) => x.k)
      const mine = new Set(seen.get(slot.id))
      const row = mergeRow(
        before.filter((k) => mine.has(k) || !allSeen.has(k)),
        seen.get(slot.id)!,
      )
      for (const [i, k] of row.entries()) {
        const at = { furnitureId: slot.furnitureId, slotId: slot.id, position: i + 1 }
        const id = k.slice(k.indexOf(':') + 1)
        if (k.startsWith('scan:')) await db.scans.update(id, { placeAt: at })
        else if (mine.has(k)) await db.cds.update(id, { location: at, shelvedAt: now, updatedAt: now })
        else {
          const cd = await db.cds.get(id)
          if (cd?.location?.position !== at.position) await db.cds.update(id, { location: at, updatedAt: now })
        }
      }
    }
  })
  delete shelfDrafts[draftKey(d.furnitureId, d.level)]
  return added
}
