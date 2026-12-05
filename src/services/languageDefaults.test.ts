import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { defaultNameIn } from './languageDefaults'

// Changer de langue renomme seulement ce qui porte encore son nom par défaut.

describe('noms par défaut selon la langue', () => {
  it('thèmes et meubles par défaut : traduits dans les deux sens', () => {
    expect(defaultNameIn('Musique française', 'en')).toBe('French music')
    expect(defaultNameIn('French music', 'fr')).toBe('Musique française')
    expect(defaultNameIn('Meuble CD', 'en')).toBe('CD unit')
    expect(defaultNameIn('Autres consoles', 'en')).toBe('Other consoles')
  })

  it('un nom choisi par toi ne change jamais', () => {
    expect(defaultNameIn('Mes vinyles du grenier', 'en')).toBe('Mes vinyles du grenier')
    expect(defaultNameIn('Rock', 'en')).toBe('Rock')
    expect(defaultNameIn('Billy', 'fr')).toBe('Billy')
  })
})
