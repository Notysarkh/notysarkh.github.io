import { db } from '../db/database'
import type { Candidate, Cd, CdDraft, GameCondition } from '../db/types'
import { canonicalBarcode, isValidGtin } from '../lib/barcode'
import { digitalBadge, isDigitalOnly, storesText } from '../lib/digital'
import { mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import { MUSIC_FORMAT_LABELS } from '../lib/musicFormats'
import { platformLabel } from '../lib/platforms'
import { VIDEO_FORMAT_LABELS } from '../lib/videoFormats'
import { identifyBook, isIsbn } from './books'
import { findByBarcode } from './collection'
import * as discogs from './discogs'
import { searchBoardsByCode } from './boardSearch'
import { identifyFilm } from './films'
import { identifyGame } from './games'
import { enrichCandidate, identifyBarcode } from './identify'
import { addCd } from './collection'
import { draftForPhotoItem, otherVolume } from './photoItems'
import { pickSuggestion, SUGGESTED_RULE } from './prices'
import { matchWish, removeWish, sameCreator, workKey, type Wish } from './wishlist'
import { gapForItem, type ItemGap } from './gaps'
import { onlineGapForItem, onlineGaps } from '../lib/gapsOnline'
import { followedOnly } from '../lib/releases'
import { missingInSaga, sagaGaps } from './sagas'
import { myPlatforms, settings } from './settings'
import { t } from '../i18n'
import type { Country } from '../lib/region'
import { CONDITION_RANK, conditionOf, gameCopyText, homeRegion } from '../lib/gameInfo'

// Mode Brocante (étape 1, décidée le 05/12/2026) : depuis l'accueil, on scanne (ou photographie, ou cherche par titre)
// des objets des 4 univers, pour savoir tout de suite :
// - si on a déjà EXACTEMENT cet objet (même code-barres), ou déjà cette ŒUVRE (même album, film, livre ou jeu,
//   dans une autre édition ou un autre support) ;
// - à combien il se vend : prix Discogs pour la musique (automatique), et liens vers les ventes réelles
//   (eBay « objets vendus » du pays de la collection, puis Leboncoin et Vinted en France, CeX et Vinted au
//   Royaume-Uni, Mercari aux États-Unis) pour tout.
// La vérification « déjà possédé » marche sans réseau (la collection est sur le téléphone) ;
// l'identification d'un objet inconnu et les prix demandent le réseau.

export type Verdict = 'exact' | 'numerique' | 'oeuvre' | 'nouveau' | 'inconnu'

export interface BrocanteItem {
  id: number
  at: number
  /** Code-barres scanné (absent pour une recherche par titre ou une photo). */
  code?: string
  media?: MediaKind
  /** Ce que l'appli a trouvé (titre, artiste, console…). */
  draft?: CdDraft
  /** Plusieurs éditions possibles pour ce code. */
  ambiguous?: boolean
  /** Objets de la collection avec ce code-barres. */
  exact: Cd[]
  /** Objets de la collection de la même œuvre (autre édition, autre support). */
  sameWork: Cd[]
  price?: {
    lowest?: number
    lowestCurrency?: string
    forSale?: number
    suggested?: number
    currency?: string
    /** État Discogs du prix conseillé (« Very Good (VG) »…). */
    condition?: string
    releaseId?: number
  }
  state: 'recherche' | 'pret' | 'hors-ligne' | 'erreur'
  error?: string
  /** Dans ma liste d'envies. */
  wish?: Wish
  /** Appartient à une de mes séries numérotées (et la complète, ou pas). */
  gap?: ItemGap
  /** Jeu d'une de tes séries ou album d'un de tes artistes qui te manque (trouvés par « Chercher en ligne »). */
  onlineGap?: { name: string; media: 'jeu' | 'cd' }
  /** Jeu : l'état de l'exemplaire que tu as en main (complet, en vrac…), choisi sur place. */
  condition?: GameCondition
  /** Acheté : la fiche ajoutée à la collection et le prix payé. */
  bought?: { id: string; price?: number }
}

/** Ce jeu ou cet album te manque-t-il dans une série ou une discographie trouvée en ligne ? */
function onlineGapOf(all: Cd[], draft: Pick<CdDraft, 'title' | 'artist'>, media: MediaKind | undefined): BrocanteItem['onlineGap'] {
  if ((media !== 'jeu' && media !== 'cd') || !settings.gapsOnline.lists.length) return undefined
  const gaps = onlineGaps(all, settings.gapsOnline, settings.gapsIgnored, myPlatforms())
  return onlineGapForItem(followedOnly(gaps, settings.releasesIgnored), draft, media)
}

/** Cet objet appartient-il à une de tes séries numérotées ? (rien pour une série que tu ne suis plus) */
function seriesGapOf(all: Cd[], draft: CdDraft, media: MediaKind | undefined): ItemGap | undefined {
  const gap = gapForItem(all, draft, media)
  if (!gap || !followedOnly([gap.series], settings.releasesIgnored).length) return undefined
  // Saga dont les films sont connus : le film lui-même compte, pas son numéro (« Star Wars 4 » est sorti en premier).
  const completes = media === 'video' ? missingInSaga(gap.series.key, draft, sagaGaps(all, settings.gapsOnline.lists, [])) : undefined
  return completes === undefined ? gap : { ...gap, completes }
}

/** J'ai déjà cet objet précis (un exemplaire numérique n'en est pas un double). */
export const ownsObject = (item: Pick<BrocanteItem, 'exact'>): boolean => item.exact.some((c) => !isDigitalOnly(c))

/** Le verdict à afficher en grand. */
export function verdictOf(item: Pick<BrocanteItem, 'exact' | 'sameWork' | 'draft'>): Verdict {
  const owned = [...item.exact, ...item.sameWork]
  if (owned.length && owned.every(isDigitalOnly)) return 'numerique'
  if (ownsObject(item)) return 'exact'
  if (owned.length) return 'oeuvre'
  return item.draft ? 'nouveau' : 'inconnu'
}

/** « en CD », « en Blu-ray », « sur PS2 », « (livre) » : sous quelle forme tu l'as déjà. */
export function ownedAs(cd: Cd): string {
  if (isDigitalOnly(cd)) return t('en numérique ({stores})', { stores: storesText(cd.digital) })
  const text = ownedObject(cd)
  return cd.digital ? `${text} ${digitalBadge(cd)}` : text
}

function ownedObject(cd: Cd): string {
  const m = mediaOf(cd)
  if (m === 'jeu') {
    // « sur PS2 (en vrac · PAL) » : pour voir tout de suite si l'exemplaire trouvé est mieux que le tien.
    const copy = gameCopyText(cd)
    const base = cd.platform ? t('sur {platform}', { platform: platformLabel(cd.platform) }) : t('en jeu')
    return copy ? `${base} (${copy})` : base
  }
  if (m === 'video') return t('en {format}', { format: VIDEO_FORMAT_LABELS[cd.videoFormat ?? 'dvd'] })
  if (m === 'cd') return t('en {format}', { format: MUSIC_FORMAT_LABELS[cd.musicFormat ?? 'cd'] })
  return cd.year ? t('(édition {year})', { year: cd.year }) : t('(autre édition)')
}

/**
 * Les objets de la collection qui sont la même œuvre : même album MusicBrainz, sinon même titre (sans les mentions
 * d'édition) et même artiste / auteur / réalisateur ; pour un jeu, même titre sur n'importe quelle console.
 * L'objet exact (même code-barres) n'en fait pas partie, ni un autre tome de la même série.
 */
export function findSameWork(all: Cd[], draft: CdDraft, exclude: Cd[] = []): Cd[] {
  const media = mediaOf(draft)
  const t = workKey(draft.title)
  if (!t) return []
  const skip = new Set(exclude.map((c) => c.id))
  return all.filter((c) => {
    if (skip.has(c.id) || mediaOf(c) !== media || otherVolume(c, draft)) return false
    if (draft.mbReleaseGroupId && c.mbReleaseGroupId) return draft.mbReleaseGroupId === c.mbReleaseGroupId
    if (workKey(c.title) !== t) return false
    return media === 'jeu' || sameCreator(draft.artist, c.artist)
  })
}

/** L'univers d'un code-barres : un ISBN est un livre ; sinon on cherche en même temps musique, films et jeux. */
export async function identifyAnyUniverse(code: string): Promise<{ media?: MediaKind; candidates: Candidate[] }> {
  if (isIsbn(code)) return { media: 'livre', candidates: (await identifyBook(code, 'high')).candidates }
  // Les trois partent ensemble.
  const musicSearch = Promise.allSettled([identifyBarcode(code, 'high')])
  const [film, game] = await Promise.allSettled([identifyFilm(code, 'high'), identifyGame(code, undefined, 'high')])
  const ok = <T extends { candidates: Candidate[] }>(r: PromiseSettledResult<T>) => (r.status === 'fulfilled' ? r.value.candidates : [])
  // Ordre : jeux et films (la BnF ne les confond pas), sans attendre la musique ; sinon musique.
  if (ok(game).length) return { media: 'jeu', candidates: ok(game) }
  if (ok(film).length) return { media: 'video', candidates: ok(film) }
  const [music] = await musicSearch
  if (ok(music).length) return { media: 'cd', candidates: ok(music) }
  if ([music, film, game].every((r) => r.status === 'rejected')) throw new Error('Aucune base ne répond pour le moment.')
  // Jeu de société, en dernier et seulement si c'est sûr : pour un code inconnu, GameUPC propose toujours quelque chose.
  const board = await searchBoardsByCode(code, 'high')
  if (board.sure) return { media: 'societe', candidates: board.candidates }
  // Une base muette et rien ailleurs : on ne sait pas, ce n'est pas « inconnu ».
  if ([music, film, game].some((r) => r.status === 'rejected')) throw new Error('Une base n’a pas répondu : scanne-le de nouveau.')
  return { candidates: [] }
}

/** Prix Discogs d'un disque (jeton requis) : son édition (fiche trouvée, objet possédé, ou recherche par code). */
async function musicPrice(code: string | undefined, releaseId: number | undefined): Promise<BrocanteItem['price']> {
  if (!discogs.hasDiscogsToken()) return undefined
  let id = releaseId
  if (!id && code) id = (await discogs.searchByBarcode(code)).find((r) => r.type === 'release')?.id
  if (!id) return undefined
  const stats = await discogs.marketStats(id, 'high')
  const price: NonNullable<BrocanteItem['price']> = {
    lowest: stats.lowest_price?.value,
    lowestCurrency: stats.lowest_price?.currency,
    forSale: stats.num_for_sale,
    releaseId: id,
  }
  if (discogs.hasDiscogsToken()) {
    try {
      const s = pickSuggestion(await discogs.priceSuggestions(id, 'high'))
      if (s) Object.assign(price, { suggested: s.value, currency: s.currency, condition: s.condition })
    } catch {
      // Paramètres de vendeur pas remplis : seulement le prix le plus bas.
    }
  }
  return price
}

/**
 * Un code-barres scanné : d'abord ta collection (instantané, sans réseau), puis l'identification dans les bases
 * et le prix (avec réseau). `update` reçoit chaque étape (l'écran se met à jour au fur et à mesure).
 */
export async function checkBarcode(raw: string, id: number, update: (item: BrocanteItem) => void): Promise<BrocanteItem> {
  const code = canonicalBarcode(raw)
  const all = await db.cds.toArray()
  const exact = await findByBarcode(code)
  let item: BrocanteItem = {
    id,
    at: Date.now(),
    code,
    media: exact[0] ? mediaOf(exact[0]) : isIsbn(code) ? 'livre' : undefined,
    draft: exact[0] ? (JSON.parse(JSON.stringify(exact[0])) as CdDraft) : undefined,
    exact,
    sameWork: exact[0] ? findSameWork(all, exact[0], exact) : [],
    wish: exact[0]
      ? matchWish({ ...exact[0], media: mediaOf(exact[0]) })
      : matchWish({ title: '', artist: '', barcode: code, media: isIsbn(code) ? 'livre' : undefined }),
    state: 'recherche',
  }
  update(item)
  if (!navigator.onLine) {
    item = { ...item, state: 'hors-ligne' }
    update(item)
    return item
  }
  try {
    if (!exact.length) {
      const found = await identifyAnyUniverse(code)
      const draft = found.candidates[0]?.draft
      item = {
        ...item,
        media: found.media ?? item.media,
        draft,
        ambiguous: found.candidates.length > 1,
        sameWork: draft ? findSameWork(all, draft) : [],
        wish: draft ? matchWish({ ...draft, barcode: code, media: found.media }) : item.wish,
        gap: draft ? seriesGapOf(all, draft, found.media) : undefined,
        onlineGap: draft ? onlineGapOf(all, draft, found.media) : undefined,
      }
      update(item)
    }
    if (item.media === 'cd') {
      const price = await musicPrice(code, item.draft?.discogsReleaseId ?? exact.find((c) => c.discogsReleaseId)?.discogsReleaseId).catch(
        () => undefined,
      )
      item = { ...item, price }
    }
    item = { ...item, state: 'pret' }
  } catch (e) {
    item = { ...item, state: 'erreur', error: e instanceof Error ? e.message : 'Recherche impossible.' }
  }
  update(item)
  return item
}

/** Un objet trouvé par titre ou par photo (sans code-barres) : même œuvre dans ta collection, et prix pour la musique. */
export async function checkFound(draft: CdDraft, media: MediaKind, id: number): Promise<BrocanteItem> {
  const all = await db.cds.toArray()
  const exact = draft.barcode ? await findByBarcode(draft.barcode) : []
  let item: BrocanteItem = {
    id,
    at: Date.now(),
    code: draft.barcode,
    media,
    draft: { ...draft, media: media === 'cd' ? undefined : media },
    exact,
    sameWork: findSameWork(all, { ...draft, media: media === 'cd' ? undefined : media }, exact),
    wish: matchWish({ ...draft, media }),
    gap: seriesGapOf(all, draft, media),
    onlineGap: onlineGapOf(all, draft, media),
    state: 'pret',
  }
  if (media === 'cd' && navigator.onLine)
    item = { ...item, price: await musicPrice(draft.barcode, draft.discogsReleaseId).catch(() => undefined) }
  return item
}

/** Ce qu'on tape dans les sites de vente : « Artiste Titre », « Titre console », « Titre Blu-ray »… */
export function searchText(item: Pick<BrocanteItem, 'draft' | 'media'>): string {
  const d = item.draft
  if (!d) return ''
  const unknown = /inconnu|divers|various/i
  if (item.media === 'jeu') return [d.title, d.platform && platformLabel(d.platform)].filter(Boolean).join(' ')
  if (item.media === 'societe') return d.title
  if (item.media === 'video')
    return [d.title, d.videoFormat && d.videoFormat !== 'dvd' ? VIDEO_FORMAT_LABELS[d.videoFormat] : 'dvd'].join(' ')
  if (item.media === 'livre') return [d.title, !unknown.test(d.artist) && d.artist.split(/[;,]/)[0]].filter(Boolean).join(' ')
  return [
    !unknown.test(d.artist) && !d.isCompilation && d.artist,
    d.title,
    d.musicFormat === 'vinyle' || d.musicFormat === 'vinyle45' ? 'vinyle' : '',
  ]
    .filter(Boolean)
    .join(' ')
}

export interface SaleLink {
  label: string
  url: string
}

/** Liens vers les ventes réelles, à ouvrir soi-même (aucune donnée n'est envoyée sans ton clic). */
export function saleLinks(item: Pick<BrocanteItem, 'draft' | 'media' | 'code' | 'price'>, country: Country = settings.country): SaleLink[] {
  const q = searchText(item) || item.code || ''
  if (!q) return []
  const e = encodeURIComponent
  const ebay = country === 'US' ? 'www.ebay.com' : country === 'GB' ? 'www.ebay.co.uk' : 'www.ebay.fr'
  const local: SaleLink[] =
    country === 'US'
      ? [{ label: 'Mercari', url: `https://www.mercari.com/search/?keyword=${e(q)}` }]
      : country === 'GB'
        ? [
            { label: 'CeX', url: `https://uk.webuy.com/search?stext=${e(q)}` },
            { label: 'Vinted', url: `https://www.vinted.co.uk/catalog?search_text=${e(q)}` },
          ]
        : [
            { label: 'Leboncoin', url: `https://www.leboncoin.fr/recherche?text=${e(q)}` },
            { label: 'Vinted', url: `https://www.vinted.fr/catalog?search_text=${e(q)}` },
          ]
  const links: SaleLink[] = [
    { label: 'eBay : objets vendus', url: `https://${ebay}/sch/i.html?_nkw=${e(q)}&LH_Sold=1&LH_Complete=1` },
    ...local,
  ]
  // Recherche par code-barres en plus (si la recherche principale se fait déjà par le titre).
  if (item.code && isValidGtin(item.code) && q !== item.code) {
    links.splice(1, 0, {
      label: 'eBay : vendus (par code-barres)',
      url: `https://${ebay}/sch/i.html?_nkw=${e(item.code)}&LH_Sold=1&LH_Complete=1`,
    })
  }
  // Jeux : la cote PriceCharting (prix moyens constatés, consoles du monde entier). Ses consoles européennes et
  // japonaises s'appellent « PAL … » et « JP … » : on ajoute la région (celle de la fiche, sinon celle du pays).
  if (item.media === 'jeu') {
    const region = item.draft?.region ?? homeRegion(country)
    const pc = region === 'pal' ? `${q} PAL` : region === 'ntscj' ? `${q} JP` : q
    links.push({ label: 'PriceCharting (cote)', url: `https://www.pricecharting.com/search-products?q=${e(pc)}&type=prices` })
  }
  if (item.media === 'cd') {
    links.unshift(
      item.price?.releaseId
        ? { label: 'Discogs : en vente', url: `https://www.discogs.com/sell/release/${item.price.releaseId}` }
        : { label: 'Discogs', url: `https://www.discogs.com/search/?q=${e(item.code ?? q)}&type=all` },
    )
  }
  return links
}

/** Libellé court de l'univers (« Musique »). */
export function universeLabel(media: MediaKind | undefined): string {
  if (!media) return t('Univers inconnu')
  return mediaInfo(media).label
}

// ---------------------------------------------------------------------------
// Étape 2 : « Je l'achète » (ajout direct à la collection, avec le prix payé)
// ---------------------------------------------------------------------------

export interface BuyChoice {
  /** Prix payé, en euros. */
  price?: number
  /** Lieu (par défaut « Brocante »). */
  place?: string
  /** Univers, si l'objet n'a pas été identifié. */
  media?: MediaKind
  /** Acheté dans un lot alors que je l'ai déjà : à échanger ou à revendre. */
  forTrade?: boolean
  /** Jeu : l'état de l'exemplaire acheté. */
  condition?: GameCondition
}

/** Champs propres à ton exemplaire, qu'on ne recopie pas pour un 2e exemplaire. */
const OWN_FIELDS = [
  'id',
  'createdAt',
  'updatedAt',
  'location',
  'shelvedAt',
  'themeId',
  'shelfOrder',
  'purchase',
  'myValue',
  'rating',
  'notes',
  'loan',
  'playStatus',
  'pileStatus',
  'titleStatus',
  'episodesSeen',
  'owner',
  'missingPieces',
  'boardCondition',
  'enjoyedAt',
  'enjoyedPast',
  'forTrade',
  'tags',
  'digital',
  'condition',
  'noBox',
] as const

/**
 * La fiche à ajouter : ce qui a été trouvé (complété en ligne : année d'origine, genres, affiche…), le code-barres
 * scanné, le prix Discogs déjà lu, et l'achat (prix payé, date, lieu). Objet non identifié : fiche « à vérifier ».
 */
export async function purchaseDraft(item: BrocanteItem, choice: BuyChoice, now = Date.now()): Promise<CdDraft> {
  const media = item.media ?? choice.media ?? 'cd'
  const fromCollection = !!item.exact.length && !!item.draft && 'id' in item.draft
  let draft: CdDraft
  if (item.draft) {
    draft = JSON.parse(JSON.stringify(item.draft)) as CdDraft
    for (const k of OWN_FIELDS) delete (draft as unknown as Record<string, unknown>)[k]
  } else {
    draft = draftForPhotoItem(
      { seen: { title: item.code ? `Code ${item.code}` : 'Objet inconnu', confidence: 'basse' }, candidates: [] },
      media,
    )
  }
  if (!fromCollection && item.draft && typeof navigator !== 'undefined' && navigator.onLine) {
    draft = (await enrichCandidate({ key: 'brocante', draft, enriched: false }, 'high').catch(() => ({ draft }))).draft
  }
  if (item.code) draft.barcode = item.code
  delete draft.noBarcode
  if (media === 'cd' && item.price?.releaseId) {
    draft.discogsReleaseId = item.price.releaseId
    draft.market = {
      lowest: item.price.lowest,
      lowestCurrency: item.price.lowestCurrency,
      forSale: item.price.forSale,
      suggested: item.price.suggested,
      suggestedCurrency: item.price.currency,
      ...(item.price.suggested != null && item.price.condition
        ? { suggestedCondition: item.price.condition, suggestedRule: SUGGESTED_RULE }
        : {}),
      at: now,
    }
  }
  const place = choice.place?.trim() || 'Brocante'
  draft.purchase = { ...(choice.price != null ? { price: choice.price } : {}), date: now, place }
  if (choice.forTrade) draft.forTrade = true
  if (media === 'jeu' && choice.condition) {
    draft.condition = choice.condition
    if (choice.condition === 'loose') draft.noBox = true
  }
  draft.confidenceReasons = [...(draft.confidenceReasons ?? []), t('Acheté : {place} (mode Brocante)', { place })]
  return draft
}

/** « Je l'achète » : ajoute l'objet à la collection et renvoie l'identifiant de sa fiche. */
export async function buyItem(item: BrocanteItem, choice: BuyChoice): Promise<string> {
  const id = await addCd(await purchaseDraft(item, choice))
  // Trouvé ! L'envie quitte la liste (marquée « trouvée »).
  if (item.wish) await removeWish(item.wish.id, true)
  return id
}

/**
 * Jeu : l'exemplaire vu est-il mieux, pareil ou moins bien que le tien (le plus complet des tiens, sur la même console) ?
 * Rien si son état n'est pas indiqué, ou si tu n'as pas ce jeu (ou pas son état).
 */
export function versusMine(
  item: Pick<BrocanteItem, 'condition' | 'exact' | 'sameWork' | 'draft'>,
): { mine: GameCondition; verdict: 'mieux' | 'pareil' | 'moins' } | undefined {
  if (!item.condition) return undefined
  const platform = item.draft?.platform
  // Console inconnue : seulement ton exemplaire exact (pas le même jeu sur une autre console).
  const mine = [...item.exact, ...(platform ? item.sameWork.filter((c) => c.platform === platform) : [])]
    .map(conditionOf)
    .filter((c): c is GameCondition => !!c)
  if (!mine.length) return undefined
  const best = mine.reduce((a, b) => (CONDITION_RANK[b] > CONDITION_RANK[a] ? b : a))
  const d = CONDITION_RANK[item.condition] - CONDITION_RANK[best]
  return { mine: best, verdict: d > 0 ? 'mieux' : d < 0 ? 'moins' : 'pareil' }
}

/** Valeur estimée d'un objet vu en brocante : prix conseillé Discogs, sinon le moins cher (musique seulement). */
export function marketValue(item: Pick<BrocanteItem, 'price'>): number | undefined {
  return item.price?.suggested ?? item.price?.lowest
}

/** Récapitulatif des achats de la session : nombre, dépensé, et valeur estimée de ceux qui en ont une. */
export function purchaseSummary(items: BrocanteItem[]): {
  count: number
  spent: number
  valued: number
  value: number
  paidForValued: number
} {
  const bought = items.filter((i) => i.bought)
  let spent = 0
  let value = 0
  let valued = 0
  let paidForValued = 0
  for (const i of bought) {
    spent += i.bought!.price ?? 0
    const v = marketValue(i)
    if (v != null) {
      value += v
      valued++
      paidForValued += i.bought!.price ?? 0
    }
  }
  return { count: bought.length, spent, valued, value, paidForValued }
}

// ---------------------------------------------------------------------------
// Lot : plusieurs objets vendus ensemble pour un seul prix
// ---------------------------------------------------------------------------

/** Valeur connue d'un objet du lot : prix Discogs (musique), sinon ta valeur pour cet objet ou la même œuvre. */
function lotItemValue(item: Pick<BrocanteItem, 'price' | 'exact' | 'sameWork'>): number | undefined {
  const market = marketValue(item)
  if (market != null) return market
  for (const c of [...item.exact, ...item.sameWork]) {
    if (c.myValue != null) return c.myValue
  }
  return undefined
}

export interface LotSummary {
  count: number
  /** Déjà dans ma collection (exactement le même). */
  owned: number
  /** Objets dont on connaît une valeur, et leur total. */
  valued: number
  value: number
  /** Prix moyen par objet. */
  perItem?: number
}

export function lotSummary(items: BrocanteItem[], price: number | undefined): LotSummary {
  let value = 0
  let valued = 0
  for (const i of items) {
    const v = lotItemValue(i)
    if (v != null) {
      value += v
      valued++
    }
  }
  return {
    count: items.length,
    owned: items.filter(ownsObject).length,
    valued,
    value: Math.round(value * 100) / 100,
    perItem: price != null && items.length ? Math.round((price / items.length) * 100) / 100 : undefined,
  }
}

/**
 * Répartit le prix du lot entre ses objets (prix payé de chaque fiche) : selon leur valeur si on la connaît pour
 * tous, sinon à parts égales. Arrondi au centime ; le dernier objet reçoit le reste, pour que le total tombe juste.
 */
export function splitLotPrice(items: Pick<BrocanteItem, 'id' | 'price' | 'exact' | 'sameWork'>[], price: number): Map<number, number> {
  const out = new Map<number, number>()
  if (!items.length) return out
  const values = items.map(lotItemValue)
  const total = values.every((v) => v != null && v > 0) ? values.reduce<number>((a, v) => a + v!, 0) : 0
  let left = Math.round(price * 100)
  items.forEach((item, i) => {
    const share = i === items.length - 1 ? left : Math.min(left, Math.round((total ? values[i]! / total : 1 / items.length) * price * 100))
    left -= share
    out.set(item.id, share / 100)
  })
  return out
}
