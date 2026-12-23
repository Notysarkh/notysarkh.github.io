import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  boardQuery,
  commonsThumb,
  enwikiImagesParams,
  fuzzyBoardSearchText,
  groupBoards,
  readEnwikiImages,
  searchWikidataBoardGames,
  searchWikidataBoardsByCode,
  shorterBoardTitles,
} from './wikidata'
import { searchBoardGames } from './boardSearch'
import { settings } from './settings'

// Sans l'attente entre deux appels, inutile avec des réponses simulées.
vi.mock('../lib/throttle', async (load) => {
  const real = await load<typeof import('../lib/throttle')>()
  return {
    ...real,
    Throttle: class extends real.Throttle {
      constructor() {
        super(0)
      }
    },
  }
})

// Jeux de société sur Wikidata (13/12/2026) : réponses simulées (Wikidata n'était pas joignable pendant le développement).

const uri = (q: string) => ({ value: `http://www.wikidata.org/entity/${q}` })
const lit = (value: string) => ({ value })
const MINUTE = lit('http://www.wikidata.org/entity/Q7727')
const HOUR = lit('http://www.wikidata.org/entity/Q25235')

const ROWS = [
  {
    item: uri('Q1'),
    itemLabel: lit('Les Aventuriers du Rail'),
    date: lit('2004-01-01T00:00:00Z'),
    minP: lit('2'),
    maxP: lit('5'),
    age: lit('8'),
    dur: lit('45'),
    unit: MINUTE,
    publisherLabel: lit('Days of Wonder'),
    designerLabel: lit('Alan R. Moon'),
    bgg: lit('9209'),
  },
  // Même jeu, 2e éditeur : une ligne de plus, rien ne double.
  { item: uri('Q1'), itemLabel: lit('Les Aventuriers du Rail'), publisherLabel: lit('Asmodee'), bgg: lit('9209') },
  { item: uri('Q2'), itemLabel: lit('Twilight Imperium'), dur: lit('8'), unit: HOUR, bgg: lit('233078') },
]

function mockWikidata(fail = false) {
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url)
      if (fail) return new Response('', { status: 503 })
      if (url.includes('wbsearchentities')) {
        const lang = new URL(url).searchParams.get('language')
        const search =
          lang === 'fr'
            ? [
                { id: 'Q1', label: 'Les Aventuriers du Rail' },
                { id: 'Q99', label: 'Les Aventuriers (film)' },
              ]
            : [
                { id: 'Q1', label: 'Ticket to Ride' },
                { id: 'Q2', label: 'Twilight Imperium' },
              ]
        return new Response(JSON.stringify({ search }), { status: 200 })
      }
      return new Response(JSON.stringify({ results: { bindings: ROWS } }), { status: 200 })
    }),
  )
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('jeux de société sur Wikidata', () => {
  it('la requête ne contient que des identifiants (jamais le texte tapé)', () => {
    const q = boardQuery(['Q1', '"; DROP', 'Q2'], 'en')
    expect(q).toContain('wd:Q1 wd:Q2')
    expect(q).not.toContain('DROP')
    expect(q).toContain('"en,fr,mul"')
  })

  it('regroupe les lignes : joueurs, âge, durée en minutes (heures converties), éditeurs sans doublons', () => {
    const m = groupBoards(ROWS)
    expect(m.get('Q1')).toMatchObject({
      label: 'Les Aventuriers du Rail',
      year: 2004,
      playersMin: 2,
      playersMax: 5,
      minAge: 8,
      durationMin: 45,
      publishers: ['Days of Wonder', 'Asmodee'],
      designers: ['Alan R. Moon'],
      bggId: '9209',
    })
    expect(m.get('Q2')?.durationMin).toBe(480)
  })

  it('cherche en français ET en anglais, ne garde que les jeux, et propose toujours la saisie en dernier', async () => {
    settings.language = 'fr'
    const calls = mockWikidata()
    const found = await searchBoardGames('aventuriers', 'Days of Wonder', { playersMin: 3, expansionOf: 'Base' })
    expect(calls.filter((u) => u.includes('wbsearchentities'))).toHaveLength(2)
    // Q99 (un film) n'est pas un jeu : absent de la réponse SPARQL, donc écarté.
    expect(found.map((c) => c.key)).toEqual(['wd:Q1', 'wd:Q2', 'societe:aventuriers'])
    // Ce qui est lu sur la boîte l'emporte (joueurs min, extension) ; Wikidata complète le reste.
    expect(found[0].draft).toMatchObject({
      media: 'societe',
      title: 'Les Aventuriers du Rail',
      artist: 'Days of Wonder',
      playersMin: 3,
      playersMax: 5,
      durationMin: 45,
      isExpansion: true,
      series: 'Base',
      bggId: '9209',
    })
    // Pas d'éditeur sur Wikidata : celui lu sur la boîte.
    expect(found[1].draft.artist).toBe('Days of Wonder')
  })

  it('Wikidata injoignable : il reste la saisie', async () => {
    mockWikidata(true)
    const found = await searchBoardGames('Azul', '', {}, 'high')
    expect(found.map((c) => c.key)).toEqual(['societe:Azul'])
  })
})

describe('jeux de société : recherche avec une faute de frappe', () => {
  it('prépare un texte tolérant aux fautes, sans signes spéciaux', () => {
    expect(fuzzyBoardSearchText('Carcassone')).toBe('Carcassone~ haswbstatement:P2339|P31=Q131436|P31=Q142714|P31=Q3244175')
    expect(fuzzyBoardSearchText('7 Wonders: Duel"')).toBe('7 Wonders~ Duel~ haswbstatement:P2339|P31=Q131436|P31=Q142714|P31=Q3244175')
    expect(fuzzyBoardSearchText(' ;; ')).toBe('')
  })

  it('« Carcassone » : rien en exact, puis Carcassonne trouvé grâce à la recherche avec fautes', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        const u = new URL(url)
        if (u.searchParams.get('action') === 'wbsearchentities') return new Response(JSON.stringify({ search: [] }), { status: 200 })
        // Seule la recherche avec fautes (« ~ ») répond.
        const fuzzy = u.searchParams.get('srsearch')?.includes('~')
        if (u.searchParams.get('list') === 'search')
          return new Response(JSON.stringify({ query: { search: fuzzy ? [{ title: 'Q7' }, { title: 'Q8' }] : [] } }), { status: 200 })
        const rows = [
          { item: uri('Q8'), itemLabel: lit('Carcassonne : Chasseurs et Cueilleurs'), bgg: lit('4390') },
          { item: uri('Q7'), itemLabel: lit('Carcassonne'), minP: lit('2'), maxP: lit('5'), bgg: lit('822') },
        ]
        return new Response(JSON.stringify({ results: { bindings: rows } }), { status: 200 })
      }),
    )
    const found = await searchWikidataBoardGames('Carcassone')
    expect(found.map((c) => c.draft.title)).toEqual(['Carcassonne', 'Carcassonne : Chasseurs et Cueilleurs'])
    expect(found[0].draft.bggId).toBe('822')
    expect(calls.some((c) => new URL(c).searchParams.get('srsearch')?.startsWith('Carcassone~'))).toBe(true)
  })

  it('titre exact trouvé : pas de recherche avec fautes', async () => {
    const calls = mockWikidata()
    await searchWikidataBoardGames('Aventuriers')
    expect(calls.some((c) => new URL(c).searchParams.get('srsearch')?.includes('~'))).toBe(false)
  })
})

// Améliorations du 23/12/2026 (réponses simulées).
describe('jeux de société : homonymes, mots en trop, éditeur, code-barres', () => {
  type Item = { id: string; label?: string; match?: { text: string } }
  function mock(answer: { prefix?: (q: string) => Item[]; games?: (q: string) => string[]; codes?: string[]; rows: object[] }) {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const p = new URL(url).searchParams
        const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200 })
        calls.push(p.get('query') ?? p.get('srsearch') ?? p.get('search') ?? '')
        if (p.get('action') === 'wbsearchentities') return json({ search: answer.prefix?.(p.get('search')!) ?? [] })
        if (p.get('list') === 'search')
          return json({ query: { search: (answer.games?.(p.get('srsearch')!) ?? []).map((title) => ({ title })) } })
        if (p.get('query')?.includes('wdt:P3962'))
          return json({ results: { bindings: (answer.codes ?? []).map((q) => ({ item: uri(q) })) } })
        return json({ results: { bindings: answer.rows } })
      }),
    )
    return calls
  }

  it('un titre courant n’est pas noyé parmi ses homonymes, et le titre identique passe devant', async () => {
    settings.language = 'fr'
    const calls = mock({
      prefix: () => Array.from({ length: 20 }, (_, i) => ({ id: `Q${100 + i}`, label: 'Azul' })),
      games: () => ['Q51', 'Q50'],
      rows: [
        { item: uri('Q51'), itemLabel: lit('Azul Duel'), bgg: lit('1') },
        { item: uri('Q50'), itemLabel: lit('Azul'), bgg: lit('2') },
      ],
    })
    expect((await searchWikidataBoardGames('Azul')).map((c) => c.draft.title)).toEqual(['Azul', 'Azul Duel'])
    expect(calls).toContain('Azul haswbstatement:P2339|P31=Q131436|P31=Q142714|P31=Q3244175')
  })

  it('garde le nom écrit sur la boîte quand c’est un autre nom du jeu', async () => {
    mock({
      prefix: () => [{ id: 'Q5', label: 'Les Colons de Catane', match: { text: 'Catan' } }],
      rows: [{ item: uri('Q5'), itemLabel: lit('Les Colons de Catane'), bgg: lit('13') }],
    })
    expect((await searchWikidataBoardGames('catan'))[0].draft.title).toBe('Catan')
    expect((await searchWikidataBoardGames('cata'))[0].draft.title).toBe('Les Colons de Catane')
  })

  it('un jeu sans nom français ni anglais n’est pas proposé sous son numéro Wikidata', async () => {
    mock({ games: () => ['Q9'], rows: [{ item: uri('Q9'), itemLabel: lit('Q9'), bgg: lit('9') }] })
    expect(await searchWikidataBoardGames('Panthéon')).toEqual([])
  })

  it('7 Wonders : l’éditeur belge plutôt qu’une version locale (russe, japonaise…)', async () => {
    settings.language = 'fr'
    const row = (name: string, country: string) => ({
      item: uri('Q4'),
      itemLabel: lit('7 Wonders'),
      publisherLabel: lit(name),
      publisherCountry: uri(country),
    })
    mock({
      prefix: () => [{ id: 'Q4' }],
      rows: [row('Lifestyle Boardgames', 'Q159'), row('Repos Production', 'Q31'), row('Hobby Japan', 'Q17')],
    })
    expect((await searchWikidataBoardGames('7 Wonders'))[0].draft.artist).toBe('Repos Production')
  })

  it('titres plus courts : sans les mots de boutique, puis sans le sous-titre', () => {
    expect(shorterBoardTitles('Catan le jeu de base')).toEqual(['Catan'])
    expect(shorterBoardTitles('Catan : Marins - Nouvelle édition')).toEqual(['Catan : Marins', 'Catan'])
    expect(shorterBoardTitles('Azul')).toEqual([])
    expect(shorterBoardTitles('Jeu de société')).toEqual([])
    expect(shorterBoardTitles('Hâte-toi lentement')).toEqual([])
  })

  it('« Catan le jeu de base » : retrouvé sans les mots en trop', async () => {
    mock({
      prefix: (q) => (q === 'Catan' ? [{ id: 'Q5', label: 'Catan' }] : []),
      rows: [{ item: uri('Q5'), itemLabel: lit('Catan'), bgg: lit('13') }],
    })
    expect((await searchWikidataBoardGames('Catan le jeu de base')).map((c) => c.draft.title)).toEqual(['Catan'])
  })

  it('en français, l’éditeur français d’abord ; celui lu sur la boîte l’emporte', async () => {
    const country = (q: string) => uri(q)
    mock({
      prefix: () => [{ id: 'Q6', label: 'Bomb Busters' }],
      rows: [
        { item: uri('Q6'), itemLabel: lit('Bomb Busters'), publisherLabel: lit('Pegasus'), publisherCountry: country('Q183') },
        { item: uri('Q6'), itemLabel: lit('Bomb Busters'), publisherLabel: lit('Interlude'), publisherCountry: country('Q142') },
      ],
    })
    settings.language = 'fr'
    expect((await searchBoardGames('Bomb Busters'))[0].draft.artist).toBe('Interlude')
    expect((await searchBoardGames('Bomb Busters', 'Cocktail Games'))[0].draft.artist).toBe('Cocktail Games')
    settings.language = 'en'
    expect((await searchBoardGames('Bomb Busters'))[0].draft.artist).toBe('Pegasus')
    settings.language = 'fr'
  })

  it('code-barres connu de Wikidata, avec ou sans le 0 initial ; un code douteux n’est jamais envoyé', async () => {
    const calls = mock({ codes: ['Q7'], rows: [{ item: uri('Q7'), itemLabel: lit('Gloomhaven'), bgg: lit('174430') }] })
    const found = await searchWikidataBoardsByCode('0019962194719')
    expect(found[0].draft).toMatchObject({ title: 'Gloomhaven', barcode: '0019962194719', bggId: '174430' })
    expect(calls[0]).toContain('"0019962194719" "019962194719"')
    calls.length = 0
    expect(await searchWikidataBoardsByCode('12"} DROP')).toEqual([])
    expect(calls).toHaveLength(0)
  })
})

// Images (14/12/2026) : réponses simulées (Wikipedia n'était pas joignable pendant le développement).
describe('jeux de société : images', () => {
  it('miniature Commons à partir de l’adresse donnée par Wikidata', () => {
    expect(commonsThumb('http://commons.wikimedia.org/wiki/Special:FilePath/Azul%20game.jpg')).toBe(
      'https://commons.wikimedia.org/wiki/Special:FilePath/Azul%20game.jpg?width=400',
    )
    expect(commonsThumb(undefined)).toBeUndefined()
    expect(commonsThumb('https://ailleurs.example/x.jpg')).toBeUndefined()
  })

  it('demande les images non libres aussi (la boîte), 50 articles au plus, appelable depuis le navigateur', () => {
    const p = enwikiImagesParams(Array.from({ length: 60 }, (_, i) => `Jeu ${i}`))
    expect(p.get('pilicense')).toBe('any')
    expect(p.get('origin')).toBe('*')
    expect(p.get('titles')!.split('|')).toHaveLength(50)
  })

  it('suit les titres normalisés et les redirections', () => {
    const m = readEnwikiImages(['Ticket_to_Ride_(board_game)', 'Azul (board game)', 'Inconnu'], {
      query: {
        normalized: [{ from: 'Ticket_to_Ride_(board_game)', to: 'Ticket to Ride (board game)' }],
        redirects: [{ from: 'Azul (board game)', to: 'Azul (game)' }],
        pages: [
          { title: 'Ticket to Ride (board game)', thumbnail: { source: 'https://upload.wikimedia.org/ttr.jpg' } },
          { title: 'Azul (game)', thumbnail: { source: 'https://upload.wikimedia.org/azul.png' } },
          { title: 'Inconnu' },
        ],
      },
    })
    expect(m.get('Ticket_to_Ride_(board_game)')).toBe('https://upload.wikimedia.org/ttr.jpg')
    expect(m.get('Azul (board game)')).toBe('https://upload.wikimedia.org/azul.png')
    expect(m.has('Inconnu')).toBe(false)
  })

  it('la boîte (Wikipedia anglaise) d’abord, puis l’image Commons ; Wikipedia injoignable : la recherche marche quand même', async () => {
    const rows = [
      {
        item: uri('Q1'),
        itemLabel: lit('Les Aventuriers du Rail'),
        enTitle: lit('Ticket to Ride (board game)'),
        image: lit('http://commons.wikimedia.org/wiki/Special:FilePath/TTR.jpg'),
      },
      { item: uri('Q2'), itemLabel: lit('Twilight Imperium'), bgg: lit('233078') },
    ]
    const run = async (wikipediaDown: boolean) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          const u = new URL(url)
          if (u.hostname === 'en.wikipedia.org') {
            if (wikipediaDown) return new Response('', { status: 503 })
            return new Response(
              JSON.stringify({
                query: { pages: [{ title: 'Ticket to Ride (board game)', thumbnail: { source: 'https://upload.wikimedia.org/box.jpg' } }] },
              }),
              { status: 200 },
            )
          }
          if (u.searchParams.get('action') === 'wbsearchentities')
            return new Response(JSON.stringify({ search: [{ id: 'Q1' }, { id: 'Q2' }] }), { status: 200 })
          return new Response(JSON.stringify({ results: { bindings: rows } }), { status: 200 })
        }),
      )
      return searchWikidataBoardGames('aventuriers')
    }
    const ok = await run(false)
    expect(ok[0].draft.coverUrls).toEqual([
      'https://upload.wikimedia.org/box.jpg',
      'https://commons.wikimedia.org/wiki/Special:FilePath/TTR.jpg?width=400',
    ])
    expect(ok[1].draft.coverUrls).toEqual([])
    const down = await run(true)
    expect(down[0].draft.coverUrls).toEqual(['https://commons.wikimedia.org/wiki/Special:FilePath/TTR.jpg?width=400'])
  })
})
