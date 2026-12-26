import type { Candidate, Cd } from '../db/types'
import { isValidGtin } from '../lib/barcode'
import { mediaOf, type MediaKind } from '../lib/media'
import { normalizeText, similarity } from '../lib/text'
import { identifyBook, isIsbn } from './books'
import { getRelease, hasDiscogsToken, usableCover } from './discogs'
import { identifyFilm } from './films'
import { identifyGame } from './games'
import { identifyBarcode } from './identify'
import { bareKey, key, searchItems } from './photoItems'

// Compléter les pochettes manquantes, dans les 4 univers.
// Une mauvaise pochette est pire que pas de pochette (on peut toujours prendre une photo) : on ne retient une image
// que si on est sûr que c'est le même objet — même code-barres, même édition Discogs, ou même titre ET même
// artiste / auteur. Seule la liste des adresses de pochette change sur la fiche, rien d'autre.

/** Une fiche à qui il faut une pochette : pas de photo, et ce n'est pas une compilation perso (sans pochette). */
export function wantsCover(cd: Pick<Cd, 'coverPhoto' | 'personalCompilation'>): boolean {
  return !cd.coverPhoto && !cd.personalCompilation
}

/** L'image se charge-t-elle vraiment ? (une image de 1 × 1 pixel, comme le « spacer.gif » de Discogs, ne compte pas) */
export function imageLoads(url: string, timeoutMs = 10000): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image()
    const timer = setTimeout(() => {
      img.onload = img.onerror = null
      img.src = ''
      resolve(false)
    }, timeoutMs)
    img.onload = () => {
      clearTimeout(timer)
      resolve(img.naturalWidth > 50 && img.naturalHeight > 50)
    }
    img.onerror = () => {
      clearTimeout(timer)
      resolve(false)
    }
    img.src = url
  })
}

export type Loader = (url: string) => Promise<boolean>

/** La première adresse qui donne une vraie image. */
export async function firstLoading(urls: string[], loads: Loader = imageLoads): Promise<string | undefined> {
  for (const u of urls) if (await loads(u)) return u
  return undefined
}

/** Valeurs qui ne désignent personne (on ne peut pas s'en servir pour vérifier l'artiste ou l'auteur). */
const NOBODY =
  /^(inconnu|artiste inconnu|auteur inconnu|realisateur inconnu|editeur inconnu|various( artists)?|divers|createurs divers|realisateurs divers|compilation|unknown( artist)?)$/

export function knownCreator(name: string | undefined): string | undefined {
  const n = normalizeText(name ?? '')
  return n && !NOBODY.test(n) ? n : undefined
}

/**
 * Le résultat d'une recherche par titre qui est sûrement le même objet que la fiche, avec une pochette.
 * - Titre vide une fois les mentions d'édition retirées (« Best of », « Greatest Hits »…) : titre et artiste identiques.
 * - Musique et livres : l'artiste / l'auteur doit ressembler (sinon le « Greatest Hits » d'un autre).
 *   Sans artiste connu (compilation…) : titre identique exigé.
 * - Films et jeux : titre identique (le réalisateur ou l'éditeur varient trop d'une base à l'autre).
 */
export function coverMatch(cands: Candidate[], cd: Pick<Cd, 'title' | 'artist' | 'media'>): Candidate | undefined {
  return coverMatches(cands, cd)[0]
}

/** Tous les résultats sûrs, du plus ressemblant au moins ressemblant (si la pochette du premier ne se charge pas). */
export function coverMatches(cands: Candidate[], cd: Pick<Cd, 'title' | 'artist' | 'media'>): Candidate[] {
  return sureMatches(
    cands.filter((c) => c.draft.coverUrls.length),
    cd,
  )
}

/** Les résultats qui sont sûrement le même objet, avec ou sans pochette. */
export function sureMatches(cands: Candidate[], cd: Pick<Cd, 'title' | 'artist' | 'media'>): Candidate[] {
  const k = bareKey(cd.title)
  const media = mediaOf(cd)
  const creator = media === 'cd' || media === 'livre' ? knownCreator(cd.artist) : undefined
  // Titre fait seulement de mentions d'édition (« Greatest Hits », « Best Of ») : titre complet identique ET même
  // artiste exigés ; sans artiste connu, rien.
  if (k.replace(/ /g, '').length < 3) {
    const full = normalizeText(cd.title)
    if (!creator || !full) return []
    return cands.filter((c) => normalizeText(c.draft.title) === full && similarity(normalizeText(c.draft.artist), creator) >= 0.8)
  }
  const scored = cands
    .map((c) => {
      const ck = key(c.draft.title)
      const title = ck === k ? 1 : similarity(ck, k)
      const who = creator ? similarity(normalizeText(c.draft.artist), creator) : 0
      return { c, title, who }
    })
    .filter((s) => (creator ? s.who >= 0.6 && s.title >= 0.85 : s.title === 1))
    .sort((a, b) => b.title + b.who - (a.title + a.who))
  return scored.map((s) => s.c)
}

/** Adresses de pochette trouvées par le code-barres (même édition : sûr). */
async function byBarcode(cd: Cd, media: MediaKind): Promise<string[]> {
  const code = cd.barcode
  if (!code) return []
  let cands: Candidate[] = []
  if (media === 'livre') {
    if (!isIsbn(code)) return []
    cands = (await identifyBook(code)).candidates
  } else {
    if (!isValidGtin(code)) return []
    if (media === 'cd') cands = (await identifyBarcode(code)).candidates
    if (media === 'video') cands = (await identifyFilm(code)).candidates
    if (media === 'jeu') cands = (await identifyGame(code, cd.platform)).candidates
  }
  return cands.flatMap((c) => c.draft.coverUrls)
}

/** Adresses trouvées par le titre (et l'artiste / auteur), avec les garde-fous de coverMatch. */
async function byTitle(cd: Cd, media: MediaKind): Promise<string[]> {
  // Jeux de société (14/12/2026) : l'image de l'article Wikipedia anglais (la boîte) ou de Wikidata, titre identique exigé.
  const creator = knownCreator(cd.artist) ? cd.artist : undefined
  const cands = await searchItems({ title: cd.title, creator, platform: cd.platform, confidence: 'haute' }, media)
  return coverMatches(cands, cd).flatMap((c) => c.draft.coverUrls)
}

/** Musique : l'image de l'édition Discogs de la fiche (avec le jeton). */
async function byDiscogsRelease(cd: Cd): Promise<string[]> {
  if (!cd.discogsReleaseId || !hasDiscogsToken()) return []
  const r = await getRelease(cd.discogsReleaseId)
  const images = [...(r.images ?? [])].sort((a, b) => Number(b.type === 'primary') - Number(a.type === 'primary'))
  return images.map((i) => usableCover(i.uri)).filter((u): u is string => !!u)
}

export interface CoverSearch {
  /** Nouvelle liste d'adresses : la pochette trouvée en premier, puis les anciennes. */
  urls?: string[]
  /** Une base n'a pas répondu (réseau, limite atteinte) : rien de sûr, il faudra réessayer. */
  failed: boolean
}

/** Cherche une pochette pour la fiche : édition Discogs, puis code-barres, puis titre. */
export async function findCover(cd: Cd, loads: Loader = imageLoads): Promise<CoverSearch> {
  const media = mediaOf(cd)
  const tried = new Set(cd.coverUrls)
  let failed = false
  const steps = [() => (media === 'cd' ? byDiscogsRelease(cd) : Promise.resolve([])), () => byBarcode(cd, media), () => byTitle(cd, media)]
  for (const step of steps) {
    const found = await step().catch(() => {
      failed = true
      return [] as string[]
    })
    const urls = found.filter((u) => !tried.has(u))
    urls.forEach((u) => tried.add(u))
    const good = await firstLoading(urls, loads)
    if (good) return { urls: [good, ...cd.coverUrls.filter((u) => u !== good)], failed }
  }
  return { failed }
}
