import { db } from '../db/database'
import { t } from '../i18n'
import type { Cd } from '../db/types'
import { universesByCount, mediaOf, type MediaKind } from '../lib/media'
import { buildBackup, importBackup, type ImportReport } from './backup'
import { isHouseholdText, lastArranged } from './household'
import { saveSetting, settings, type Settings } from './settings'

// Passage de l'ancienne appli Play (TWA, collection gardée dans Chrome) à l'appli Android native (2.0).
// L'appli native a son propre stockage : au premier lancement, elle ouvre Chrome sur #/transfert ; cette page
// envoie toute la collection (comme une sauvegarde) par « Partager > MediaMwa ». Rien ne passe par un serveur.
// Les clés ne voyagent jamais : le fichier dit seulement LESQUELLES étaient remplies, pour les faire retaper.

/** Les clés et jetons personnels (Réglages), dans l'ordre d'affichage. */
const KEY_SETTINGS = ['anthropicKey', 'discogsToken', 'tmdbKey', 'rawgKey', 'omdbKey', 'googleBooksKey', 'steamKey'] as const
export type KeySetting = (typeof KEY_SETTINGS)[number]

/** Nom affiché d'une clé (écran « Il reste à retaper tes clés »). */
export function keyLabel(k: KeySetting): string {
  const labels: Record<KeySetting, string> = {
    anthropicKey: t('Clé Claude (Anthropic)'),
    discogsToken: t('Jeton Discogs'),
    tmdbKey: t('Clé TMDB'),
    rawgKey: t('Clé RAWG'),
    omdbKey: t('Clé OMDb'),
    googleBooksKey: t('Clé Google Books'),
    steamKey: t('Clé Steam'),
  }
  return labels[k]
}

/** Nom du fichier de transfert : en .txt, le seul type que le menu « Partager » de Chrome accepte ici. */
export function transferFileName(now = Date.now()): string {
  return `transfert-mediamwa-${new Date(now).toISOString().slice(0, 10)}.txt`
}

/** Les clés remplies sur cet appareil (leurs noms seulement, jamais leur valeur). */
export function filledKeys(s: Pick<Settings, KeySetting> = settings): KeySetting[] {
  return KEY_SETTINGS.filter((k) => !!s[k]?.trim())
}

/** Le fichier à envoyer à l'appli native : une sauvegarde complète, plus la liste des clés à retaper. */
export async function buildTransferFile(now = Date.now()): Promise<File> {
  const backup = JSON.parse(await (await buildBackup()).text()) as Record<string, unknown>
  backup.keysToRetype = filledKeys()
  return new File([JSON.stringify(backup)], transferFileName(now), { type: 'text/plain' })
}

export interface TransferSummary {
  total: number
  perMedia: { media: MediaKind; count: number }[]
  wishes: number
  /** Un rangement ou un classement a été appliqué (meubles et emplacements suivent). */
  arranged: boolean
  keys: KeySetting[]
  exportedAt?: string
}

/** Ce que contient un fichier reçu (sauvegarde, envoi au foyer ou transfert), pour le montrer avant d'importer. */
export function summarizeTransfer(text: string): TransferSummary {
  if (!isHouseholdText(text)) throw new Error("Ce fichier n'est pas une sauvegarde de MediaMwa (ou du Trieur à CD).")
  const data = JSON.parse(text) as {
    cds: Cd[]
    wishlist?: unknown[]
    keysToRetype?: unknown
    exportedAt?: string
  }
  const counts = new Map<MediaKind, number>()
  for (const cd of data.cds) if (cd?.id) counts.set(mediaOf(cd), (counts.get(mediaOf(cd)) ?? 0) + 1)
  const keys = Array.isArray(data.keysToRetype) ? KEY_SETTINGS.filter((k) => (data.keysToRetype as unknown[]).includes(k)) : []
  return {
    total: [...counts.values()].reduce((a, b) => a + b, 0),
    perMedia: universesByCount(data.cds.filter(Boolean))
      .map((m) => ({ media: m.id, count: counts.get(m.id) ?? 0 }))
      .filter((m) => m.count > 0),
    wishes: Array.isArray(data.wishlist) ? data.wishlist.length : 0,
    arranged: lastArranged(data as Parameters<typeof lastArranged>[0]) > 0,
    keys,
    exportedAt: data.exportedAt,
  }
}

/** Importe la collection transférée (après « Valider ») : meubles, thèmes et rangement compris. */
export async function importTransfer(text: string): Promise<ImportReport> {
  // (restauration : les objets supprimés ici depuis cette sauvegarde reviennent aussi)
  const report = await importBackup(new File([text], 'transfert.txt'), true, true)
  await saveSetting('nativeWelcomeDone', true)
  return report
}

/**
 * Faut-il ouvrir « Récupère ta collection » au démarrage de l'appli native ? Seulement si la sauvegarde du téléphone
 * contient des objets (`saved`) : un nouvel utilisateur arrive sur l'accueil (31/12/2026).
 */
export async function needsNativeWelcome(saved: number): Promise<boolean> {
  if (settings.nativeWelcomeDone) return false
  if ((await db.cds.count()) > 0) {
    await saveSetting('nativeWelcomeDone', true)
    return false
  }
  return saved > 0
}
