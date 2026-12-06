import { describe, expect, it } from 'vitest'
import { isStaleChunkError } from './updates'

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
