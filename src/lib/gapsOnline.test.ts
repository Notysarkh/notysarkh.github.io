import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import {
  albumsOfArtist,
  artistsToCheck,
  gameSeriesQuery,
  onlineGapForItem,
  onlineGaps,
  pickSeries,
  readMembers,
  readTotals,
  sameTitle,
  sparqlString,
  studioAlbums,
  titleVariants,
  totalsQuery,
  type OnlineList,
  wishFromEntry,
} from './gapsOnline'

// À compléter, recherche en ligne (lot F) : tout ce qui se passe sans réseau.

let n = 0
const item = (extra: Partial<Cd>): Cd =>
  ({
    id: `g${++n}`,
    artist: 'Nintendo',
    artistSort: 'Nintendo',
    title: 'T',
    genres: [],
    styles: [],
    format: 'autre',
    discCount: 1,
    thicknessMm: 10,
    coverUrls: [],
    isCompilation: false,
    status: 'identifie',
    confidence: 90,
    confidenceReasons: [],
    source: 'manuel',
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  }) as Cd

const v = (value: string) => ({ value })
const wd = (q: string) => v(`http://www.wikidata.org/entity/${q}`)

describe('requêtes', () => {
  it('protège les guillemets du texte inséré', () => {
    expect(sparqlString('Le "grand" \\ jeu')).toBe('"Le \\"grand\\" \\\\ jeu"')
    expect(totalsQuery(['Thorgal'])).toContain('"Thorgal"@fr "Thorgal"@en')
  })
  it('essaie les deux façons d’écrire les deux-points', () => {
    expect(titleVariants('Zelda : Ocarina')).toEqual(['Zelda : Ocarina', 'Zelda: Ocarina'])
    expect(titleVariants('Zelda: Ocarina')).toContain('Zelda : Ocarina')
    expect(gameSeriesQuery(['Spyro'])).toContain('"Spyro"@en "Spyro"@fr')
  })
})

describe('totaux de tomes', () => {
  const row = (name: string, s: string, total: number, count: number) => ({
    name: v(name),
    s: wd(s),
    total: v(String(total)),
    n: v(String(count)),
  })
  it('garde un total quand une seule série porte ce nom', () => {
    const totals = readTotals([row('Thorgal', 'Q1', 41, 41), row('Thorgal', 'Q1', 41, 41), row('Blacksad', 'Q2', 7, 7)])
    expect(totals.get('thorgal')).toBe(41)
    expect(totals.get('blacksad')).toBe(7)
  })
  it('ne donne rien si plusieurs séries ont ce nom, ou trop peu de tomes', () => {
    const totals = readTotals([row('One Piece', 'Q1', 112, 113), row('One Piece', 'Q2', 22, 42), row('Petit', 'Q3', 2, 2)])
    expect(totals.size).toBe(0)
  })
})

describe('séries de jeux', () => {
  const z = { s: wd('Q12393'), sEn: v('The Legend of Zelda') }
  const rows = [
    { ...z, g: wd('Q1'), gEn: v('Ocarina of Time'), date: v('1998-11-21T00:00:00Z'), plats: v('Nintendo 64|Nintendo GameCube') },
    { ...z, g: wd('Q2'), gFr: v('Majora’s Mask'), gEn: v('Majora’s Mask'), date: v('2000-04-27T00:00:00Z'), plats: v('Nintendo 64') },
    {
      ...z,
      g: wd('Q3'),
      gEn: v('Tears of the Kingdom'),
      gFr: v('Les Larmes du Royaume'),
      date: v('2023-05-12T00:00:00Z'),
      plats: v('Nintendo Switch'),
    },
    { ...z, g: wd('Q4'), gEn: v('Zelda’s Adventure'), date: v('1994-01-01T00:00:00Z'), plats: v('Philips CD-i') },
    // Doublon Wikidata (même nom) et jeu sans nom : réunis / écarté ; série sans nom : écartée.
    { ...z, g: wd('Q5'), gEn: v('Ocarina of Time'), date: v('1997-01-01T00:00:00Z') },
    { ...z, g: wd('Q6') },
    { ...z, g: wd('Q10'), gEn: v('Spirit Tracks'), date: v('2009-12-07T00:00:00Z'), plats: v('Wii U') },
    { ...z, g: wd('Q11'), gEn: v('BS Zelda'), date: v('1995-01-01T00:00:00Z'), plats: v('Satellaview') },
    { ...z, g: wd('Q12'), gEn: v('Futur'), date: v('2999-01-01T00:00:00Z'), plats: v('Nintendo Switch') },
    { ...z, g: wd('Q13'), gEn: v('Sans console'), date: v('2005-01-01T00:00:00Z') },
    { s: wd('Q9'), g: wd('Q7'), gEn: v('X') },
    { s: wd('Q9'), g: wd('Q8'), gEn: v('Y') },
  ]
  it('regroupe les jeux par série, sans doublon', () => {
    const [zelda, ...rest] = readMembers(rows)
    expect(rest).toEqual([])
    expect(zelda.key).toBe('jeu:Q12393')
    expect(zelda.entries.map((e) => e.title)).toEqual([
      'Zelda’s Adventure',
      'BS Zelda',
      'Ocarina of Time',
      'Majora’s Mask',
      'Sans console',
      'Spirit Tracks',
      'Les Larmes du Royaume',
    ])
    expect(zelda.entries[6].alt).toEqual(['Tears of the Kingdom'])
    expect(zelda.entries[1].platforms).toEqual(['autre'])
    expect(readMembers(rows, 'en')[0].entries[6].title).toBe('Tears of the Kingdom')
    const oot = zelda.entries[2]
    expect(oot.year).toBe(1997)
    expect(oot.platforms).toEqual(['n64', 'gc'])
  })

  it('compte ce que tu as, seulement sur tes consoles, sans les titres écartés', () => {
    const lists = readMembers(rows)
    const all = [item({ media: 'jeu', title: 'Ocarina of Time', platform: 'n64' })]
    const [g] = onlineGaps(all, { lists }, [], ['switch'])
    expect(g.owned).toBe(1)
    // CD-i (Philips) et Satellaview (inconnue) écartés ; Wii U gardée (Nintendo, comme tes consoles) mais après les tiennes ;
    // un jeu sans console connue est gardé.
    expect(g.missing.map((e) => e.title)).toEqual(['Majora’s Mask', 'Les Larmes du Royaume', 'Sans console', 'Spirit Tracks'])
    expect(g.total).toBe(5)
    const [h] = onlineGaps(all, { lists }, ['jeu:Q12393/Q2'], ['switch'])
    expect(h.missing.map((e) => e.title)).toEqual(['Les Larmes du Royaume', 'Sans console', 'Spirit Tracks'])
  })

  it('ne montre pas une série dont tu n’as aucun jeu', () => {
    expect(onlineGaps([item({ media: 'jeu', title: 'Halo' })], { lists: readMembers(rows) }, [], [])).toEqual([])
  })

  it('choisit, pour un jeu de plusieurs séries, celle où tu en as le plus', () => {
    const list = (key: string, titles: string[]): OnlineList => ({
      key,
      media: 'jeu',
      name: key,
      entries: titles.map((title, i) => ({ id: `${key}${i}`, title })),
    })
    const ff = list('jeu:FF', ['Final Fantasy VII', 'Final Fantasy VIII', 'Final Fantasy X', 'Final Fantasy XII'])
    const ffx = list('jeu:FFX', ['Final Fantasy X', 'Final Fantasy X-2'])
    const one = [item({ media: 'jeu', title: 'Final Fantasy X' })]
    expect(pickSeries([ff, ffx], one).map((l) => l.key)).toEqual(['jeu:FFX'])
    const three = [...one, item({ media: 'jeu', title: 'Final Fantasy VII' }), item({ media: 'jeu', title: 'Final Fantasy VIII' })]
    expect(pickSeries([ff, ffx], three).map((l) => l.key)).toEqual(['jeu:FF'])
  })
})

describe('discographies', () => {
  it('garde les albums studio déjà sortis, un par titre', () => {
    const albums = studioAlbums(
      [
        { id: 'a', title: 'Once', 'first-release-date': '2004-06-07', 'primary-type': 'Album' },
        { id: 'b', title: 'Live at Wacken', 'first-release-date': '2013-01-01', 'primary-type': 'Album', 'secondary-types': ['Live'] },
        { id: 'c', title: 'Angels Fall First', 'first-release-date': '1997-11-01', 'primary-type': 'Album' },
        { id: 'd', title: 'Sans date', 'primary-type': 'Album' },
        { id: 'e', title: 'Futur', 'first-release-date': '2099-01-01', 'primary-type': 'Album' },
        { id: 'f', title: 'Once (Remastered)', 'first-release-date': '2014-01-01', 'primary-type': 'Album' },
      ],
      new Date('2026-12-19'),
    )
    expect(albums.map((a) => `${a.title} ${a.year}`)).toEqual(['Angels Fall First 1997', 'Once 2004'])
  })

  it('ne garde, d’une recherche par nom, que les albums de cet artiste seul', () => {
    const credit = (id: string, name: string) => [{ name, artist: { id, name } }]
    const { artistId, albums } = albumsOfArtist(
      [
        { id: 'a', title: 'Once', 'artist-credit': credit('nw', 'Nightwish') },
        { id: 'b', title: 'Oceanborn', 'artist-credit': credit('nw', 'Nightwish') },
        { id: 'c', title: 'Homonyme', 'artist-credit': credit('autre', 'Nightwish') },
        { id: 'd', title: 'Tribute', 'artist-credit': credit('x', 'Tribute to Nightwish') },
        { id: 'e', title: 'Duo', 'artist-credit': [...credit('nw', 'Nightwish'), ...credit('y', 'Autre')] },
      ],
      'NIGHTWISH',
    )
    expect(artistId).toBe('nw')
    expect(albums.map((a) => a.id)).toEqual(['a', 'b'])
  })

  it('vérifie les artistes dont tu as au moins 2 albums', () => {
    const all = [
      item({ artist: 'Nightwish', title: 'Once' }),
      item({ artist: 'NIGHTWISH', title: 'Oceanborn' }),
      item({ artist: 'Epica', title: 'Design Your Universe' }),
      item({ artist: 'Epica', title: 'Design your universe' }),
      item({ artist: 'Divers', title: 'Hits 1' }),
      item({ artist: 'Divers', title: 'Hits 2' }),
      item({ media: 'livre', artist: 'Hergé', title: 'A' }),
      item({ media: 'livre', artist: 'Hergé', title: 'B' }),
    ]
    expect(artistsToCheck(all).map((a) => a.name)).toEqual(['Nightwish'])
  })

  it('reconnaît un album par son identifiant MusicBrainz ou son titre, et le signale en brocante', () => {
    const lists: OnlineList[] = [
      {
        key: 'cd:nw',
        media: 'cd',
        name: 'Nightwish',
        entries: [
          { id: 'rg1', title: 'Angels Fall First', year: 1997 },
          { id: 'rg2', title: 'Oceanborn', year: 1998 },
          { id: 'rg3', title: 'Once', year: 2004 },
        ],
      },
    ]
    const all = [
      item({ artist: 'Nightwish', title: 'Océanborn (édition)', mbReleaseGroupId: 'rg2' }),
      item({ artist: 'Nightwish', title: 'ONCE' }),
    ]
    const gaps = onlineGaps(all, { lists }, [], [])
    expect(gaps[0]).toMatchObject({ owned: 2, total: 3, name: 'Nightwish' })
    expect(gaps[0].missing.map((e) => e.title)).toEqual(['Angels Fall First'])
    expect(onlineGapForItem(gaps, { title: 'Angels Fall First', artist: 'Nightwish' }, 'cd')).toEqual({ name: 'Nightwish', media: 'cd' })
    expect(onlineGapForItem(gaps, { title: 'Angels Fall First', artist: 'Epica' }, 'cd')).toBeUndefined()
    expect(onlineGapForItem(gaps, { title: 'Once', artist: 'Nightwish' }, 'cd')).toBeUndefined()
  })

  it('compare les titres sans accents, ponctuation ni « The »', () => {
    expect(sameTitle('Legend of Zelda : Ocarina of Time', { title: 'The Legend of Zelda: Ocarina of Time' })).toBe(true)
    expect(sameTitle('Final Fantasy X', { title: 'Final Fantasy XII' })).toBe(false)
    expect(sameTitle('Zelda', { title: 'X', alt: ['zelda'] })).toBe(true)
  })
})

describe('wishFromEntry', () => {
  it('jeu : la console affichée ; album : l’artiste et l’album MusicBrainz', () => {
    const e = { id: 'x', title: 'Dragon Quest II' }
    expect(wishFromEntry({ media: 'jeu', name: 'Dragon Quest' }, e, 'snes')).toEqual({
      media: 'jeu',
      title: 'Dragon Quest II',
      platform: 'snes',
    })
    expect(wishFromEntry({ media: 'jeu', name: 'Dragon Quest' }, e)).toEqual({ media: 'jeu', title: 'Dragon Quest II' })
    expect(wishFromEntry({ media: 'cd', name: 'Nightwish' }, { id: 'rg', title: 'Once' })).toEqual({
      media: 'cd',
      title: 'Once',
      creator: 'Nightwish',
      mbReleaseGroupId: 'rg',
    })
  })
})
