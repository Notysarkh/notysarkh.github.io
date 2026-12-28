import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Scan d'un jeu de société (23/12/2026) : GameUPC et Wikidata ensemble, et chaque base peut tomber en panne.
// Réponses simulées, au format relevé en direct le 23/12/2026.

const RELAY = 'http://relais.test'
const CODE = '3558380006770'
const IMG = 'https://cf.geekdo-images.com/x/pic1.jpg'
const game = (id: string, name: string, confidence = 90) => ({ id, name, confidence, year: 2009, image: IMG })
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status })
const uri = (q: string) => ({ value: `http://www.wikidata.org/entity/${q}` })

interface World {
  upc?: () => Response
  /** Wikidata : objet → [identifiant BGG (« a|b » : réédité), nom, codes-barres] ; absent : en panne. */
  wikidata?: Record<string, [string, string, string?]>
}

async function load(world: World) {
  vi.resetModules()
  vi.stubEnv('VITE_DEMO_RELAY_URL', RELAY)
  vi.doMock('../lib/throttle', async (original) => {
    const real = await original<typeof import('../lib/throttle')>()
    return {
      ...real,
      Throttle: class extends real.Throttle {
        constructor() {
          super(0)
        }
      },
    }
  })
  const relay = vi.fn((_url: string) => (world.upc ?? (() => json({ error: 'off' }, 503)))())
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith(RELAY)) return relay(url)
      if (!world.wikidata) return new Response('', { status: 503 })
      if (new URL(url).pathname.endsWith('api.php')) {
        const typed = new URL(url).searchParams.get('search')?.toLowerCase()
        const search = Object.entries(world.wikidata).filter(([, v]) => typed && v[1].toLowerCase().startsWith(typed))
        return json({ search: search.map(([id, v]) => ({ id, label: v[1] })), query: { search: [] } })
      }
      const query = new URL(url).searchParams.get('query') ?? ''
      const all = Object.entries(world.wikidata)
      if (query.includes('?code }'))
        return bindings(all.filter(([, v]) => v[2] && query.includes(`"${v[2]}"`)).map(([q]) => ({ item: uri(q) })))
      if (query.includes('VALUES ?bgg'))
        return bindings(
          all
            .flatMap(([q, v]) => v[0].split('|').map((bgg) => ({ q, bgg })))
            .filter(({ bgg }) => query.includes(`"${bgg}"`))
            .map(({ q, bgg }) => ({ item: uri(q), bgg: { value: bgg } })),
        )
      return bindings(
        all
          .filter(([q]) => new RegExp(`wd:${q}\\b`).test(query))
          .flatMap(([q, v]) => v[0].split('|').map((bgg) => ({ q, v, bgg })))
          .map(({ q, v, bgg }) => ({
            item: uri(q),
            itemLabel: { value: v[1] },
            bgg: { value: bgg },
            minP: { value: '2' },
            maxP: { value: '8' },
          })),
      )
    }),
  )
  const { searchBoardsByCode, searchBoardsByTitle } = await import('./boardSearch')
  const { shareChoice, wakeGameUpc } = await import('./gameUpc')
  return { searchBoardsByCode, searchBoardsByTitle, shareChoice, wakeGameUpc, relay }
}
const bindings = (rows: object[]) => json({ results: { bindings: rows } })

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.doUnmock('../lib/throttle')
  vi.restoreAllMocks()
})

describe('jeu de société par son code-barres', () => {
  it('GameUPC validé : le jeu, avec le nom français et les joueurs de Wikidata', async () => {
    const { searchBoardsByCode } = await load({
      upc: () => json({ verified: true, name: 'Spot it!', games: [game('63268', 'Spot it!')] }),
      wikidata: { Q1: ['63268', 'Dobble'] },
    })
    const r = await searchBoardsByCode(CODE)
    expect(r.sure).toBe(true)
    expect(r.candidates).toHaveLength(1)
    expect(r.candidates[0].draft).toMatchObject({
      media: 'societe',
      title: 'Dobble',
      playersMax: 8,
      year: 2009,
      barcode: CODE,
      bggId: '63268',
      coverUrls: [IMG],
      confidenceReasons: ['Trouvé par le code-barres (GameUPC)'],
    })
  })

  it('GameUPC non validé : des propositions, à toi de choisir', async () => {
    const { searchBoardsByCode } = await load({
      upc: () => json({ verified: false, games: [game('1', 'Taggle'), game('2', 'CSI: Miami', 3)] }),
      wikidata: {},
    })
    const r = await searchBoardsByCode(CODE)
    expect(r.sure).toBe(false)
    expect(r.candidates.map((c) => c.key)).toEqual(['gupc:1', 'gupc:2'])
  })

  it('clé coupée : Wikidata prend le relais, et GameUPC n’est plus sollicité à chaque scan', async () => {
    const { searchBoardsByCode, relay } = await load({ wikidata: { Q7: ['5', 'The Crew', CODE] } })
    for (let i = 0; i < 3; i++) {
      const r = await searchBoardsByCode(CODE)
      expect(r.sure).toBe(true)
      expect(r.candidates[0].draft.title).toBe('The Crew')
    }
    expect(relay).toHaveBeenCalledTimes(1)
  })

  it('Wikidata en panne : le nom et l’image de GameUPC suffisent', async () => {
    const { searchBoardsByCode } = await load({ upc: () => json({ verified: true, games: [game('9', 'Harmonies')] }) })
    const r = await searchBoardsByCode(CODE)
    expect(r.candidates[0]).toMatchObject({ key: 'gupc:9', draft: { title: 'Harmonies', coverUrls: [IMG] } })
  })

  it('les deux bases en panne : rien, mais pas d’erreur (la suite des recours continue)', async () => {
    const { searchBoardsByCode } = await load({ upc: () => new Response('<html>', { status: 502 }) })
    expect(await searchBoardsByCode(CODE)).toEqual({ sure: false, candidates: [] })
  })

  it('les deux bases se contredisent : à toi de choisir, celui de Wikidata d’abord', async () => {
    const { searchBoardsByCode } = await load({
      upc: () => json({ verified: true, games: [game('2', 'Autre jeu')] }),
      wikidata: { Q7: ['5', 'The Crew', CODE] },
    })
    const r = await searchBoardsByCode(CODE)
    expect(r.sure).toBe(false)
    expect(r.candidates.map((c) => c.draft.title)).toEqual(['The Crew', 'Autre jeu'])
  })
})

describe('jeu de société par son titre', () => {
  const UPC = () => json({ verified: false, games: [game('68448', '7 Wonders', 84), game('111661', '7 Wonders: Cities', 2)] })
  const WIKIDATA: World['wikidata'] = { Q1: ['68448', '7 Wonders'], Q2: ['173346', '7 Wonders Duel'] }

  it('code connu : GameUPC complète Wikidata, sans doublon, le titre identique d’abord', async () => {
    const { searchBoardsByTitle, relay } = await load({ upc: UPC, wikidata: WIKIDATA })
    const found = await searchBoardsByTitle('7 wonders', CODE)
    expect(found.map((c) => c.key)).toEqual(['wd:Q1', 'wd:Q2', 'gupc:111661'])
    expect(found[0].draft.coverUrls).toEqual([IMG])
    expect(relay.mock.calls[0][0]).toBe(`${RELAY}/jeu-de-societe/${CODE}?titre=7+wonders`)
  })

  it('jeu réédité (deux numéros BoardGameGeek) : une seule ligne, avec le numéro d’origine', async () => {
    const both = () => json({ verified: false, games: [game('316377', '7 Wonders (Second Edition)'), game('68448', '7 Wonders', 80)] })
    const { searchBoardsByTitle } = await load({ upc: both, wikidata: { Q1: ['316377|68448', '7 Wonders'] } })
    const found = await searchBoardsByTitle('7 wonders', CODE)
    expect(found.map((c) => [c.key, c.draft.bggId])).toEqual([['wd:Q1', '68448']])
  })

  it('sans code : Wikidata seul, GameUPC n’est pas appelé', async () => {
    const { searchBoardsByTitle, relay } = await load({ upc: UPC, wikidata: WIKIDATA })
    expect((await searchBoardsByTitle('7 wonders')).map((c) => c.key)).toEqual(['wd:Q1', 'wd:Q2'])
    expect(relay).not.toHaveBeenCalled()
  })

  it('une base en panne : l’autre suffit ; les deux : une erreur, pas « aucun résultat »', async () => {
    const withUpc = await load({ upc: UPC })
    expect((await withUpc.searchBoardsByTitle('7 wonders', CODE)).map((c) => c.key)).toEqual(['gupc:68448', 'gupc:111661'])
    const none = await load({})
    await expect(none.searchBoardsByTitle('7 wonders', CODE)).rejects.toThrow()
  })
})

describe('GameUPC : jeu choisi et réveil', () => {
  const calls = (relay: { mock: { calls: string[][] } }) => relay.mock.calls.map(([url]) => url.replace(`${RELAY}/jeu-de-societe/`, ''))

  it('code incertain ou inconnu : le jeu choisi est renvoyé, une seule fois', async () => {
    const { searchBoardsByCode, shareChoice, relay } = await load({ upc: () => json({ verified: false, games: [] }), wikidata: {} })
    expect((await searchBoardsByCode(CODE)).open).toBe(true)
    await shareChoice(CODE, '274165')
    await shareChoice(CODE, '274165')
    expect(calls(relay)).toEqual([CODE, `${CODE}/274165`])
  })

  it('code validé, jamais demandé, ou jeu sans numéro : rien n’est envoyé', async () => {
    const { searchBoardsByCode, shareChoice, relay } = await load({
      upc: () => json({ verified: true, games: [game('1', 'Un')] }),
      wikidata: {},
    })
    expect((await searchBoardsByCode(CODE)).open).toBeUndefined()
    await shareChoice(CODE, '274165')
    await shareChoice('3770011651009', '274165')
    await shareChoice(CODE, undefined, true)
    expect(calls(relay)).toEqual([CODE])
  })

  it('caméra ouverte plusieurs fois : un seul réveil', async () => {
    const { wakeGameUpc, relay } = await load({ upc: () => json({ ok: true }) })
    wakeGameUpc()
    wakeGameUpc()
    expect(calls(relay)).toEqual(['reveil'])
  })
})
