import { describe, expect, it } from 'vitest'
import { backupDue, daysSince, snoozeUntil } from './backupReminder'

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
