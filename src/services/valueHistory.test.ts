import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { Cd, ValuePoint } from '../db/types'
import { historyFor, historyForAllMedia, mergeHistory, monthKey, withSnapshot } from './valueHistory'

// Valeur de la collection mois par mois (courbe des Statistiques).

const item = (media: Cd['media'], myValue?: number): Cd => ({ id: `x${Math.random()}`, media, myValue }) as Cd
const point = (month: string, value: number, at = 0, media: ValuePoint['media'] = 'jeu'): ValuePoint => ({
  month,
  media,
  value,
  counted: 1,
  currency: 'EUR',
  at,
})

describe('historique de la valeur', () => {
  const dec = new Date(2026, 11, 6).getTime()

  it('note la valeur du mois par univers (sans les univers sans valeur)', () => {
    expect(monthKey(dec)).toBe('2026-12')
    const h = withSnapshot([], [item('jeu', 10), item('jeu', 5.5), item('jeu'), item(undefined, 3)], dec, 'EUR')
    expect(h).toEqual([
      { month: '2026-12', media: 'cd', value: 3, counted: 1, currency: 'EUR', at: dec },
      { month: '2026-12', media: 'jeu', value: 15.5, counted: 2, currency: 'EUR', at: dec },
    ])
  })

  it('rien de changé : même tableau (rien à enregistrer) ; sinon le relevé du mois est remplacé', () => {
    const h = [point('2026-11', 8), { ...point('2026-12', 10), counted: 1 }]
    expect(withSnapshot(h, [item('jeu', 10)], dec, 'EUR')).toBe(h)
    const next = withSnapshot(h, [item('jeu', 10), item('jeu', 4)], dec, 'EUR')
    expect(next.filter((p) => p.media === 'jeu').map((p) => [p.month, p.value])).toEqual([
      ['2026-11', 8],
      ['2026-12', 14],
    ])
  })

  it('fusion de deux appareils : un relevé par mois et par univers, le plus récent', () => {
    const merged = mergeHistory([point('2026-11', 8, 1), point('2026-12', 10, 5)], [point('2026-12', 12, 9), point('2026-10', 3, 1)])
    expect(merged.map((p) => [p.month, p.value])).toEqual([
      ['2026-10', 3],
      ['2026-11', 8],
      ['2026-12', 12],
    ])
  })

  it('courbe d’un univers : sa monnaie seulement, les derniers mois', () => {
    const h = [point('2026-10', 1), { ...point('2026-11', 2), currency: 'USD' }, point('2026-12', 3), point('2026-12', 9, 0, 'cd')]
    expect(historyFor(h, 'jeu', 'EUR').map((p) => p.value)).toEqual([1, 3])
    expect(historyFor(h, 'jeu', 'EUR', 1).map((p) => p.value)).toEqual([3])
  })

  it('additionne les univers pour la courbe de toute la collection (dernière valeur connue si un mois manque)', () => {
    const h = [
      point('2026-10', 10, 1, 'jeu'),
      point('2026-10', 5, 1, 'cd'),
      point('2026-11', 12, 2, 'jeu'),
      { ...point('2026-11', 99), currency: 'USD' },
    ]
    expect(historyForAllMedia(h, 'EUR').map((p) => [p.month, p.value])).toEqual([
      ['2026-10', 15],
      ['2026-11', 17],
    ])
  })
})
