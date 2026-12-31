import { FIRST_STEPS } from './firstSteps'
import { db } from '../db/database'
import { shareFileNatively } from './nativeShare'
import type { ClassificationRules } from '../classification/themes'
import type { Furniture, LayoutOptions } from '../layout/furniture'
import type { Platform } from '../db/types'
import type { Cd, SoldItem, ValuePoint } from '../db/types'
import { dropAutoNoBarcode } from '../lib/barcode'
import { mergeSales } from './sales'
import { mergeHistory } from './valueHistory'
import { openGaps } from './shelfGaps'
import { saveSetting, settings } from './settings'
import type { Country, Currency } from '../lib/region'
import { addV2Furniture } from '../layout/furniture'
import { DEFAULT_THICKNESS, type ThicknessTable } from '../lib/formats'
import { mergeWishlists, type Wish } from './wishlist'
import { webShare } from './webShare'

const OTHER_LAYOUTS = ['bookLayoutAppliedAt', 'videoLayoutAppliedAt', 'gameLayoutAppliedAt', 'boardLayoutAppliedAt'] as const
const OPTIONS_OF = {
  bookLayoutAppliedAt: 'bookLayout',
  videoLayoutAppliedAt: 'videoLayout',
  gameLayoutAppliedAt: 'gameLayout',
  boardLayoutAppliedAt: 'boardLayout',
} as const

// Sauvegarde et transfert de la collection (téléphone → PC) via un fichier JSON.
// Le jeton Discogs n'est volontairement PAS inclus dans le fichier.

const FORMAT = 'trieur-cd'
const VERSION = 1

interface BackupFile {
  format: typeof FORMAT
  version: number
  exportedAt: string
  cds: Cd[]
  /** « Sans code-barres » n'y est que coché par toi (absent : fichier d'avant le 26/12/2026, à nettoyer). */
  noBarcodeChosen?: boolean
  /** Thèmes et règles de classement (depuis l'étape 2). */
  classification?: ClassificationRules
  /** Meubles et options de répartition (depuis l'étape 3). */
  furniture?: Furniture[]
  layout?: LayoutOptions
  /** Date du rangement appliqué (v1.1) : les emplacements des CD en dépendent. */
  layoutAppliedAt?: number
  bookLayoutAppliedAt?: number
  videoLayoutAppliedAt?: number
  gameLayoutAppliedAt?: number
  boardLayoutAppliedAt?: number
  bookLayout?: LayoutOptions
  videoLayout?: LayoutOptions
  gameLayout?: LayoutOptions
  boardLayout?: LayoutOptions
  classificationAppliedAt?: number
  /** Thèmes et règles des livres / BD (v2). */
  bookClassification?: ClassificationRules
  bookClassificationAppliedAt?: number
  videoClassification?: ClassificationRules
  videoClassificationAppliedAt?: number
  gameClassification?: ClassificationRules
  gameClassificationAppliedAt?: number
  /** Jeux de société (13/12/2026). */
  boardClassification?: ClassificationRules
  boardClassificationAppliedAt?: number
  myPlatforms?: Platform[]
  /** Liste d'envies (mode Brocante), avec les envies retirées (pour qu'elles ne reviennent pas). */
  wishlist?: Wish[]
  /** Objets vendus (sortis de la collection), avec leur prix de vente. */
  soldItems?: SoldItem[]
  /** Objets supprimés (synchro du foyer) : supprimés ici aussi s'ils n'ont pas été modifiés depuis. */
  deleted?: { id: string; at: number }[]
  valueHistory?: ValuePoint[]
  /** Manques : nombre total de tomes / saisons par série. */
  seriesTotals?: Record<string, number>
  /** Mes manques : titres trouvés en ligne que tu as écartés. */
  gapsIgnored?: string[]
  releasesIgnored?: string[]
  /** Épaisseurs des boîtiers réglées à la main (absentes d'un fichier d'avant le 29/12/2026). */
  thickness?: ThicknessTable
  /** Pays et monnaie de la collection (les montants saisis sont dans cette monnaie). */
  country?: Country
  currency?: Currency
}

/** Prépare le fichier de sauvegarde. */
export async function buildBackup(): Promise<File> {
  const data: BackupFile = {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    cds: await db.cds.toArray(),
    noBarcodeChosen: true,
    classification: JSON.parse(JSON.stringify(settings.classification)),
    furniture: JSON.parse(JSON.stringify(settings.furniture)),
    layout: { ...settings.layout },
    layoutAppliedAt: settings.layoutAppliedAt,
    bookLayoutAppliedAt: settings.bookLayoutAppliedAt,
    videoLayoutAppliedAt: settings.videoLayoutAppliedAt,
    gameLayoutAppliedAt: settings.gameLayoutAppliedAt,
    boardLayoutAppliedAt: settings.boardLayoutAppliedAt,
    bookLayout: { ...settings.bookLayout },
    videoLayout: { ...settings.videoLayout },
    gameLayout: { ...settings.gameLayout },
    boardLayout: { ...settings.boardLayout },
    classificationAppliedAt: settings.classificationAppliedAt,
    bookClassification: JSON.parse(JSON.stringify(settings.bookClassification)),
    bookClassificationAppliedAt: settings.bookClassificationAppliedAt,
    videoClassification: JSON.parse(JSON.stringify(settings.videoClassification)),
    videoClassificationAppliedAt: settings.videoClassificationAppliedAt,
    gameClassification: JSON.parse(JSON.stringify(settings.gameClassification)),
    gameClassificationAppliedAt: settings.gameClassificationAppliedAt,
    boardClassification: JSON.parse(JSON.stringify(settings.boardClassification)),
    boardClassificationAppliedAt: settings.boardClassificationAppliedAt,
    myPlatforms: [...settings.myPlatforms],
    wishlist: JSON.parse(JSON.stringify(settings.wishlist)),
    deleted: JSON.parse(JSON.stringify(settings.deletedItems)),
    soldItems: JSON.parse(JSON.stringify(settings.soldItems)),
    valueHistory: JSON.parse(JSON.stringify(settings.valueHistory)),
    seriesTotals: { ...settings.seriesTotals },
    gapsIgnored: [...settings.gapsIgnored],
    releasesIgnored: [...settings.releasesIgnored],
    thickness: { ...settings.thickness },
    country: settings.country,
    currency: settings.currency,
  }
  const date = new Date().toISOString().slice(0, 10)
  return new File([JSON.stringify(data, null, 1)], `mediamwa-${date}.json`, { type: 'application/json' })
}

/**
 * Envoie le fichier : sur téléphone, ouvre le menu « Partager » (mail, OneDrive…) ;
 * sinon, le télécharge.
 */
export async function shareOrDownload(file: File): Promise<'partage' | 'telecharge' | 'annule'> {
  // Appli Android native : menu « Partager » d'Android (la page seule ne sait pas enregistrer le fichier).
  const native = await shareFileNatively(file, 'Sauvegarde MediaMwa')
  if (native) return native
  // Sur PC et Mac (souris), Windows et macOS proposent aussi « Partager » : on y préfère le téléchargement.
  const touch =
    (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) || /Android|iPhone|iPad|iPod/.test(navigator.userAgent)
  if (touch && navigator.canShare?.({ files: [file] })) {
    // (Refus faute de toucher récent, sur iPhone : bouton « Envoyer le fichier », voir services/webShare.ts.)
    const shared = await webShare({ files: [file], title: 'Sauvegarde MediaMwa' })
    if (shared) return shared
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'telecharge'
}

/** Exporte la sauvegarde complète et retient la date (rappel de sauvegarde), sauf si le partage est annulé. */
export async function exportBackupNow(): Promise<{ how: 'partage' | 'telecharge' | 'annule'; name: string }> {
  const file = await buildBackup()
  const how = await shareOrDownload(file)
  if (how !== 'annule') await saveSetting('lastBackupAt', Date.now())
  return { how, name: file.name }
}

export interface ImportReport {
  added: number
  updated: number
  unchanged: number
  rulesReplaced: boolean
  /** Le rangement appliqué sur l'autre appareil (meubles + emplacements) a été repris ici. */
  layoutAdopted: boolean
  /** Objets vendus sur l'autre appareil : retirés de la collection ici aussi. */
  sold: number
  /** Objets supprimés sur l'autre appareil : retirés ici aussi. */
  deleted: number
}

/** Fusionne deux listes de suppressions (la date la plus récente l'emporte pour un même objet). */
export function mergeDeleted(a: { id: string; at: number }[], b: { id: string; at: number }[]): { id: string; at: number }[] {
  const map = new Map<string, number>()
  for (const d of [...a, ...b]) {
    if (!d?.id || typeof d.at !== 'number') continue
    map.set(d.id, Math.max(map.get(d.id) ?? 0, d.at))
  }
  return [...map].map(([id, at]) => ({ id, at }))
}

const FORMATS = Object.keys(DEFAULT_THICKNESS) as (keyof ThicknessTable)[]

/** Les épaisseurs lisibles d'un fichier (les autres : celles de cet appareil). */
function thicknessFrom(file: unknown): ThicknessTable {
  const given = (file ?? {}) as Partial<Record<string, unknown>>
  const usable = FORMATS.filter((f) => typeof given[f] === 'number' && given[f] > 0)
  return { ...settings.thickness, ...Object.fromEntries(usable.map((f) => [f, given[f]])) }
}

/**
 * Importe une sauvegarde en la FUSIONNANT avec la collection actuelle :
 * - un CD absent est ajouté ;
 * - un CD présent des deux côtés garde la version la plus récemment modifiée.
 * Seule exception : un objet supprimé sur l'autre appareil (et pas modifié ici depuis) est supprimé ici aussi.
 * Les thèmes, règles de classement et meubles ne sont remplacés que si tu le demandes (case à cocher dans les Réglages).
 * Exception : si AUCUN rangement n'a encore été appliqué sur cet appareil et que le fichier en contient un
 * (cas typique : rangement préparé sur le PC, puis import sur le téléphone), on reprend automatiquement
 * les meubles, les thèmes et le rangement du fichier : sans eux, les emplacements des CD ne voudraient rien dire.
 * `restore` : « Restaurer une sauvegarde ». Les objets du fichier supprimés ici depuis reviennent. Sans lui (foyer,
 * transfert), une suppression l'emporte : l'objet effacé sur un téléphone ne doit pas revenir par l'autre.
 */
export async function importBackup(file: File, replaceRules = false, restore = false): Promise<ImportReport> {
  let data: BackupFile
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new Error("Ce fichier n'est pas un fichier JSON lisible.")
  }
  if (data?.format !== FORMAT || !Array.isArray(data.cds)) {
    throw new Error("Ce fichier n'est pas une sauvegarde de MediaMwa (ou du Trieur à CD).")
  }
  if (data.version > VERSION) {
    throw new Error("Cette sauvegarde vient d'une version plus récente de l'appli : mets l'appli à jour.")
  }
  if (!data.noBarcodeChosen) for (const cd of data.cds) if (cd) dropAutoNoBarcode(cd)
  const report: ImportReport = { added: 0, updated: 0, unchanged: 0, rulesReplaced: false, layoutAdopted: false, sold: 0, deleted: 0 }
  // Suppressions : celles des deux appareils. Un objet supprimé n'est pas recréé, sauf s'il a été modifié après.
  const inFile = Array.isArray(data.deleted) ? data.deleted : []
  if (restore) {
    const wanted = new Map(data.cds.filter((c) => c?.id).map((c) => [c.id, c]))
    const undone = settings.deletedItems.filter((d) => wanted.has(d.id) && d.at >= (wanted.get(d.id)!.updatedAt ?? 0))
    if (undone.length) {
      const now = Date.now()
      // Datés de maintenant : ils reviendront aussi chez les autres membres du foyer.
      for (const d of undone) wanted.get(d.id)!.updatedAt = now
      const ids = new Set(undone.map((d) => d.id))
      // Leurs voisins s'étaient resserrés : on rouvre leur place dans la rangée.
      await openGaps(undone.map((d) => wanted.get(d.id)!.location))
      await saveSetting(
        'deletedItems',
        settings.deletedItems.filter((d) => !ids.has(d.id)),
      )
    }
  }
  const deletions = mergeDeleted(settings.deletedItems, inFile)
  const deletedAt = new Map(deletions.map((d) => [d.id, d.at]))
  // (Un objet sans date de modification n'est jamais pris pour un objet supprimé s'il n'est pas dans la liste.)
  const isDeleted = (cd: Cd) => deletedAt.has(cd.id) && deletedAt.get(cd.id)! >= (cd.updatedAt ?? 0)
  // Ventes : les deux historiques sont fusionnés ; un objet vendu (ici ou là-bas) ne revient pas dans la collection.
  const sales = mergeSales(settings.soldItems, Array.isArray(data.soldItems) ? data.soldItems : [])
  const soldAt = new Map(sales.map((s) => [s.item.id, s.soldAt]))
  /** Vendu après sa dernière modification (sinon : vente annulée depuis, sur un des appareils). */
  const isSold = (cd: Cd) => soldAt.has(cd.id) && soldAt.get(cd.id)! >= (cd.updatedAt ?? 0)
  const adoptLayout = !!data.layoutAppliedAt && (replaceRules || !settings.layoutAppliedAt)
  // Rangements des livres, films et jeux : repris s'ils n'ont pas encore été faits sur cet appareil.
  const adoptOthers = OTHER_LAYOUTS.filter((k) => !!data[k] && (replaceRules || !settings[k]))
  // (Lues et écrites en une fois : une par une, 5 000 fiches prennent de longues secondes sur un téléphone.)
  await db.transaction('rw', db.cds, async () => {
    // Deux fois le même objet dans le fichier : la version la plus récente.
    const incoming = new Map<string, Cd>()
    for (const cd of data.cds) {
      if (!cd?.id || isSold(cd) || isDeleted(cd)) continue
      const twin = incoming.get(cd.id)
      if (!twin || (cd.updatedAt ?? 0) > (twin.updatedAt ?? 0)) incoming.set(cd.id, cd)
    }
    const list = [...incoming.values()]
    const here = await db.cds.bulkGet(list.map((cd) => cd.id))
    const toWrite = list.filter((cd, i) => {
      const existing = here[i]
      if (!existing) report.added++
      else if ((cd.updatedAt ?? 0) > (existing.updatedAt ?? 0)) report.updated++
      else {
        report.unchanged++
        return false
      }
      return true
    })
    await db.cds.bulkPut(toWrite)
  })
  if (deletions.length) {
    await db.transaction('rw', db.cds, async () => {
      const here = await db.cds.bulkGet(deletions.map((d) => d.id))
      const gone = here.filter((cd): cd is Cd => !!cd && isDeleted(cd)).map((cd) => cd.id)
      await db.cds.bulkDelete(gone)
      report.deleted += gone.length
    })
    await saveSetting('deletedItems', deletions)
  }
  if (sales.length) {
    const kept: SoldItem[] = []
    for (const sale of sales) {
      const here = await db.cds.get(sale.item.id)
      // Revenu dans la collection après la vente (vente annulée) : la vente est oubliée.
      if (here && !isSold(here)) continue
      if (here) {
        await db.cds.delete(here.id)
        report.sold++
      }
      kept.push(sale)
    }
    await saveSetting('soldItems', kept)
  }
  // Courbe de la valeur : les relevés des deux appareils, mois par mois (le plus récent l'emporte).
  if (Array.isArray(data.valueHistory) && data.valueHistory.length) {
    await saveSetting('valueHistory', mergeHistory(settings.valueHistory, data.valueHistory))
  }
  // Liste d'envies : toujours fusionnée (chaque envie garde sa version la plus récente).
  if (Array.isArray(data.wishlist) && data.wishlist.length) {
    await saveSetting('wishlist', mergeWishlists(settings.wishlist, data.wishlist))
  }
  // Nombres totaux des séries : ceux de cet appareil sont gardés, ceux du fichier complètent.
  if (data.seriesTotals && typeof data.seriesTotals === 'object') {
    await saveSetting('seriesTotals', { ...data.seriesTotals, ...settings.seriesTotals })
  }
  // Titres écartés de « Mes manques » : ceux des deux appareils.
  if (Array.isArray(data.gapsIgnored) && data.gapsIgnored.length) {
    const ids = data.gapsIgnored.filter((x): x is string => typeof x === 'string')
    await saveSetting('gapsIgnored', [...new Set([...settings.gapsIgnored, ...ids])])
  }
  if (Array.isArray(data.releasesIgnored) && data.releasesIgnored.length) {
    const ids = data.releasesIgnored.filter((x): x is string => typeof x === 'string')
    await saveSetting('releasesIgnored', [...new Set([...settings.releasesIgnored, ...ids])])
  }
  // Transfert complet (rangement ou règles repris) : la monnaie des montants vient avec eux.
  if (replaceRules || adoptLayout) {
    if (data.country && ['FR', 'US', 'GB'].includes(data.country)) await saveSetting('country', data.country)
    if (data.currency && ['EUR', 'USD', 'GBP'].includes(data.currency)) await saveSetting('currency', data.currency)
  }
  // Épaisseurs des boîtiers : reprises avec les règles, ou si elles n'ont jamais été changées ici. Sinon les miennes restent.
  if (data.thickness && (replaceRules || FORMATS.every((f) => settings.thickness[f] === DEFAULT_THICKNESS[f]))) {
    await saveSetting('thickness', thicknessFrom(data.thickness))
  }
  if ((replaceRules || adoptLayout) && data.classification?.themes?.length) {
    await saveSetting('classification', data.classification)
    report.rulesReplaced = true
  }
  if ((replaceRules || adoptLayout || adoptOthers.length) && data.furniture?.length) {
    // Sauvegarde d'avant l'étape E : on y ajoute les meubles des livres, films et jeux (sans rien changer d'autre).
    await saveSetting('furniture', addV2Furniture(data.furniture))
    // Options des CD : seulement si le rangement des CD est repris (sinon le plan des CD changerait).
    if (data.layout && (replaceRules || adoptLayout)) await saveSetting('layout', data.layout)
    report.rulesReplaced = true
  }
  // Livres : les règles du fichier sont reprises si tu le demandes, ou si aucun classement de livres
  // n'a encore été appliqué sur cet appareil (cas du transfert PC → téléphone).
  const adoptBooks = !!data.bookClassificationAppliedAt && !settings.bookClassificationAppliedAt
  if ((replaceRules || adoptBooks) && data.bookClassification?.themes?.length) {
    await saveSetting('bookClassification', data.bookClassification)
    if (data.bookClassificationAppliedAt) await saveSetting('bookClassificationAppliedAt', data.bookClassificationAppliedAt)
    report.rulesReplaced = true
  }
  const adoptVideos = !!data.videoClassificationAppliedAt && !settings.videoClassificationAppliedAt
  if ((replaceRules || adoptVideos) && data.videoClassification?.themes?.length) {
    await saveSetting('videoClassification', data.videoClassification)
    if (data.videoClassificationAppliedAt) await saveSetting('videoClassificationAppliedAt', data.videoClassificationAppliedAt)
    report.rulesReplaced = true
  }
  const adoptGames = !!data.gameClassificationAppliedAt && !settings.gameClassificationAppliedAt
  if ((replaceRules || adoptGames) && data.gameClassification?.themes?.length) {
    await saveSetting('gameClassification', data.gameClassification)
    // Les consoles vont avec les thèmes des jeux.
    if (data.myPlatforms?.length) {
      await saveSetting('myPlatforms', data.myPlatforms)
      await saveSetting('platformsSetupDone', 1)
    }
    if (data.gameClassificationAppliedAt) await saveSetting('gameClassificationAppliedAt', data.gameClassificationAppliedAt)
    report.rulesReplaced = true
  }
  const adoptBoards = !!data.boardClassificationAppliedAt && !settings.boardClassificationAppliedAt
  if ((replaceRules || adoptBoards) && data.boardClassification?.themes?.length) {
    await saveSetting('boardClassification', data.boardClassification)
    if (data.boardClassificationAppliedAt) await saveSetting('boardClassificationAppliedAt', data.boardClassificationAppliedAt)
    report.rulesReplaced = true
  }
  if (adoptLayout) {
    await saveSetting('layoutAppliedAt', data.layoutAppliedAt!)
    if (data.classificationAppliedAt) await saveSetting('classificationAppliedAt', data.classificationAppliedAt)
    report.layoutAdopted = true
  }
  for (const k of adoptOthers) {
    await saveSetting(k, data[k]!)
    const opts = OPTIONS_OF[k]
    if (data[opts]) await saveSetting(opts, data[opts]!)
    report.layoutAdopted = true
  }
  // Une collection reprise : l'utilisateur connaît déjà l'appli.
  if (restore && report.added) await saveSetting('firstSteps', FIRST_STEPS.closed)
  return report
}
