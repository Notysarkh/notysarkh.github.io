import { plural, t } from '../i18n'
import { buildBackup, importBackup, type ImportReport } from './backup'
import type { Cd } from '../db/types'
import { saveSetting, settings } from './settings'

// Synchro du foyer (conjoint, colocataires) sans serveur ni compte : chacun envoie sa collection complète
// (le même contenu qu'une sauvegarde) et l'autre la fusionne avec la sienne.
// - Objets : la fiche la plus récente l'emporte ; ventes et suppressions passent d'un téléphone à l'autre.
// - Meubles, thèmes et rangement : ceux du téléphone qui a rangé en dernier l'emportent.
// - « À qui » (facultatif) : un prénom par objet, voyage avec la fiche.

/** Les dates de rangement et de classement d'une sauvegarde (ou de cet appareil). */
type Stamps = Partial<
  Record<
    | 'layoutAppliedAt'
    | 'bookLayoutAppliedAt'
    | 'videoLayoutAppliedAt'
    | 'gameLayoutAppliedAt'
    | 'boardLayoutAppliedAt'
    | 'classificationAppliedAt'
    | 'bookClassificationAppliedAt'
    | 'videoClassificationAppliedAt'
    | 'gameClassificationAppliedAt'
    | 'boardClassificationAppliedAt',
    number
  >
>
const STAMP_KEYS = [
  'layoutAppliedAt',
  'bookLayoutAppliedAt',
  'videoLayoutAppliedAt',
  'gameLayoutAppliedAt',
  'boardLayoutAppliedAt',
  'classificationAppliedAt',
  'bookClassificationAppliedAt',
  'videoClassificationAppliedAt',
  'gameClassificationAppliedAt',
  'boardClassificationAppliedAt',
] as const

/** Dernier rangement ou classement appliqué (0 = jamais). */
export function lastArranged(s: Stamps): number {
  return Math.max(0, ...STAMP_KEYS.map((k) => (typeof s[k] === 'number' ? s[k]! : 0)))
}

/** Nom du fichier du foyer : en .txt, le seul type que le menu de partage d'Android accepte ici. */
export function householdFileName(now = Date.now()): string {
  return `foyer-mediamwa-${new Date(now).toISOString().slice(0, 10)}.txt`
}

/** Le fichier à envoyer au foyer : toute la collection (sans les clés API, comme une sauvegarde). */
export async function buildHouseholdFile(now = Date.now()): Promise<File> {
  const backup = await buildBackup()
  return new File([await backup.text()], householdFileName(now), { type: 'text/plain' })
}

/** Le texte reçu est-il une collection complète (sauvegarde ou envoi au foyer) ? */
export function isHouseholdText(text: string): boolean {
  try {
    const o = JSON.parse(text) as { format?: unknown; cds?: unknown }
    return o?.format === 'trieur-cd' && Array.isArray(o.cds)
  } catch {
    return false
  }
}

/**
 * Fusionne la collection reçue d'un membre du foyer.
 * Les meubles, thèmes et rangements sont repris s'ils sont plus récents que ceux de cet appareil.
 */
export async function importHousehold(text: string, name = 'foyer.txt'): Promise<ImportReport> {
  let stamps: Stamps = {}
  try {
    stamps = JSON.parse(text) as Stamps
  } catch {
    // importBackup donnera le message d'erreur.
  }
  const newerArrangement = lastArranged(stamps) > lastArranged(settings)
  const report = await importBackup(new File([text], name), newerArrangement)
  await saveSetting('householdReceivedAt', Date.now())
  return report
}

/** Collection envoyée au foyer (partagée ou téléchargée) : on note l'heure, pour compter ce qui a changé depuis. */
export async function markHouseholdSent(now = Date.now()): Promise<void> {
  await saveSetting('householdSentAt', now)
}

export interface HouseholdStatus {
  /** Dernier échange avec le foyer, envoi ou réception (0 = jamais). */
  lastSync: number
  /** Fiches modifiées, ajoutées ou supprimées depuis le dernier envoi (rien si jamais envoyé). */
  pending: number
}

/** Où en est la synchro du foyer : affiché dans Partager et dans « Plus ». */
export function householdStatus(
  cds: Pick<Cd, 'updatedAt'>[],
  s: Pick<typeof settings, 'householdSentAt' | 'householdReceivedAt' | 'deletedItems'>,
): HouseholdStatus {
  const sent = s.householdSentAt || 0
  const lastSync = Math.max(sent, s.householdReceivedAt || 0)
  if (!sent) return { lastSync, pending: 0 }
  const pending = cds.filter((c) => (c.updatedAt ?? 0) > sent).length + s.deletedItems.filter((d) => d.at > sent).length
  return { lastSync, pending }
}

/** « aujourd'hui », « hier », « il y a 3 jours » : l'âge du dernier échange, en mots simples. */
export function syncAge(at: number, now = Date.now()): string {
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days <= 0) return t('aujourd’hui')
  if (days === 1) return t('hier')
  return t('il y a {n} jours', { n: days })
}

/** Le résumé d'un import, en une phrase. */
export function importSummary(r: ImportReport): string {
  return (
    t('Import terminé : {added} ajouté(s), {updated} mis à jour, {unchanged} inchangé(s).', {
      added: r.added,
      updated: r.updated,
      unchanged: r.unchanged,
    }) +
    (r.sold
      ? ' ' + plural(r.sold, '{n} objet vendu sur l’autre appareil retiré.', '{n} objets vendus sur l’autre appareil retirés.')
      : '') +
    (r.deleted
      ? ' ' + plural(r.deleted, '{n} objet supprimé sur l’autre appareil retiré.', '{n} objets supprimés sur l’autre appareil retirés.')
      : '') +
    (r.layoutAdopted
      ? ' ' + t('Rangement, meubles et thèmes de l’autre appareil repris.')
      : r.rulesReplaced
        ? ' ' + t('Thèmes, règles et meubles remplacés.')
        : '')
  )
}
