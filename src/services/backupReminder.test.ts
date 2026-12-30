import { describe, expect, it } from 'vitest'
import { backupDue, backupStatus, daysSince, snoozeUntil } from './backupReminder'

const DAY = 86_400_000
const now = Date.UTC(2026, 11, 6)
const base = { count: 50, lastBackupAt: 0, watchSince: now - 20 * DAY, snoozedUntil: 0 }

describe('rappel de sauvegarde', () => {
  it('rappelle après 30 jours sans sauvegarde', () => {
    expect(backupDue({ ...base, lastBackupAt: now - 29 * DAY }, now)).toBe(false)
    expect(backupDue({ ...base, lastBackupAt: now - 30 * DAY }, now)).toBe(true)
  })
  it('jamais sauvegardé : 14 jours après la mise en place du rappel', () => {
    expect(backupDue({ ...base, watchSince: now - 13 * DAY }, now)).toBe(false)
    expect(backupDue({ ...base, watchSince: now - 14 * DAY }, now)).toBe(true)
    expect(backupDue({ ...base, watchSince: 0 }, now)).toBe(false)
  })
  it('se tait pour une petite collection', () => {
    expect(backupDue({ ...base, count: 9 }, now)).toBe(false)
  })
  it('« Plus tard » repousse de 7 jours', () => {
    const until = snoozeUntil(now)
    expect(backupDue({ ...base, snoozedUntil: until }, now + 6 * DAY)).toBe(false)
    expect(backupDue({ ...base, snoozedUntil: until }, now + 7 * DAY)).toBe(true)
  })
  it('compte les jours écoulés', () => {
    expect(daysSince(now - 45 * DAY - 1000, now)).toBe(45)
  })
})

describe('état de la sauvegarde (titre des Réglages)', () => {
  const none = { auto: false, autoBackupAt: 0, autoBackupError: '', backupHeld: 0, lastBackupAt: 0 }
  const auto = { ...none, auto: true, autoBackupAt: now - 90 * DAY, lastBackupAt: now - 90 * DAY }

  it('à la main : jamais faite, faite, puis ancienne au bout de 30 jours', () => {
    expect(backupStatus(none, now)).toBe('jamais')
    expect(backupStatus({ ...none, lastBackupAt: now - 29 * DAY }, now)).toBe('ok')
    expect(backupStatus({ ...none, lastBackupAt: now - 30 * DAY }, now)).toBe('ancienne')
  })
  it('auto : une collection qui ne change pas reste sauvegardée, même longtemps', () => {
    expect(backupStatus(auto, now)).toBe('ok')
    expect(backupStatus({ ...auto, auto: false }, now)).toBe('ancienne')
  })
  it('auto en erreur ou en attente : jamais « ok », même avec une sauvegarde du jour', () => {
    expect(backupStatus({ ...auto, lastBackupAt: now, autoBackupError: 'io' }, now)).toBe('erreur')
    expect(backupStatus({ ...auto, lastBackupAt: now, backupHeld: 20 }, now)).toBe('attente')
  })
})
