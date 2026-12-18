import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installLater, installPostponed, isAppleMobile } from './install'

// Tests sous Node : un petit localStorage en mémoire.
beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('installation', () => {
  it('reconnaît iPhone et iPad (même un iPad qui se présente comme un Mac)', () => {
    expect(isAppleMobile('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)', 5)).toBe(true)
    expect(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true)
    expect(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false)
    expect(isAppleMobile('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 5)).toBe(false)
  })
  it('« Plus tard » : plus d’invitation pendant 30 jours', () => {
    expect(installPostponed(Date.now(), false)).toBe(false)
    installLater()
    expect(installPostponed(Date.now(), false)).toBe(true)
    expect(installPostponed(Date.now() + 31 * 24 * 3600 * 1000, false)).toBe(false)
  })
  it('« Plus tard » sur iPhone : seulement 5 jours (Safari efface après 7 jours sans visite)', () => {
    installLater()
    expect(installPostponed(Date.now() + 4 * 24 * 3600 * 1000, true)).toBe(true)
    expect(installPostponed(Date.now() + 6 * 24 * 3600 * 1000, true)).toBe(false)
  })
})
