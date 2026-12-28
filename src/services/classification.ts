import { reactive } from 'vue'
import { artistKey, buildPlan, groupKeyOf, type Plan } from '../classification/engine'
import {
  defaultBookRules,
  defaultGameRules,
  defaultRules,
  defaultVideoRules,
  defaultBoardRules,
  withPlatforms,
  type ClassificationRules,
} from '../classification/themes'
import { db, itemsOf } from '../db/database'
import { mediaOf, type MediaKind } from '../lib/media'
import type { ArtistInfo, Cd, Platform } from '../db/types'
import { hasDiscogsToken } from './discogs'
import { completeWithDiscogs, topNames } from './identify'
import { lookupArtist, lookupRelease, searchArtists } from './musicbrainz'
import { appliedAtKey, myPlatforms, rulesFor, rulesKey, saveSetting, settings } from './settings'
import { isLatin, latinArtistName } from '../lib/cleanup'
import { guessSortName } from '../lib/sortName'

// Lien entre le moteur de classement et le reste de l'appli :
// lecture/écriture des règles, application du plan, recherche des genres d'artistes.

/** Calcule le plan à partir de la collection actuelle. */
export async function computePlan(media: MediaKind = 'cd', rules: ClassificationRules = rulesFor(media)): Promise<Plan> {
  const [cds, artists] = await Promise.all([itemsOf(media), media === 'cd' ? db.artists.toArray() : []])
  return buildPlan(cds, rules, new Map(artists.map((a) => [a.mbArtistId, a])))
}

/**
 * Thème et rang de rangement de chaque objet d'un univers, calculés à la lecture (28/12/2026) : le thème vient de la fiche,
 * il n'attend pas « Appliquer » dans Rangement, qui seul l'écrit avec les places. `items` : toute la collection.
 */
export function placementOf(items: Cd[], media: MediaKind, artists: ArtistInfo[] = []): Plan['placement'] {
  return buildPlan(
    items.filter((c) => mediaOf(c) === media),
    rulesFor(media),
    new Map(media === 'cd' ? artists.map((a) => [a.mbArtistId, a]) : []),
  ).placement
}

/** Enregistre les règles d'un univers (après une modification dans l'écran Thèmes ou un choix forcé). */
export function saveRules(rules: ClassificationRules, media: MediaKind = 'cd'): Promise<void> {
  return saveSetting(rulesKey(media), rules)
}

export function resetRules(media: MediaKind = 'cd'): Promise<void> {
  const rules =
    media === 'livre'
      ? defaultBookRules()
      : media === 'video'
        ? defaultVideoRules()
        : media === 'jeu'
          ? defaultGameRules(myPlatforms())
          : media === 'societe'
            ? defaultBoardRules()
            : defaultRules()
  return saveRules(rules, media)
}

/** « Mes consoles » : enregistre tes consoles et met les thèmes des jeux dans cet ordre. */
export async function setMyPlatforms(platforms: Platform[]): Promise<void> {
  await saveSetting('myPlatforms', platforms)
  await saveSetting('gameClassification', withPlatforms(settings.gameClassification, platforms))
  await saveSetting('platformsSetupDone', 1)
}

/** Après une fusion de thèmes : les CD dont la fiche choisissait l'ancien thème passent dans le nouveau. */
export async function moveCdThemeChoices(fromId: string, toId: string): Promise<void> {
  // updatedAt : le choix de thème de la fiche passe aussi à l'autre téléphone du foyer.
  const now = Date.now()
  await db.cds.filter((c) => c.themeOverride === fromId).modify({ themeOverride: toId, updatedAt: now })
}

/** Force un artiste (ou une compilation) dans un thème ; `null` annule le forçage. */
export async function setOverride(key: string, isCompilation: boolean, themeId: string | null, media: MediaKind = 'cd'): Promise<void> {
  const rules: ClassificationRules = JSON.parse(JSON.stringify(rulesFor(media)))
  const map = isCompilation ? rules.cdOverrides : rules.artistOverrides
  const id = isCompilation ? key.replace(/^cd:/, '') : key
  if (themeId) map[id] = themeId
  else delete map[id]
  await saveRules(rules, media)
  // Jeux vidéo : la fiche n'a plus de choix de thème ; « Auto » efface aussi celui qu'elle gardait.
  if (!themeId && media === 'jeu' && (await db.cds.get(id))?.themeOverride) {
    await db.cds.update(id, { themeOverride: undefined, updatedAt: Date.now() })
  }
}

/** Nombre de CD qui changeraient de thème ou de place si on appliquait ce plan. */
export function countChanges(plan: Plan, cds: Cd[]): { theme: number; order: number } {
  let theme = 0
  let order = 0
  for (const cd of cds) {
    const p = plan.placement.get(cd.id)
    if (!p) continue
    if (cd.themeId !== p.themeId) theme++
    else if (cd.shelfOrder !== p.shelfOrder) order++
  }
  return { theme, order }
}

/**
 * Applique le plan : chaque CD reçoit son thème et son rang dans l'ordre de rangement.
 * Seuls les CD qui changent sont modifiés, avec leur date de modification mise à jour :
 * c'est elle qui permet à l'import (téléphone ↔ PC) de garder la version la plus récente.
 */
export async function applyPlan(plan: Plan, media: MediaKind = 'cd'): Promise<void> {
  const now = Date.now()
  const updates = plan.themes
    .flatMap((t) => t.cds)
    .filter((cd) => {
      const p = plan.placement.get(cd.id)!
      return cd.themeId !== p.themeId || cd.shelfOrder !== p.shelfOrder
    })
    .map((cd) => {
      const p = plan.placement.get(cd.id)!
      return { key: cd.id, changes: { themeId: p.themeId, shelfOrder: p.shelfOrder, updatedAt: now } }
    })
  await db.cds.bulkUpdate(updates)
  await saveSetting(appliedAtKey(media), Date.now())
}

// ---------------------------------------------------------------------------
// Compléter la collection : fiches d'artistes (MusicBrainz) et styles Discogs
// ---------------------------------------------------------------------------

/** Avancement de la tâche de fond « Compléter », affiché dans « À remplir ». */
export const completion = reactive({
  running: false,
  done: 0,
  total: 0,
  errors: 0,
  /** Noms de tri corrigés lors du dernier passage (pour que tu les voies). */
  sortChanges: [] as string[],
})

interface SortCheck {
  /** Nom tel qu'affiché (ex. « Joan Baez »). */
  name: string
  sort: string
  cds: Cd[]
}

/**
 * Artistes dont le nom de tri est peut-être faux : écrit « Prénom Nom » (« Joan Baez ») au lieu de
 * « Nom, Prénom », ou sans rapport avec le nom affiché (« Three Peters Sisters, The » pour « Peters Sisters »).
 * Cas typique : CD reconnu seulement par Discogs, qui ne donne pas le nom de tri.
 */
export async function artistsToCheckSortName(): Promise<SortCheck[]> {
  const groups = new Map<string, Cd[]>()
  for (const cd of await itemsOf('cd')) {
    if (cd.isCompilation || cd.personalCompilation || cd.sortCheckedAt || cd.artist === 'Inconnu') continue
    const key = groupKeyOf(cd)
    groups.set(key, [...(groups.get(key) ?? []), cd])
  }
  const result: SortCheck[] = []
  for (const cds of groups.values()) {
    const sorts = cds.map((c) => c.artistSort?.trim() || c.artist)
    // Nom de tri de référence : de préférence une forme « Nom, Prénom » déjà présente.
    const sort = sorts.find((x) => x.includes(',')) ?? sorts[0]
    // Nom à chercher : celui d'un CD dont le nom affiché correspond au nom de tri, sinon le premier en lettres latines.
    const name =
      cds.find((c) => artistKey(c.artist) === artistKey(sort))?.artist ?? cds.find((c) => isLatin(c.artist))?.artist ?? cds[0].artist
    const notInverted = sorts.some((x) => !x.includes(',') && x.split(/\s+/).length >= 2)
    const unrelated = !cds.some((c) => artistKey(c.artist) === artistKey(sort))
    // Nom de tri dans un autre alphabet (ex. « 倉木麻衣 ») : MusicBrainz connaît souvent sa forme latine.
    if (!isLatin(sort) || notInverted || unrelated) result.push({ name, sort, cds })
  }
  return result
}

/** Nouveau nom de tri d'après la réponse de MusicBrainz (ou null si rien de sûr). */
export function decideSortName(
  check: Pick<SortCheck, 'name' | 'sort'>,
  found: { name?: string; 'sort-name'?: string } | undefined,
): string | null {
  if (found?.['sort-name']) {
    const mb = found['sort-name'].trim()
    if (!isLatin(mb)) return null
    // MusicBrainz trie par le nom complet (nom de scène : « Fatboy Slim », « Cœur de pirate ») :
    // il n'apprend rien, on garde le nom de tri actuel — sauf s'il est dans un autre alphabet.
    const same = artistKey(mb) === artistKey(found.name ?? check.name)
    if (same && !mb.includes(',') && isLatin(check.sort)) return null
    return mb
  }
  // Inconnu de MusicBrainz, mais nom de tri sans rapport avec le nom affiché, qui en est un morceau
  // (« Three Peters Sisters, The » pour « Peters Sisters ») : on trie d'après le nom affiché.
  const nameWords = new Set(artistKey(check.name).split(' '))
  const sortWords = artistKey(check.sort).split(' ')
  const nameInsideSort = [...nameWords].every((w) => sortWords.includes(w))
  if (nameInsideSort && sortWords.length > nameWords.size) return guessSortName(check.name)
  return null
}

/** Artistes MusicBrainz de la collection dont on n'a pas encore la fiche. */
export async function missingArtistIds(): Promise<string[]> {
  const [cds, known] = await Promise.all([itemsOf('cd'), db.artists.toCollection().primaryKeys()])
  const knownSet = new Set(known)
  const ids = new Set<string>()
  for (const cd of cds) if (cd.mbArtistId && !cd.isCompilation && !knownSet.has(cd.mbArtistId)) ids.add(cd.mbArtistId)
  return [...ids]
}

/** CD MusicBrainz scannés avant l'étape 2 : il leur manque la langue des textes et le type d'album. */
export function cdsWithoutReleaseDetails(): Promise<Cd[]> {
  return db.cds.filter((cd) => mediaOf(cd) === 'cd' && !!cd.mbReleaseId && cd.language === undefined && !cd.mbDetailsCheckedAt).toArray()
}

/** CD sans données Discogs, jamais cherchés par artiste + titre (seulement si un jeton Discogs est configuré). */
export async function cdsWithoutDiscogs(): Promise<Cd[]> {
  if (!hasDiscogsToken()) return []
  return db.cds
    .filter(
      (cd) =>
        mediaOf(cd) === 'cd' &&
        !cd.discogsReleaseId &&
        !cd.discogsMasterId &&
        !cd.discogsCheckedAt &&
        !cd.isCompilation &&
        !!cd.artist &&
        cd.artist !== 'Inconnu',
    )
    .toArray()
}

/**
 * Tâche de fond, au rythme imposé par les services (1 requête par seconde) :
 * 1. détails des éditions MusicBrainz scannées avant l'étape 2 (langue des textes, type d'album) ;
 * 2. fiches des artistes sur MusicBrainz (genres de l'artiste, pays) ;
 * 3. styles Discogs des CD qui n'en ont pas (recherche par artiste + titre).
 * Elle peut durer plus d'une heure : chaque fiche est relue juste avant d'être complétée, pour ne pas écraser ce que tu
 * y as changé depuis le début.
 */
export async function completeCollection(shouldStop: () => boolean = () => false): Promise<void> {
  if (completion.running) return
  Object.assign(completion, { running: true, errors: 0, sortChanges: [] })
  try {
    // 0. Noms de tri (« Baez, Joan ») d'après MusicBrainz, pour les artistes mal triés.
    const checks = await artistsToCheckSortName()
    Object.assign(completion, { done: 0, total: checks.length })
    for (const check of checks) {
      if (shouldStop() || !navigator.onLine) return
      try {
        const found = (await searchArtists(check.name)).find((a) => (a.score ?? 0) >= 90 && artistKey(a.name) === artistKey(check.name))
        const newSort = decideSortName(check, found)
        const now = Date.now()
        const listed = new Map(check.cds.map((c) => [c.id, c]))
        const cds = (await db.cds.bulkGet([...listed.keys()])).filter(
          (c): c is Cd => !!c && c.artist === listed.get(c.id)!.artist && c.artistSort === listed.get(c.id)!.artistSort,
        )
        const toFix = newSort ? cds.filter((c) => c.artistSort !== newSort) : []
        await db.cds.bulkUpdate(
          cds.map((c) => {
            if (!toFix.includes(c)) return { key: c.id, changes: { sortCheckedAt: now } }
            // Artiste écrit dans un autre alphabet : affiché désormais en lettres latines.
            const latin = latinArtistName(c.artist, newSort!)
            return {
              key: c.id,
              changes: {
                artistSort: newSort!,
                sortCheckedAt: now,
                updatedAt: now,
                ...(latin ? { artist: latin, artistOriginal: c.artistOriginal ?? c.artist } : {}),
              },
            }
          }),
        )
        if (toFix.length) {
          const before = toFix[0].artistSort?.trim() || toFix[0].artist
          completion.sortChanges.push(`${check.name} : « ${before} » → « ${newSort} »`)
        }
      } catch {
        completion.errors++
      }
      completion.done++
    }

    const releases = await cdsWithoutReleaseDetails()
    Object.assign(completion, { done: 0, total: releases.length })
    for (const cd of releases) {
      if (shouldStop() || !navigator.onLine) return
      try {
        const r = await lookupRelease(cd.mbReleaseId!)
        const language = r['text-representation']?.language ?? undefined
        const types = r['release-group']?.['secondary-types'] ?? []
        await db.cds.update(cd.id, {
          mbDetailsCheckedAt: Date.now(),
          ...(language || types.length ? { language, releaseTypes: types, updatedAt: Date.now() } : {}),
        })
      } catch {
        completion.errors++
      }
      completion.done++
    }

    const ids = await missingArtistIds()
    Object.assign(completion, { done: 0, total: ids.length })
    for (const id of ids) {
      if (shouldStop() || !navigator.onLine) return
      try {
        const a = await lookupArtist(id)
        const info: ArtistInfo = {
          mbArtistId: id,
          name: a.name,
          country: a.country ?? a.area?.['iso-3166-1-codes']?.[0] ?? undefined,
          genres: topNames(a.genres, 5),
          tags: topNames(a.tags, 5),
          fetchedAt: Date.now(),
        }
        await db.artists.put(info)
      } catch {
        completion.errors++
      }
      completion.done++
    }

    const missing = (await cdsWithoutDiscogs()).map((c) => c.id)
    Object.assign(completion, { done: 0, total: missing.length })
    for (const id of missing) {
      if (shouldStop() || !navigator.onLine) return
      const cd = await db.cds.get(id)
      if (cd && !cd.discogsReleaseId && !cd.discogsMasterId) {
        const draft: Cd = JSON.parse(JSON.stringify(cd))
        const found = await completeWithDiscogs(draft)
        // Discogs n'a pas répondu : la fiche n'est pas notée comme cherchée, elle sera refaite la prochaine fois.
        if (!draft.discogsCheckedAt) completion.errors++
        await db.cds.update(id, {
          discogsCheckedAt: draft.discogsCheckedAt,
          ...(found
            ? {
                updatedAt: Date.now(),
                genres: draft.genres,
                styles: draft.styles,
                discogsReleaseId: draft.discogsReleaseId,
                discogsMasterId: draft.discogsMasterId,
                coverUrls: draft.coverUrls,
                label: draft.label,
              }
            : {}),
        })
      }
      completion.done++
    }
  } finally {
    completion.running = false
  }
}
