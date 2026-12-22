import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'

const universe = vi.hoisted(() => ({ media: 'cd' }))
vi.mock('./settings', () => ({
  currentMedia: () => universe.media,
  saveSetting: (_key: string, value: string) => (universe.media = value),
}))

/** Un écran ouvert avec un filtre et une recherche, comme dans un `setup`. */
type State = typeof import('./screenState')
function openScreen(s: State) {
  const scope = effectScope()
  const refs = scope.run(() => ({ filter: s.kept('filter', ref('tous')), search: s.kept('search', ref('')) }))!
  return { ...refs, close: () => scope.stop() }
}

describe('screenState', () => {
  let s: State
  beforeEach(async () => {
    vi.resetModules()
    universe.media = 'cd'
    s = await import('./screenState')
  })

  it('rend les filtres avec le bouton Retour', () => {
    s.enterScreen(1, '/collection', '/collection', false)
    const list = openScreen(s)
    list.filter.value = 'pretes'
    list.search.value = 'miles'
    s.enterScreen(2, '/cd/a', '/cd/a', false)
    list.close()
    s.enterScreen(1, '/collection', '/collection', true)
    const again = openScreen(s)
    expect(again.filter.value).toBe('pretes')
    expect(again.search.value).toBe('miles')
  })

  it('repart à zéro quand on revient par un onglet, sans toucher à ce que Retour retrouvera', () => {
    s.enterScreen(1, '/collection', '/collection', false)
    const list = openScreen(s)
    list.filter.value = 'pretes'
    s.enterScreen(2, '/', '/', false)
    list.close()
    s.enterScreen(3, '/collection', '/collection', false)
    const fresh = openScreen(s)
    expect(fresh.filter.value).toBe('tous')
    s.enterScreen(1, '/collection', '/collection', true)
    fresh.close()
    expect(openScreen(s).filter.value).toBe('pretes')
  })

  it('oublie les étapes remplacées par une nouvelle', () => {
    s.enterScreen(1, '/', '/', false)
    s.enterScreen(2, '/collection', '/collection', false)
    const list = openScreen(s)
    list.filter.value = 'pretes'
    s.enterScreen(1, '/', '/', true)
    list.close()
    s.enterScreen(2, '/collection', '/collection', false)
    expect(openScreen(s).filter.value).toBe('tous')
  })

  it('garde l’écran en place quand seule la fin de l’adresse change', () => {
    s.enterScreen(1, '/partage', '/partage?recu=1', false)
    const key = s.screenKey.value
    s.enterScreen(1, '/partage', '/partage', false)
    expect(s.screenKey.value).toBe(key)
  })

  it('retrouve l’univers de l’écran quitté', () => {
    s.enterScreen(1, '/collection', '/collection', false)
    s.enterScreen(2, '/', '/', false)
    universe.media = 'livre'
    s.enterScreen(3, '/collection', '/collection', false)
    s.enterScreen(1, '/collection', '/collection', true)
    expect(universe.media).toBe('cd')
  })

  it('sait reculer jusqu’à la liste d’où vient une fiche, et seulement elle', () => {
    s.enterScreen(1, '/collection', '/collection?q=miles', false)
    s.enterScreen(2, '/cd/a', '/cd/a', false)
    expect(s.stepsBackTo('/collection')).toBe(-1)
    s.enterScreen(3, '/ajouter', '/ajouter?cd=a', false)
    s.enterScreen(4, '/cd/a', '/cd/a', false)
    expect(s.stepsBackTo('/collection')).toBeUndefined()
    expect(s.stepsBackTo('/collection', s.isItemScreen)).toBe(-3)
    s.enterScreen(5, '/prets', '/prets', false)
    s.enterScreen(6, '/cd/b', '/cd/b', false)
    expect(s.stepsBackTo('/collection', s.isItemScreen)).toBeUndefined()
  })
})
