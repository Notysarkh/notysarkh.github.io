import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  isStaleChunkError,
  markUpdatePending,
  recoverIfUpdated,
  reloadIfUpdatePending,
  setNavigationTarget,
  takeReloadTarget,
} from './updates'

describe('isStaleChunkError', () => {
  it('reconnaît un écran introuvable après une mise à jour (Chrome, Safari, Firefox)', () => {
    expect(isStaleChunkError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/A-1.js'))).toBe(true)
    expect(isStaleChunkError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isStaleChunkError(new TypeError('error loading dynamically imported module'))).toBe(true)
  })
  it('ignore les autres erreurs', () => {
    expect(isStaleChunkError(new Error('Réseau indisponible'))).toBe(false)
    expect(isStaleChunkError('autre chose')).toBe(false)
  })
})

describe('nouvelle version pendant une saisie', () => {
  afterEach(() => {
    markUpdatePending(false)
    setNavigationTarget(undefined)
    vi.unstubAllGlobals()
  })
  const stubWindow = () => {
    const reload = vi.fn()
    const store = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    })
    vi.stubGlobal('window', { location: { hash: '#/scan', reload } })
    return reload
  }
  it('ne recharge pas tant qu’on reste sur l’écran', () => {
    const reload = stubWindow()
    expect(reloadIfUpdatePending('/collection')).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })
  it('recharge au changement d’écran, directement sur l’écran demandé', () => {
    const reload = stubWindow()
    markUpdatePending()
    expect(reloadIfUpdatePending('/collection')).toBe(true)
    expect(reload).toHaveBeenCalledOnce()
    expect((window as unknown as { location: { hash: string } }).location.hash).toBe('#/collection')
  })
  it('fichier manquant en ouvrant un écran : recharge sur l’écran demandé, pas sur celui qu’on quitte', () => {
    const reload = stubWindow()
    markUpdatePending()
    setNavigationTarget('/ce-soir')
    expect(recoverIfUpdated()).toBe(true)
    expect(reload).toHaveBeenCalledOnce()
    expect((window as unknown as { location: { hash: string } }).location.hash).toBe('#/ce-soir')
    // Au redémarrage, l'écran demandé est retrouvé une seule fois.
    expect(takeReloadTarget()).toBe('/ce-soir')
    expect(takeReloadTarget()).toBeUndefined()
  })
  it('écran demandé oublié au-delà d’une minute', () => {
    stubWindow()
    markUpdatePending()
    expect(reloadIfUpdatePending('/')).toBe(true)
    expect(takeReloadTarget(Date.now() + 61_000)).toBeUndefined()
  })
})
