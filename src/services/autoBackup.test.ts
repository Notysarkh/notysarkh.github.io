import { describe, expect, it, vi } from 'vitest'
import { contentOf, hashText, MIN_INTERVAL_MS, providerLabel, shouldWrite, whenSettled, withoutPhotos } from './autoBackup'
import { countKept } from './coverCache'

describe('sauvegarde auto', () => {
  const base = { hash: 'b', lastHash: 'a', lastAt: 0, now: MIN_INTERVAL_MS * 10 }

  it('n’écrit rien si la collection n’a pas changé (sauf « Sauvegarder maintenant »)', () => {
    expect(shouldWrite({ ...base, trigger: 'timer', lastHash: 'b' })).toBe(false)
    expect(shouldWrite({ ...base, trigger: 'pause', lastHash: 'b' })).toBe(false)
    expect(shouldWrite({ ...base, trigger: 'manual', lastHash: 'b' })).toBe(true)
  })

  it('au plus une fois par heure, sauf en quittant l’appli', () => {
    const recent = { ...base, lastAt: base.now - 60_000 }
    expect(shouldWrite({ ...recent, trigger: 'timer' })).toBe(false)
    expect(shouldWrite({ ...recent, trigger: 'start' })).toBe(false)
    expect(shouldWrite({ ...recent, trigger: 'pause' })).toBe(true)
    expect(shouldWrite({ ...recent, trigger: 'settled' })).toBe(true)
    expect(shouldWrite({ ...base, trigger: 'timer' })).toBe(true)
  })

  it('iPhone : une seule sauvegarde, une fois les modifications finies', () => {
    vi.useFakeTimers()
    const run = vi.fn()
    const change = whenSettled(run, 30_000)
    change()
    vi.advanceTimersByTime(20_000)
    change()
    vi.advanceTimersByTime(29_000)
    expect(run).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1_000)
    expect(run).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('la date d’export ne compte pas comme un changement', () => {
    const a = '{"format":"trieur-cd","version":1,"exportedAt":"2026-12-19T10:00:00.000Z","cds":[]}'
    const b = a.replace('10:00', '11:00')
    expect(hashText(contentOf(a))).toBe(hashText(contentOf(b)))
    expect(hashText(contentOf(a))).not.toBe(hashText(contentOf(a.replace('[]', '[{}]'))))
  })

  it('reconnaît Google Drive et le stockage du téléphone', () => {
    expect(providerLabel('com.google.android.apps.docs.storage')).toBe('Drive')
    expect(providerLabel('com.android.externalstorage.documents')).toBe('Téléphone')
    expect(providerLabel('icloud')).toBe('iCloud Drive')
    expect(providerLabel('iphone')).toBe('iPhone')
    expect(providerLabel('ipad')).toBe('iPad')
    expect(providerLabel('com.example.inconnu')).toBe('')
  })

  it('retire les photos prises soi-même si la copie est trop lourde', () => {
    const text = JSON.stringify({ format: 'trieur-cd', cds: [{ id: '1', title: 'A', coverPhoto: 'data:image/jpeg;base64,xx' }] })
    expect(JSON.parse(withoutPhotos(text)).cds[0]).toEqual({ id: '1', title: 'A' })
  })
})

describe('pochettes gardées', () => {
  it('compte les photos et les pochettes gardées, pas les fiches sans pochette', () => {
    const kept = new Set(['https://img/2b'])
    const cds = [
      { coverUrls: [], coverPhoto: 'data:x' },
      { coverUrls: ['https://img/1'] },
      { coverUrls: ['https://img/2a', 'https://img/2b'] },
      { coverUrls: [] },
    ]
    expect(countKept(cds, kept)).toEqual({ kept: 2, total: 3 })
  })
})
