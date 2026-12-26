import { describe, expect, it } from 'vitest'
import { pickRandom } from './pickCovers'

const items = Array.from({ length: 50 }, (_, i) => ({ id: `fiche-${i}` }))
const ids = (list: { id: string }[]) => list.map((i) => i.id)
const none = new Set<string>()

describe('pickRandom', () => {
  it('donne le même tirage pour la même graine, même si la liste change d’ordre', () => {
    expect(ids(pickRandom(items, 2, 7, none))).toEqual(ids(pickRandom([...items].reverse(), 2, 7, none)))
  })
  it('évite les fiches vues la fois d’avant', () => {
    let seen = none
    for (let seed = 0; seed < 100; seed++) {
      const now = ids(pickRandom(items, 2, seed, seen))
      expect(now).toHaveLength(2)
      expect(now.some((id) => seen.has(id))).toBe(false)
      seen = new Set(now)
    }
  })
  it('finit par montrer toute la collection', () => {
    const shown = new Set<string>()
    for (let seed = 0; seed < 500; seed++) for (const id of ids(pickRandom(items, 2, seed, none))) shown.add(id)
    expect(shown.size).toBe(50)
  })
  it('remontre les mêmes quand il n’y en a pas d’autres', () => {
    expect(ids(pickRandom(items.slice(0, 1), 2, 3, new Set(['fiche-0'])))).toEqual(['fiche-0'])
  })
})
