import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import { shareLists, shareText, tradeLine, wishLine } from './shareLists'
import type { Wish } from './wishlist'

// Listes à partager : ce que je cherche, ce que j'échange ou vends.

const cd = (extra: Partial<Cd>): Cd =>
  ({
    id: `c${Math.random()}`,
    artist: 'The Beatles',
    artistSort: 'Beatles, The',
    title: 'Abbey Road',
    genres: [],
    styles: [],
    format: 'standard',
    discCount: 1,
    thicknessMm: 10.4,
    coverUrls: [],
    isCompilation: false,
    status: 'identifie',
    confidence: 95,
    confidenceReasons: [],
    source: 'manuel',
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  }) as Cd
const wish = (extra: Partial<Wish>): Wish => ({ id: 'w', media: 'cd', title: 'Abbey Road', addedAt: 0, updatedAt: 0, ...extra })

describe('listes à partager', () => {
  it('lignes : envie avec console et prix max, jeu avec état et région', () => {
    expect(wishLine(wish({ media: 'jeu', title: 'Zelda', platform: 'gb', maxPrice: 15 }))).toMatch(/^Zelda \(Game Boy\) · 15.*max$/)
    expect(tradeLine(cd({ media: 'jeu', title: 'Mario Kart 64', platform: 'n64', condition: 'cib', region: 'pal' }))).toBe(
      'Mario Kart 64 (Nintendo 64, complet · PAL)',
    )
  })

  it('seulement les objets cochés « à échanger » et les envies actives, regroupés par univers', () => {
    const lists = shareLists(
      [
        cd({ title: 'Help!', forTrade: true }),
        cd({ title: 'Revolver' }),
        cd({ media: 'jeu', title: 'Tetris', platform: 'gb', forTrade: true }),
      ],
      [wish({ title: 'Let It Be' }), wish({ id: 'x', title: 'Retirée', removedAt: 1 })],
    )
    expect(lists.wanted.flatMap((g) => g.lines)).toEqual(['Let It Be'])
    expect(lists.trade.map((g) => g.media)).toEqual(['cd', 'jeu'])
    expect(lists.trade.flatMap((g) => g.lines).join('|')).toContain('Help!')
    expect(lists.trade.flatMap((g) => g.lines).join('|')).not.toContain('Revolver')

    const text = shareText(lists, new Date(2026, 11, 6).getTime())
    expect(text).toContain('Je cherche (1)')
    expect(text).toContain('- Let It Be')
    expect(text).toMatch(/J.échange ou je vends \(2\)/)
  })

  it('rien à partager : seulement le titre', () => {
    expect(shareText({ wanted: [], trade: [] }).split('\n')).toHaveLength(1)
  })
})
