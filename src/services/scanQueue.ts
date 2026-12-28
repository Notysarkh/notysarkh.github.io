import { beginLongWork, LONG_ENOUGH } from './longWork'
import { db, newId } from '../db/database'
import type { Candidate, CdDraft, ScanItem } from '../db/types'
import { canonicalBarcode, isValidGtin } from '../lib/barcode'
import { addCd, findByBarcode } from './collection'
import { hasDiscogsToken } from './discogs'
import { CONFIDENCE_THRESHOLD, enrichCandidate, identifyBarcode } from './identify'
import { currentMedia, settings } from './settings'
import { identifyBook, isIsbn } from './books'
import { identifyFilm, searchFilms, videoSize } from './films'
import { gameSize, identifyGame, searchGames } from './games'
import { productName, titleFromProductName } from './products'
import type { MusicFormat, Platform, VideoFormat } from '../db/types'
import { musicSize } from '../lib/musicFormats'
import type { MediaKind } from '../lib/media'
import { reactive } from 'vue'
import { t } from '../i18n'
import { offerUndo } from './undo'
import { boardDraft } from '../lib/boardGames'
import { shareChoice } from './gameUpc'
import { searchBoardGames, searchBoardsByCode, type BoardCodeResult } from './boardSearch'

// La file d'attente du scan en rafale.
//
// Chaque code scanné est rangé immédiatement dans la base (rien n'est perdu si l'appli se ferme),
// puis un « travailleur » en arrière-plan les identifie un par un, au rythme imposé par MusicBrainz.
// Tu valides ensuite le tout en une fois.

export type AddScanResult = 'ajoute' | 'deja_dans_la_file' | 'invalide'

/**
 * Ajoute un code-barres scanné ou tapé à la file.
 * `placeAt` : scanné pendant le rangement sur place, l'objet sera posé à cette place dès son ajout.
 */
export async function addScan(raw: string, media: MediaKind = currentMedia(), placeAt?: ScanItem['placeAt']): Promise<AddScanResult> {
  const code = canonicalBarcode(raw)
  if (!isValidGtin(code)) return 'invalide'
  // Un ISBN est forcément un livre, même scanné depuis l'univers CD.
  if (isIsbn(code)) media = 'livre'
  // Un même code lu deux fois de suite (fréquent en rafale) n'est ajouté qu'une fois.
  const already = await db.scans.where('barcode').equals(code).first()
  if (already) {
    // Déjà dans la file : il reçoit quand même sa place sur l'étagère.
    if (placeAt) {
      let at = placeAt
      const old = already.placeAt
      if (old) {
        // Il quitte son ancienne place : ses voisins de droite se resserrent (pas de trou dans la rangée).
        await db.transaction('rw', db.cds, db.scans, async () => {
          const right = (p?: { slotId: string; position: number }) => !!p && p.slotId === old.slotId && p.position > old.position
          for (const c of await db.cds.filter((c) => right(c.location)).toArray())
            await db.cds.update(c.id, { location: { ...c.location!, position: c.location!.position - 1 }, updatedAt: Date.now() })
          for (const s of await db.scans.filter((s) => s.id !== already.id && right(s.placeAt)).toArray())
            await db.scans.update(s.id, { placeAt: { ...s.placeAt!, position: s.placeAt!.position - 1 } })
        })
        if (placeAt.slotId === old.slotId && placeAt.position > old.position) at = { ...placeAt, position: placeAt.position - 1 }
      }
      await db.scans.update(already.id, { placeAt: at })
      await autoPlace(already.id)
    }
    return 'deja_dans_la_file'
  }
  const duplicates = await findByBarcode(code)
  const item: ScanItem = {
    id: newId(),
    barcode: code,
    media,
    ...(media === 'jeu' && settings.scanPlatform ? { platform: settings.scanPlatform } : {}),
    scannedAt: Date.now(),
    state: 'en_attente',
    candidates: [],
    chosenByUser: false,
    duplicateOfIds: duplicates.map((d) => d.id),
    // Déjà dans la collection → pas ajouté par défaut (tu peux forcer pour un 2e exemplaire).
    include: duplicates.length === 0,
    attempts: 0,
    ...(placeAt ? { placeAt } : {}),
  }
  await db.scans.add(item)
  startProcessing()
  return 'ajoute'
}

/** Ce code est-il un livre (ISBN, ou scanné dans l'univers Livres & BD) ? */
export function isBookScan(item: Pick<ScanItem, 'barcode' | 'media'>): boolean {
  return item.media === 'livre' || isIsbn(item.barcode)
}

function chosenCandidate(item: ScanItem): Candidate | undefined {
  return item.candidates.find((c) => c.key === item.chosenKey)
}

// ---------------------------------------------------------------------------
// Travailleur en arrière-plan
// ---------------------------------------------------------------------------

/** Codes traités en même temps : un code lent (ou inconnu) ne retient plus les suivants. Chaque base garde son rythme. */
const WORKERS = 3
let active = 0
/** Éléments en cours de traitement : jamais deux fois le même. */
const claimed = new Set<string>()
// Beaucoup de scans en attente (saisis hors connexion, par exemple) : le travail continue appli réduite (Android).
const progress = reactive({ done: 0, total: 0 })
let stopped = false
/** Un code est arrivé alors que tous les travailleurs étaient pris : à revoir quand le dernier s'arrête. */
let again = false
let endLong: (() => void) | undefined

/** Lance le traitement de la file (sans effet s'il tourne déjà au complet). */
export function startProcessing(): void {
  if (active === WORKERS) again = true
  // (nombre fixé d'avance : hors connexion, chaque recherche s'arrête aussitôt)
  for (let n = active; n < WORKERS; n++) {
    active++
    void work()
  }
}

async function work(): Promise<void> {
  try {
    while (navigator.onLine && !stopped) {
      const item = await nextWork()
      if (!item) break
      try {
        if (item.state === 'en_attente') await countWaiting()
        await processItem(item)
        // (la 2e moitié du travail, compléter les détails, n'est pas comptée)
        if (item.state === 'en_attente') progress.done++
      } finally {
        claimed.delete(item.id)
      }
    }
  } finally {
    active--
    if (!active) {
      endLong?.()
      endLong = undefined
      Object.assign(progress, { done: 0, total: 0 })
      const restart = again && !stopped
      stopped = false
      again = false
      if (restart) startProcessing()
    }
  }
}

async function countWaiting(): Promise<void> {
  const left = await db.scans.where('state').equals('en_attente').count()
  progress.total = Math.max(progress.total, progress.done + left)
  if (!endLong && left >= LONG_ENOUGH)
    endLong = beginLongWork({
      line: () => ({ ...progress, text: t('Scans à identifier : {done} / {total}', progress) }),
      stop: () => (stopped = true),
    })
}

const needsWork = (i: ScanItem) => i.state === 'en_attente' || (i.state === 'trouve' && chosenCandidate(i)?.enriched === false)

/** Réserve le prochain élément à traiter : d'abord les codes non cherchés, puis les détails à compléter. */
async function nextWork(): Promise<ScanItem | undefined> {
  for (;;) {
    const waiting = await db.scans.where('state').equals('en_attente').sortBy('scannedAt')
    const ready = await db.scans.where('state').equals('trouve').sortBy('scannedAt')
    const next = [...waiting, ...ready].find((i) => !claimed.has(i.id) && needsWork(i))
    if (!next) return undefined
    claimed.add(next.id)
    // Relu une fois réservé : une autre recherche a pu le finir entre-temps.
    const fresh = await db.scans.get(next.id)
    if (fresh && needsWork(fresh)) return fresh
    claimed.delete(next.id)
  }
}

async function processItem(item: ScanItem): Promise<void> {
  if (item.state === 'en_attente') {
    await db.scans.update(item.id, { state: 'recherche' })
    try {
      // Jeu de société : GameUPC et Wikidata ; sinon, plus bas, le nom du produit peut encore donner son titre.
      const board = item.media === 'societe' && !isBookScan(item) ? await searchBoardsByCode(item.barcode) : undefined
      let result = isBookScan(item)
        ? await identifyBook(item.barcode)
        : item.media === 'video'
          ? await identifyFilm(item.barcode)
          : item.media === 'jeu'
            ? await identifyGame(item.barcode, item.platform)
            : item.media === 'societe'
              ? boardResult(board!)
              : await identifyBarcode(item.barcode)
      // Film ou jeu inconnu de la BnF (souvent une édition américaine ou britannique) : son nom de produit,
      // s'il est connu, lance tout seul la recherche par titre ; sinon la file propose de chercher par le titre.
      let hint: string | undefined
      if (result.state === 'introuvable' && (item.media === 'video' || item.media === 'jeu' || item.media === 'societe')) {
        const byName = await candidatesFromProductName(item, board?.name)
        hint = byName.hint
        if (byName.candidates.length) result = { state: 'a_choisir', candidates: byName.candidates }
      }
      // Seulement ce que la recherche apporte : la place sur l'étagère ou la case cochée ont pu changer entre-temps.
      // (retiré de la file pendant la recherche : « update » ne le recrée pas)
      await db.scans.update(item.id, {
        hint,
        upcOpen: board?.open,
        state: result.state,
        candidates: result.candidates,
        chosenKey: result.state === 'trouve' ? result.candidates[0].key : undefined,
        error: undefined,
      })
      const fresh = await db.scans.get(item.id)
      if (!fresh) return
      item = fresh
      if (item.state === 'introuvable') await autoPlace(item.id)
    } catch (e) {
      await db.scans.update(item.id, {
        state: 'erreur',
        error: e instanceof Error ? e.message : String(e),
        attempts: item.attempts + 1,
      })
      return
    }
  }
  await enrichChosen(item)
  await autoPlace(item.id)
}

/**
 * Ajoute une fiche venue de la file ; scannée sur place, elle est posée à sa place sur l'étagère.
 * Rien si elle a déjà quitté la file (double appui sur « Valider », ou posée au même moment) : jamais ajoutée deux fois.
 */
async function addFromScan(item: ScanItem, draft: CdDraft): Promise<string | undefined> {
  const added = await db.transaction('rw', db.cds, db.scans, async () => {
    if (!(await db.scans.get(item.id))) return undefined
    const id = await addCd(draft)
    if (item.placeAt) await db.cds.update(id, { location: { ...item.placeAt }, shelvedAt: Date.now(), updatedAt: Date.now() })
    await db.scans.delete(item.id)
    return id
  })
  // Seulement un jeu que tu as choisi toi-même : GameUPC compte dessus pour tous ses utilisateurs.
  if (added && draft.media === 'societe' && (item.chosenByUser || item.pickedByHand))
    void shareChoice(item.barcode, draft.bggId, item.upcOpen)
  return added
}

/**
 * Rangement sur place : l'objet est sur l'étagère, on l'ajoute sans attendre la validation groupée
 * s'il est identifié avec certitude, ou s'il est introuvable (fiche « à vérifier », à compléter plus tard).
 * S'il y a plusieurs propositions, il attend ton choix dans le Scanner.
 */
async function autoPlace(id: string): Promise<void> {
  const item = await db.scans.get(id)
  if (!item?.placeAt || !item.include) return
  if (item.state === 'introuvable') {
    await addFromScan(item, unknownDraft(item))
    return
  }
  const draft = finalDraft(item)
  if (draft && isReady(item)) await addFromScan(item, draft)
}

/** Recommencer un niveau : les objets en attente dans la file perdent la place qu'on leur gardait. */
export async function forgetPlaces(slotIds: string[]): Promise<void> {
  const ids = new Set(slotIds)
  const items = await db.scans.filter((s) => !!s.placeAt && ids.has(s.placeAt.slotId)).toArray()
  for (const s of items) await db.scans.update(s.id, { placeAt: undefined })
}

function boardResult(r: BoardCodeResult): { state: ScanItem['state']; candidates: Candidate[] } {
  return { state: r.sure ? 'trouve' : r.candidates.length ? 'a_choisir' : 'introuvable', candidates: r.candidates }
}

/** Nom du produit (Open Products Facts) → titre → recherche (TMDB / RAWG / BnF), avec le code-barres scanné. */
async function candidatesFromProductName(item: ScanItem, knownName?: string): Promise<{ hint?: string; candidates: Candidate[] }> {
  const name = knownName ?? (await productName(item.barcode))
  const title = name ? titleFromProductName(name, item.media!) : ''
  if (!title) return { candidates: [] }
  const found = await (
    item.media === 'societe'
      ? searchBoardGames(title, '', {}, 'normal')
      : item.media === 'jeu'
        ? searchGames(title, item.platform)
        : searchFilms(title)
  ).catch(() => [] as Candidate[])
  const candidates = found.slice(0, 8).map((c) => ({
    ...c,
    draft: {
      ...c.draft,
      barcode: item.barcode,
      noBarcode: undefined,
      status: 'a_verifier' as const,
      confidence: Math.min(c.draft.confidence, 70),
      confidenceReasons: [t('Trouvé par le nom du produit (« {name} ») : vérifie', { name })],
    },
  }))
  return { hint: title, candidates }
}

async function enrichChosen(item: ScanItem): Promise<void> {
  const chosen = chosenCandidate(item)
  if (!chosen || chosen.enriched) return
  let enriched: Candidate
  try {
    // Un choix que tu viens de faire passe avant le reste de la file.
    enriched = await enrichCandidate(chosen, item.chosenByUser ? 'high' : 'normal')
  } catch {
    // Pas grave : on garde les infos déjà obtenues (l'année sera celle de l'édition).
    const confidenceReasons = [...chosen.draft.confidenceReasons, 'Détails incomplets (réseau)']
    enriched = { ...chosen, enriched: true, draft: { ...chosen.draft, confidenceReasons } }
  }
  const fresh = await db.scans.get(item.id)
  if (!fresh) return // supprimé entre-temps
  await db.scans.update(item.id, {
    candidates: fresh.candidates.map((c) => (c.key === enriched.key ? { ...enriched, draft: keepEdits(enriched, chosen, c) } : c)),
  })
}

/** La fiche complétée, avec ce que tu as changé pendant la recherche (console, support et leurs dimensions). */
function keepEdits(enriched: Candidate, before: Candidate, now: Candidate): CdDraft {
  const same = (k: keyof CdDraft) => JSON.stringify(before.draft[k]) === JSON.stringify(now.draft[k])
  const keys = Object.keys({ ...before.draft, ...now.draft }) as (keyof CdDraft)[]
  const edits = Object.fromEntries(keys.filter((k) => !same(k)).map((k) => [k, now.draft[k]]))
  return { ...enriched.draft, ...edits }
}

/** Au démarrage : remet en attente ce qui était en cours quand l'appli a été fermée. */
export async function recoverQueue(): Promise<void> {
  await db.scans.where('state').equals('recherche').modify({ state: 'en_attente' })
  startProcessing()
}

/** Relance les éléments en erreur (bouton « Réessayer », ou retour de la connexion). */
export async function retryErrors(): Promise<void> {
  await db.scans.where('state').equals('erreur').modify({ state: 'en_attente', error: undefined })
  startProcessing()
}

// ---------------------------------------------------------------------------
// Actions de l'utilisateur
// ---------------------------------------------------------------------------

/** Tu choisis une proposition parmi plusieurs. */
export async function chooseCandidate(itemId: string, key: string): Promise<void> {
  await db.scans.update(itemId, { chosenKey: key, chosenByUser: true, state: 'trouve' })
  startProcessing()
}

/**
 * Jeux : choisit la console d'un jeu de la file (quand la notice ne l'indique pas).
 * Elle s'applique à toutes les propositions de ce code.
 */
export async function setScanPlatform(itemId: string, platform: Platform): Promise<void> {
  const item = await db.scans.get(itemId)
  if (!item) return
  const candidates = item.candidates.map((c) => ({
    ...c,
    draft: {
      ...c.draft,
      platform,
      ...gameSize(platform, c.draft.discCount),
      confidence: Math.max(c.draft.confidence, 85),
      confidenceReasons: [...c.draft.confidenceReasons.filter((r) => !/^Console/.test(r)), 'Console choisie par toi'],
    },
  }))
  await db.scans.update(itemId, { platform, candidates })
}

/** Film ou musique : le support choisi (DVD, Blu-ray, VHS… ; CD, vinyle…) et les dimensions qui vont avec. */
export function withSupport(d: CdDraft, support: VideoFormat | MusicFormat): CdDraft {
  if (d.media === 'video') return { ...d, videoFormat: support as VideoFormat, ...videoSize(support as VideoFormat, d.discCount) }
  if ((d.media ?? 'cd') === 'cd') {
    const f = support as MusicFormat
    const size = musicSize(f, d.discCount)
    return {
      ...d,
      musicFormat: f === 'cd' ? undefined : f,
      ...(size ?? { thicknessMm: settings.thickness[d.format], heightCm: undefined }),
    }
  }
  return d
}

/** Film ou musique de la file : tu changes le support (il s'applique à toutes les propositions de ce code). */
export async function setScanSupport(itemId: string, support: VideoFormat | MusicFormat): Promise<void> {
  const item = await db.scans.get(itemId)
  if (!item) return
  const candidates = item.candidates.map((c) => ({ ...c, draft: withSupport(c.draft, support) }))
  await db.scans.update(itemId, { candidates })
}

/**
 * Code introuvable : tu as cherché l'objet par son titre directement dans la file et choisi un résultat.
 * Il prend la place de la proposition, AVEC le code-barres scanné (la prochaine fois, ce code sera reconnu
 * comme déjà dans ta collection). Jeu sans console connue : celle choisie pour la recherche.
 */
export async function useSearchResult(
  itemId: string,
  picked: Candidate,
  platform?: Platform,
  support?: VideoFormat | MusicFormat,
  /** Lu sur une photo (sinon : choisi par toi). */
  readReason?: string,
  boxPhoto?: string,
): Promise<void> {
  const item = await db.scans.get(itemId)
  if (!item) return
  // Copie simple : le résultat affiché est un objet « réactif » de Vue, que la base ne sait pas enregistrer.
  const c: Candidate = JSON.parse(JSON.stringify(picked))
  const d = c.draft
  const fixPlatform = d.media === 'jeu' && !d.platform && platform ? { platform, ...gameSize(platform, d.discCount) } : {}
  const draft = {
    ...(support ? withSupport(d, support) : d),
    ...fixPlatform,
    barcode: item.barcode,
    noBarcode: undefined,
    status: 'identifie' as const,
    confidence: Math.max(d.confidence, 85),
    confidenceReasons: [readReason ?? 'Code-barres inconnu : choisi par toi après une recherche par titre'],
    // Photo de la boîte (jeu de société lu en photo) : gardée comme image seulement si aucune n'a été trouvée.
    ...(boxPhoto && !d.coverUrls.length && !d.coverPhoto ? { coverPhoto: boxPhoto } : {}),
  }
  const key = `titre:${c.key}`
  await db.scans.update(itemId, {
    state: 'trouve',
    candidates: [{ ...c, key, draft }],
    chosenKey: key,
    chosenByUser: false,
    pickedByHand: !readReason,
    include: !item.duplicateOfIds.length,
    platform: draft.platform ?? item.platform,
    error: undefined,
  })
  // Détails complémentaires (image RAWG, affiche TMDB…) si la proposition n'est pas encore complète.
  startProcessing()
}

export async function setInclude(itemId: string, include: boolean): Promise<void> {
  await db.scans.update(itemId, { include })
}

export async function removeScan(itemId: string): Promise<void> {
  await db.scans.delete(itemId)
}

/** « Retirer de la file », avec « Annuler » pendant quelques secondes. */
export async function dropScan(itemId: string): Promise<void> {
  const before = await db.scans.get(itemId)
  if (!before) return
  await removeScan(itemId)
  const title = finalDraft(before)?.title ?? before.barcode
  offerUndo(t('« {title} » retiré de la file', { title }), async () => {
    await db.scans.put(before)
    await recoverQueue()
  })
}

/** Vide toute la file (tous les univers), avec « Annuler » pendant quelques secondes. */
export async function emptyQueue(): Promise<void> {
  const before = await db.scans.toArray()
  if (!before.length) return
  await db.scans.clear()
  offerUndo(t('File de scan vidée'), async () => {
    await db.scans.bulkPut(before)
    await recoverQueue()
  })
}

/**
 * Prêt à être ajouté : une proposition est retenue ET ses détails sont récupérés
 * (sinon on enregistrerait l'année de la réédition au lieu de celle de l'album).
 */
export function isReady(item: ScanItem): boolean {
  return item.state === 'trouve' && chosenCandidate(item)?.enriched === true
}

/**
 * File de scan : l'élément te demande-t-il quelque chose ?
 * (choisir une fiche, chercher un code inconnu, réessayer, vérifier un résultat douteux, un doublon, la console d'un jeu).
 * Les autres tiennent sur une ligne et passent après.
 */
export function needsAction(item: ScanItem): boolean {
  if (item.state === 'a_choisir' || item.state === 'introuvable' || item.state === 'erreur') return true
  if (item.state !== 'trouve' || !isReady(item)) return false
  const draft = finalDraft(item)
  if (!draft) return false
  return draft.confidence < CONFIDENCE_THRESHOLD || item.duplicateOfIds.length > 0 || (draft.media === 'jeu' && !draft.platform)
}

/** La fiche finale d'un élément (la proposition retenue, ajustée si tu l'as choisie toi-même). */
export function finalDraft(item: ScanItem): CdDraft | undefined {
  const chosen = chosenCandidate(item)
  if (!chosen) return undefined
  const draft: CdDraft = JSON.parse(JSON.stringify(chosen.draft))
  if (item.chosenByUser) {
    // Ton choix vaut confirmation.
    draft.confidence = Math.max(draft.confidence, 85)
    draft.confidenceReasons = [...draft.confidenceReasons, 'Choisi par toi parmi plusieurs propositions']
    draft.status = 'identifie'
  }
  return draft
}

/** Validation groupée : ajoute à la collection les éléments prêts et cochés ; renvoie les identifiants des fiches créées (pour « Ranger » ensuite). */
export async function validateReady(): Promise<string[]> {
  const items = await db.scans.where('state').equals('trouve').toArray()
  const added: string[] = []
  for (const item of items) {
    const draft = finalDraft(item)
    if (!item.include || !draft || !isReady(item)) continue
    const id = await addFromScan(item, draft)
    if (id) added.push(id)
  }
  return added
}

/** La fiche « à vérifier » d'un code introuvable. */
function unknownDraft(item: ScanItem): CdDraft {
  if (item.media === 'societe' && !isIsbn(item.barcode)) {
    return {
      ...boardDraft(`Code ${item.barcode}`),
      barcode: item.barcode,
      status: 'a_verifier',
      confidence: 0,
      confidenceReasons: ['Code-barres inconnu : aucune base ne connaît ce jeu de société'],
    }
  }
  const reason = hasDiscogsToken()
    ? 'Code-barres inconnu de MusicBrainz et de Discogs'
    : 'Code-barres inconnu de MusicBrainz (Discogs non configuré)'
  const book = isBookScan(item)
  const film = !book && item.media === 'video'
  const game = !book && item.media === 'jeu'
  return {
    ...(book ? { media: 'livre' as const, bookKind: 'livre' as const, heightCm: 20 } : {}),
    ...(film ? { media: 'video' as const, videoFormat: 'dvd' as const, heightCm: videoSize('dvd', 1).heightCm } : {}),
    ...(game ? { media: 'jeu' as const, platform: item.platform, heightCm: gameSize(item.platform).heightCm } : {}),
    barcode: item.barcode,
    artist: 'Inconnu',
    artistSort: 'Inconnu',
    title: book ? `ISBN ${item.barcode}` : `Code ${item.barcode}`,
    genres: [],
    styles: [],
    format: book || film || game ? 'autre' : 'standard',
    discCount: 1,
    thicknessMm: book
      ? 20
      : film
        ? videoSize('dvd', 1).thicknessMm
        : game
          ? gameSize(item.platform).thicknessMm
          : settings.thickness.standard,
    coverUrls: [],
    isCompilation: false,
    status: 'a_verifier',
    confidence: 0,
    confidenceReasons: [book ? "ISBN inconnu de la BnF et d'Open Library" : film || game ? 'Code-barres inconnu de la BnF' : reason],
    source: 'manuel',
  }
}

/**
 * Les codes introuvables partent dans la collection avec le statut « à vérifier »,
 * pour être complétés plus tard (par exemple sur le PC, au calme).
 */
export async function sendUnknownToReview(): Promise<number> {
  const items = await db.scans.where('state').equals('introuvable').toArray()
  let added = 0
  for (const item of items) if (await addFromScan(item, unknownDraft(item))) added++
  return added
}

// Quand la connexion revient, on reprend le travail.
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void retryErrors())
}

/** Titre (et console) lus sur la boîte mais introuvables : la recherche par titre de l'élément est pré-remplie. */
export async function setScanHint(itemId: string, hint: string, platform?: Platform): Promise<void> {
  await db.scans.update(itemId, { hint, ...(platform ? { platform } : {}) })
}
