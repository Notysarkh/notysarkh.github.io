import type { Candidate, Sure } from '../db/types'
import { boardCandidate, type BoardInfo } from '../lib/boardGames'
import { normalizeText } from '../lib/text'
import type { Priority } from '../lib/throttle'
import { gameUpcByCode, isOpenCode, type UpcGame } from './gameUpc'
import { searchWikidataBoardGames, searchWikidataBoardsByCode, wikidataBoardsByBgg } from './wikidata'

// Recherche d'un jeu de société (13/12/2026) : Wikidata (gratuit, sans clé, titres en français et en anglais), puis,
// toujours en dernier, le jeu tel que tapé ou lu sur la boîte (au cas où Wikidata ne le connaît pas).
// Ce qui est lu sur la boîte (joueurs, durée, âge, extension) l'emporte : c'est l'édition que tu as en main.

export async function searchBoardGames(
  title: string,
  publisher = '',
  info: BoardInfo = {},
  priority: Priority = 'high',
  code?: string,
  sure?: Sure,
): Promise<Candidate[]> {
  if (!title.trim()) return []
  // Wikidata injoignable (hors connexion, saturé) : il reste la saisie.
  const found = await searchBoardsByTitle(title, code, priority, sure).catch(() => [] as Candidate[])
  const fromBox = Object.fromEntries(
    Object.entries({
      playersMin: info.playersMin,
      playersMax: info.playersMax,
      durationMin: info.durationMin,
      minAge: info.minAge,
      ...(info.expansionOf ? { isExpansion: true, series: info.expansionOf } : {}),
    }).filter(([, v]) => v !== undefined),
  )
  const withBox = found.map((c) => ({
    ...c,
    draft: {
      ...c.draft,
      ...fromBox,
      // L'éditeur lu sur la boîte est celui de ton édition ; Wikidata donne souvent celui d'un autre pays.
      ...(publisher.trim() ? { artist: publisher.trim(), artistSort: publisher.trim() } : {}),
    },
  }))
  return [...withBox, boardCandidate(title, publisher, info)]
}

/**
 * Jeux de société par leur titre : Wikidata, et GameUPC quand le code-barres de la boîte est connu (GameUPC ne cherche
 * un titre que pour un code). Chaque jeu n'apparaît qu'une fois, le titre identique d'abord.
 */
export async function searchBoardsByTitle(title: string, code?: string, priority: Priority = 'high', sure?: Sure): Promise<Candidate[]> {
  if (!title.trim()) return []
  const [wikidata, upc] = await Promise.allSettled([
    searchWikidataBoardGames(title, priority, sure),
    code ? gameUpcByCode(code, priority, title) : Promise.resolve(undefined),
  ])
  const found = wikidata.status === 'fulfilled' ? wikidata.value : []
  const games = (upc.status === 'fulfilled' && upc.value?.games) || []
  // Wikidata en panne et rien d'autre : c'est une panne, pas « aucun résultat ».
  if (wikidata.status === 'rejected' && !games.length) throw wikidata.reason
  const details = await detailsOf(games, priority)
  // (un jeu réédité a plusieurs numéros BoardGameGeek pour un seul objet Wikidata)
  const isGame = (c: Candidate, g: UpcGame) => c.draft.bggId === g.id || details.get(g.id)?.key === c.key
  const more = games.filter((g) => !found.some((c) => isGame(c, g)))
  const all = [
    ...found.map((c) => ({
      ...c,
      draft: { ...c.draft, coverUrls: withBoxImage(c.draft.coverUrls, games.find((g) => isGame(c, g))?.image) },
    })),
    ...more.map((g) => upcCandidate(g, details.get(g.id), code!, false)),
  ]
  const typed = normalizeText(title)
  const same = (c: Candidate) => normalizeText(c.draft.title) === typed
  return [...all.filter(same), ...all.filter((c) => !same(c))]
}

/** GameUPC donne le jeu, Wikidata son nom français, les joueurs, la durée et l'âge. */
async function detailsOf(games: UpcGame[], priority: Priority): Promise<Map<string, Candidate>> {
  return wikidataBoardsByBgg(
    games.map((g) => g.id),
    priority,
  ).catch(() => new Map<string, Candidate>())
}

export interface BoardCodeResult {
  /** Une seule réponse, sûre : code connu de Wikidata, ou validé par la communauté de GameUPC. */
  sure: boolean
  candidates: Candidate[]
  /** Nom du produit donné par GameUPC, pour chercher par le titre s'il ne propose aucun jeu. */
  name?: string
  /** GameUPC n'est pas sûr de ce code : le jeu que tu choisis lui sera renvoyé (gameUpc.ts). */
  open?: boolean
}

/**
 * Jeu de société par son code-barres (23/12/2026) : GameUPC et Wikidata en même temps. Chaque base est facultative :
 * GameUPC coupé ou en panne, il reste Wikidata ; Wikidata en panne, il reste le nom et l'image de GameUPC.
 * Si les deux ne savent rien, la file de scan continue avec Open Products Facts, puis le titre ou la photo.
 */
export async function searchBoardsByCode(code: string, priority: Priority = 'normal'): Promise<BoardCodeResult> {
  const [upc, exact] = await Promise.all([
    gameUpcByCode(code, priority),
    searchWikidataBoardsByCode(code, priority).catch(() => [] as Candidate[]),
  ])
  const games = upc?.games ?? []
  const details = await detailsOf(games, priority)
  const known = new Set(exact.map((c) => c.draft.bggId))
  const guesses = games.filter((g) => !known.has(g.id)).map((g) => upcCandidate(g, details.get(g.id), code, !!upc?.verified))
  // Le jeu connu de Wikidata profite aussi de l'image de GameUPC.
  const first = exact.map((c) => {
    const g = games.find((x) => x.id === c.draft.bggId)
    return g ? { ...c, draft: { ...c.draft, coverUrls: withBoxImage(c.draft.coverUrls, g.image) } } : c
  })
  const candidates = [...first, ...guesses]
  const top = upc?.verified ? games[0].id : undefined
  // Les deux bases se contredisent : c'est à toi de choisir.
  const sure = exact.length
    ? exact.length === 1 && (!top || top === exact[0].draft.bggId || details.get(top)?.key === exact[0].key)
    : !!top && games.length === 1
  return {
    sure,
    candidates: sure ? candidates.slice(0, 1) : candidates,
    ...(upc?.name ? { name: upc.name } : {}),
    ...(isOpenCode(code) ? { open: true } : {}),
  }
}

/** L'image de la boîte avant une photo libre de Commons (souvent le jeu en pleine partie). */
function withBoxImage(urls: string[], image?: string): string[] {
  if (!image || urls.includes(image)) return urls
  const commons = (u: string) => u.includes('commons.wikimedia.org')
  return [...urls.filter((u) => !commons(u)), image, ...urls.filter(commons)]
}

function upcCandidate(g: UpcGame, wd: Candidate | undefined, code: string, verified: boolean): Candidate {
  const base = wd ?? boardCandidate(g.name)
  return {
    // (« GameUPC » à l'écran, même si Wikidata a complété la fiche : c'est lui qui a trouvé le jeu)
    key: `gupc:${g.id}`,
    enriched: true,
    draft: {
      ...base.draft,
      ...(base.draft.year ? {} : { year: g.year }),
      barcode: code,
      bggId: g.id,
      coverUrls: withBoxImage(base.draft.coverUrls, g.image),
      status: 'identifie',
      confidence: 85,
      confidenceReasons: [verified ? 'Trouvé par le code-barres (GameUPC)' : 'Choisi par toi (GameUPC)'],
    },
  }
}
