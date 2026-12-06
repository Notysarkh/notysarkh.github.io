import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import { collectionStats, type StatsLabels } from './stats'

const now = new Date(2026, 11, 6, 12).getTime()
const cd = (p: Partial<Cd>): Cd =>
  ({
    id: Math.random().toString(36),
    createdAt: now - 100 * 86400000,
    updatedAt: 0,
    title: 't',
    artist: 'a',
    artistSort: 'a',
    genres: [],
    ...p,
  }) as Cd
const labels: StatsLabels = {
  theme: (c) => (c.themeId ? { id: c.themeId, name: c.themeId, color: '#123456' } : { id: 'x', name: 'À classer', color: '#999999' }),
  format: (c) => c.musicFormat ?? 'cd',
  creator: (c) => (c.isCompilation ? undefined : c.artist),
  decade: (d) => `Années ${d}`,
  unknownYear: 'Année inconnue',
  month: (d) => String(d.getMonth() + 1),
  unclassifiedId: 'x',
}

describe('statistiques d’un univers', () => {
  const cds = [
    cd({
      themeId: 'rock',
      artist: 'Muse',
      year: 2001,
      musicFormat: 'vinyle',
      purchase: { price: 10, date: new Date(2026, 11, 2).getTime() },
    }),
    cd({ themeId: 'rock', artist: 'muse', year: 2009, createdAt: now - 86400000 }),
    cd({ themeId: 'jazz', artist: 'Miles', year: 1959, purchase: { price: 5, date: new Date(2025, 11, 20).getTime() } }),
    cd({ artist: 'Various', isCompilation: true, purchase: { price: 2 } }),
  ]
  const s = collectionStats(cds, labels, now)
  it('compte, achats et dépenses', () => {
    expect(s.count).toBe(4)
    expect(s.addedThisMonth).toBe(1)
    expect(s.bought).toBe(3)
    expect(s.spent).toBe(17)
    expect(s.spentThisYear).toBe(10)
  })
  it('thèmes du plus fourni au moins fourni, « à classer » en dernier', () => {
    expect(s.byTheme.map((b) => [b.key, b.n])).toEqual([
      ['rock', 2],
      ['jazz', 1],
      ['x', 1],
    ])
  })
  it('décennies dans l’ordre, année inconnue à la fin', () => {
    expect(s.byDecade.map((b) => b.label)).toEqual(['Années 1950', 'Années 2000', 'Année inconnue'])
  })
  it('artistes regroupés sans tenir compte des majuscules, compilations exclues', () => {
    expect(s.topCreators.map((b) => [b.label, b.n])).toEqual([
      ['Muse', 2],
      ['Miles', 1],
    ])
  })
  it('12 derniers mois : achats du mois en cours et de l’an dernier', () => {
    expect(s.months).toHaveLength(12)
    expect(s.months[11]).toMatchObject({ n: 1, spent: 10 })
    expect(s.months[0]).toMatchObject({ key: '2026-1', n: 0 })
    expect(s.months.reduce((t, m) => t + m.n, 0)).toBe(1)
  })
})
