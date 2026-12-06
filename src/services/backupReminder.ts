// Rappel de sauvegarde : la collection n'existe que sur l'appareil. Si le téléphone est perdu ou réinitialisé,
// seule une sauvegarde exportée permet de la retrouver. L'appli le rappelle de temps en temps.

const DAY = 86_400_000
/** Rappel quand la dernière sauvegarde a plus de 30 jours. */
export const REMIND_AFTER_DAYS = 30
/** Jamais sauvegardé : premier rappel 14 jours après la mise en place du rappel (ou l'installation). */
export const FIRST_REMIND_DAYS = 14
/** « Plus tard » : on n'en reparle pas avant 7 jours. */
export const SNOOZE_DAYS = 7
/** En dessous de 10 objets, rien d'important à perdre : pas de rappel. */
export const MIN_ITEMS = 10

export interface BackupState {
  count: number
  /** Dernière sauvegarde exportée depuis cet appareil (0 = jamais). */
  lastBackupAt: number
  /** Date de mise en place du rappel sur cet appareil (0 = pas encore). */
  watchSince: number
  /** « Plus tard » : pas de rappel avant cette date. */
  snoozedUntil: number
}

/** Faut-il rappeler de sauvegarder ? */
export function backupDue(s: BackupState, now = Date.now()): boolean {
  if (s.count < MIN_ITEMS || now < s.snoozedUntil) return false
  if (s.lastBackupAt) return now - s.lastBackupAt >= REMIND_AFTER_DAYS * DAY
  return !!s.watchSince && now - s.watchSince >= FIRST_REMIND_DAYS * DAY
}

/** Nombre de jours entiers depuis la dernière sauvegarde. */
export function daysSince(at: number, now = Date.now()): number {
  return Math.max(0, Math.floor((now - at) / DAY))
}

export function snoozeUntil(now = Date.now()): number {
  return now + SNOOZE_DAYS * DAY
}
