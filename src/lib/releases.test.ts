import { describe, expect, it } from 'vitest'
import type { Cd, CdDraft } from '../db/types'
import {
  bnfReleaseQuery,
  bnfReleases,
  dueSeries,
  filmReleases,
  followedGames,
  followedSeries,
  gameReleases,
  ignoreKey,
  isUpcoming,
  sameSeries,
  tvmazeReleases,
  visibleReleases,
  wikidataDate,
  wishFromRelease,
  type FollowedSeries,
  type Release,
  followedOnly,
  unfollowedKeys,
} from './releases'

const cd = (p: Partial<Cd>): Cd => ({ id: Math.random().toString(36), title: 'x', artist: 'a', genres: [], ...p }) as Cd
const draft = (p: Partial<CdDraft>): CdDraft => ({ title: 't', artist: 'Philippe Francq', genres: [], ...p }) as CdDraft

const largo: FollowedSeries = { key: 'livre:largo winch', media: 'livre', source: 'bnf', name: 'Largo Winch', last: 24, titles: [] }

describe('followedSeries', () => {
  it('suit les séries où tu as au moins 2 numéros, et choisit la source', () => {
    const list = followedSeries([
      { key: 'livre:largo winch', media: 'livre', name: 'Largo Winch', owned: [1, 2, 24], items: [] },
      { key: 'livre:blacksad', media: 'livre', name: 'Blacksad', owned: [3], items: [] },
      { key: 'video:the last of us', media: 'video', name: 'The Last of Us', owned: [1, 2], items: [cd({ genres: ['Série TV'] })] },
      { key: 'video:star wars', media: 'video', name: 'Star Wars', owned: [4, 5], items: [cd({ title: 'Un nouvel espoir' })] },
      { key: 'cd:x', media: 'cd', name: 'X', owned: [1, 2], items: [] },
    ])
    expect(list.map((s) => [s.key, s.source, s.last])).toEqual([
      ['livre:largo winch', 'bnf', 24],
      ['video:the last of us', 'tvmaze', 2],
      ['video:star wars', 'wikidata', 5],
    ])
    expect(list[2].titles).toEqual(['Un nouvel espoir'])
  })
})

describe('dueSeries', () => {
  it('jamais vérifiées d’abord, pas avant 7 jours, au plus N', () => {
    const now = 100 * 86_400_000
    const list = [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'd' }]
    const checked = { a: now - 86_400_000, b: now - 10 * 86_400_000, c: now - 20 * 86_400_000 }
    expect(dueSeries(list, checked, now, 2).map((s) => s.key)).toEqual(['d', 'c'])
  })
})

describe('sameSeries', () => {
  it('tolère la ponctuation et les articles', () => {
    expect(sameSeries('Largo Winch.', 'Largo Winch')).toBe(true)
    expect(sameSeries('Les Vieux Fourneaux', 'Vieux fourneaux')).toBe(true)
    expect(sameSeries("Une aventure d'Astérix", 'Astérix')).toBe(true)
    expect(sameSeries('XIII Mystery', 'XIII')).toBe(false)
    expect(sameSeries('One Piece', 'Blacksad')).toBe(false)
  })
})

describe('BnF', () => {
  it('requête : livres imprimés de l’an dernier à l’an prochain', () => {
    expect(bnfReleaseQuery('Largo "Winch"', new Date('2026-12-20'))).toBe(
      'bib.title all "Largo  Winch" and bib.doctype any "a" and bib.date any "2025 2026 2027"',
    )
  })

  it('garde les tomes après le tien, une notice par tome (la plus simple, avec ISBN)', () => {
    const out = bnfReleases(largo, [
      draft({ series: 'Largo Winch', volume: 25, title: "Si les dieux t'abandonnent (Éd. documentée, tirage limité)", year: 2025 }),
      draft({ series: 'Largo Winch', volume: 25, title: "Si les dieux t'abandonnent...", barcode: '9782808509541', year: 2025 }),
      draft({ series: 'Largo Winch', volume: 24, title: 'Le Centile d’or' }),
      draft({ series: 'Blake et Mortimer', volume: 30, title: 'La menace Atlante' }),
      draft({ series: 'Largo Winch', volume: 99, title: 'Faux numéro' }),
    ])
    expect(out).toEqual([
      {
        id: 'bnf:livre:largo winch:25',
        series: 'livre:largo winch',
        media: 'livre',
        seriesName: 'Largo Winch',
        title: "Si les dieux t'abandonnent...",
        number: 25,
        date: '2025',
        creator: 'Philippe Francq',
        barcode: '9782808509541',
        source: 'bnf',
      },
    ])
  })

  it('« Frieren, tome 15 » : pas de titre en double avec la série', () => {
    const s: FollowedSeries = { ...largo, key: 'livre:frieren', name: 'Frieren', last: 14 }
    expect(bnfReleases(s, [draft({ series: 'Frieren', volume: 15, title: 'Frieren, tome 15' })])[0].title).toBe('')
  })
})

describe('TVmaze', () => {
  const tlou: FollowedSeries = {
    key: 'video:the last of us',
    media: 'video',
    source: 'tvmaze',
    name: 'The Last of Us',
    last: 2,
    titles: [],
  }
  it('saisons annoncées après la tienne, même sans date', () => {
    const out = tvmazeReleases(tlou, {
      id: 46562,
      name: 'The Last of Us',
      url: 'https://www.tvmaze.com/shows/46562/the-last-of-us',
      _embedded: {
        seasons: [
          { number: 1, premiereDate: '2023-01-15' },
          { number: 2, premiereDate: '2025-04-13' },
          { number: 3, premiereDate: null, url: 'https://www.tvmaze.com/seasons/3' },
        ],
      },
    })
    expect(out).toEqual([
      {
        id: 'tvmaze:46562:3',
        series: 'video:the last of us',
        media: 'video',
        seriesName: 'The Last of Us',
        title: '',
        number: 3,
        source: 'tvmaze',
        url: 'https://www.tvmaze.com/seasons/3',
      },
    ])
  })
  it('pas les vieilles saisons', () => {
    const show = {
      id: 2,
      name: 'The Last of Us',
      _embedded: {
        seasons: [
          { number: 3, premiereDate: '2018-10-22' },
          { number: 4, premiereDate: '2026-04-01' },
        ],
      },
    }
    expect(tvmazeReleases(tlou, show, '2025-12-20').map((r) => r.number)).toEqual([4])
  })
  it('rien si TVmaze a trouvé une autre série', () => {
    expect(tvmazeReleases(tlou, { id: 1, name: 'The Last Ship', _embedded: { seasons: [{ number: 5 }] } })).toEqual([])
    expect(tvmazeReleases(tlou, null)).toEqual([])
  })
})

describe('Wikidata', () => {
  it('date selon sa précision', () => {
    expect(wikidataDate('2028-01-01T00:00:00Z', '9')).toBe('2028')
    expect(wikidataDate('2027-03-01T00:00:00Z', '10')).toBe('2027-03')
    expect(wikidataDate('2026-11-19T00:00:00Z', '11')).toBe('2026-11-19')
    expect(wikidataDate(undefined)).toBeUndefined()
  })

  it('films de saga que tu n’as pas', () => {
    const sw: FollowedSeries = {
      key: 'video:star wars',
      media: 'video',
      source: 'wikidata',
      name: 'Star Wars',
      last: 5,
      titles: ['Rogue One'],
    }
    const out = filmReleases(
      [sw],
      [
        {
          name: { value: 'Star Wars' },
          f: { value: 'http://www.wikidata.org/entity/Q1' },
          fEn: { value: 'The Mandalorian and Grogu' },
          date: { value: '2026-05-22T00:00:00Z' },
          prec: { value: '11' },
        },
        {
          name: { value: 'Star Wars' },
          f: { value: 'http://www.wikidata.org/entity/Q2' },
          fFr: { value: 'Starfighter' },
          date: { value: '2027-05-28T00:00:00Z' },
          prec: { value: '11' },
        },
      ],
    )
    expect(out.map((r) => [r.id, r.title, r.date])).toEqual([
      ['wd:Q1', 'The Mandalorian and Grogu', '2026-05-22'],
      ['wd:Q2', 'Starfighter', '2027-05-28'],
    ])
    // Même film, nom écrit autrement : reconnu.
    const mine = filmReleases(
      [{ ...sw, titles: ['Starfighter'] }],
      [{ name: { value: 'Star Wars' }, f: { value: 'Q2' }, fFr: { value: 'Starfighter' } }],
    )
    expect(mine).toEqual([])
  })

  it('séries de jeux suivies : au moins 2 jeux à toi', () => {
    const row = (title: string, s: string, name: string) => ({
      title: { value: title },
      s: { value: `http://www.wikidata.org/entity/${s}` },
      sEn: { value: name },
    })
    expect(
      followedGames([
        row('Ocarina of Time', 'Q12393', 'The Legend of Zelda'),
        row('Majora’s Mask', 'Q12393', 'The Legend of Zelda'),
        row('Halo', 'Q2', 'Halo'),
      ]),
    ).toEqual([{ id: 'Q12393', name: 'The Legend of Zelda', owned: 2 }])
  })

  it('jeux annoncés, sans ceux que tu as ni les doublons', () => {
    const rows = [
      {
        s: { value: 'http://www.wikidata.org/entity/Q100' },
        g: { value: 'http://www.wikidata.org/entity/Q9' },
        gEn: { value: 'The Witcher IV' },
        date: { value: '2028-01-01T00:00:00Z' },
        prec: { value: '9' },
      },
      {
        s: { value: 'http://www.wikidata.org/entity/Q101' },
        g: { value: 'http://www.wikidata.org/entity/Q9' },
        gEn: { value: 'The Witcher IV' },
      },
      {
        s: { value: 'http://www.wikidata.org/entity/Q100' },
        g: { value: 'http://www.wikidata.org/entity/Q8' },
        gEn: { value: 'The Witcher 3' },
      },
    ]
    const out = gameReleases(
      [
        { id: 'Q100', name: 'The Witcher' },
        { id: 'Q101', name: 'Witcher saga' },
      ],
      rows,
      ['The Witcher 3'],
    )
    expect(out).toEqual([
      {
        id: 'wd:Q9',
        series: 'jeu:Q100',
        media: 'jeu',
        seriesName: 'The Witcher',
        title: 'The Witcher IV',
        date: '2028',
        source: 'wikidata',
      },
    ])
  })
})

describe('visibleReleases', () => {
  const rel = (p: Partial<Release>): Release => ({
    id: 'x',
    series: 'livre:largo winch',
    media: 'livre',
    seriesName: 'Largo Winch',
    title: '',
    source: 'bnf',
    ...p,
  })
  const today = '2026-12-20'

  it('sans les écartées, les séries plus suivies, ni ce que tu as déjà', () => {
    const found = [
      rel({ id: 'a', number: 25, date: '2025' }),
      rel({ id: 'b', number: 26, date: '2027' }),
      rel({ id: 'c', series: 'video:tlou', media: 'video', seriesName: 'The Last of Us', number: 3 }),
      rel({ id: 'd', series: 'jeu:Q1', media: 'jeu', seriesName: 'GTA', title: 'Grand Theft Auto VI', date: '2026-11-19' }),
      rel({ id: 'e', series: 'jeu:Q2', media: 'jeu', seriesName: 'Witcher', title: 'The Witcher IV', date: '2028' }),
    ]
    const all = [cd({ media: 'livre', series: 'Largo Winch', volume: 25 })]
    expect(visibleReleases(found, [], all, today).map((r) => r.id)).toEqual(['b', 'e', 'c', 'd'])
    expect(visibleReleases(found, [ignoreKey.release('b'), ignoreKey.series('video:tlou')], all, today).map((r) => r.id)).toEqual([
      'e',
      'd',
    ])
  })

  it('à venir : au jour, au mois ou à l’année près', () => {
    expect(isUpcoming({ date: '2026-12-21' }, today)).toBe(true)
    expect(isUpcoming({ date: '2026-12' }, today)).toBe(false)
    expect(isUpcoming({ date: '2027' }, today)).toBe(true)
    expect(isUpcoming({}, today)).toBe(true)
  })
})

describe('wishFromRelease', () => {
  const units = { volume: 'tome', season: 'saison' }
  it('titre du tome + ISBN, ou « Série, saison 3 »', () => {
    expect(
      wishFromRelease(
        {
          id: 'a',
          series: 's',
          media: 'livre',
          seriesName: 'Largo Winch',
          title: 'Si les dieux…',
          number: 25,
          barcode: '978',
          creator: 'Francq',
          source: 'bnf',
        },
        units,
      ),
    ).toEqual({
      media: 'livre',
      title: 'Si les dieux…',
      creator: 'Francq',
      barcode: '978',
      series: 'Largo Winch',
      volume: 25,
      note: 'Largo Winch, tome 25',
    })
    expect(
      wishFromRelease(
        { id: 'b', series: 's', media: 'video', seriesName: 'The Last of Us', title: '', number: 3, source: 'tvmaze' },
        units,
      ),
    ).toEqual({
      media: 'video',
      title: 'The Last of Us, saison 3',
      series: 'The Last of Us',
      volume: 3,
    })
  })
})

describe('ne plus suivre', () => {
  it('retire la série ou l’artiste, pas une nouveauté écartée du même nom', () => {
    const ignored = [ignoreKey.series('jeu:Q1'), ignoreKey.release('cd:abc')]
    expect(unfollowedKeys(ignored)).toEqual(['jeu:Q1'])
    expect(followedOnly([{ key: 'jeu:Q1' }, { key: 'cd:abc' }, { key: 'livre:xiii' }], ignored).map((s) => s.key)).toEqual([
      'cd:abc',
      'livre:xiii',
    ])
  })
})
