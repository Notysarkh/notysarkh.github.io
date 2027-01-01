import { describe, expect, it } from 'vitest'
import type { Candidate, CdDraft } from '../db/types'
import { seriesIn } from './seriesSearch'

const c = (key: string, d: Partial<CdDraft>) =>
  ({
    key,
    draft: { media: 'livre', title: key, artist: 'Ann Autrice', artistSort: 'Autrice, Ann', series: 'TEST Saga', ...d },
  }) as Candidate

describe('série entière dans des résultats', () => {
  it('un résultat par tome, dans l’ordre, l’édition avec code-barres d’abord', () => {
    const [s, ...others] = seriesIn([
      c('t2', { volume: 2 }),
      c('t1', { volume: 1 }),
      c('t1-code', { volume: 1, barcode: '9782070360024' }),
      c('sans numéro', {}),
    ])
    expect(others).toEqual([])
    expect(s.volumes.map((v) => v.key)).toEqual(['t1-code', 't2'])
  })
  it('même nom de série, autre auteur : deux séries ; un seul tome : pas de série', () => {
    const comics = { artist: 'Bob Dessin', artistSort: 'Dessin, Bob' }
    const found = seriesIn([c('r1', { volume: 1 }), c('r2', { volume: 2 }), c('b1', { ...comics, volume: 1 })])
    expect(found.map((s) => s.creator)).toEqual(['Ann Autrice'])
  })
})
