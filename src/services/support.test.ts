import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isPlayApp, rememberPlayApp, showSupport } from './support'

// sessionStorage minimal (les tests tournent hors navigateur).
beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) })
})
afterEach(() => vi.unstubAllGlobals())

describe('bouton « Offrir un café »', () => {
  it('reconnaît l’appli Google Play à son adresse de démarrage', () => {
    expect(isPlayApp('?source=play')).toBe(true)
    expect(isPlayApp('')).toBe(false)
  })
  it('se souvient de l’appli Play après une navigation (adresse sans ?source=play)', () => {
    rememberPlayApp('', 'android-app://io.github.notysarkh.mediamwa/')
    expect(isPlayApp('')).toBe(true)
  })
  it('ne retient rien pour le site ouvert dans Chrome', () => {
    rememberPlayApp('', 'https://www.google.com/')
    expect(isPlayApp('')).toBe(false)
  })
  it('reste caché tant qu’aucune page de dons n’est renseignée', () => {
    vi.stubGlobal('window', { location: { search: '' } })
    expect(showSupport('')).toBe(false)
    expect(showSupport('https://ko-fi.com/exemple')).toBe(true)
  })
})
