import { describe, expect, it, vi } from 'vitest'
import { handleBoardChoice, handleBoardCode, handleBoardStatus, handleBoardWarmup, readGameUpc, type UpcDeps } from './gameupc'
import { memoryStorage, reserve } from './quota'
import type { Env } from './types'

// GameUPC par le relais : réponse réduite à l'essentiel, plafonds, et un code clair quand le service est coupé.

const SITE = 'https://notysarkh.github.io'
const ENV = { ALLOWED_ORIGINS: SITE, GAMEUPC_URL: 'https://gameupc.test/v1' } as Env
const TEST = 'https://api.gameupc.com/test'
const KEY = { GAMEUPC_KEY: 'local-test-placeholder' }
const IMG = 'https://cf.geekdo-images.com/x/pic1.jpg'
const ANSWER = {
  name: 'Taggle',
  bgg_info_status: 'choose_from_bgg_info_or_search',
  bgg_info: [
    { id: 18736, name: 'CSI: Miami', published: '2005', confidence: 3, thumbnail_url: 'https://ailleurs.test/x.jpg' },
    { id: 123991, name: 'Taggle', published: '2011', confidence: 93, thumbnail_url: IMG, update_url: 'https://gameupc.test/vote' },
    { id: 1, name: 'Remplissage', confidence: 0 },
  ],
}

function setup(answer: (url: string, init: RequestInit) => Promise<Response>, env: Partial<Env> = {}) {
  const counters = new Map<string, ReturnType<typeof memoryStorage>>()
  const clock = { now: new Date('2026-12-28T10:05:00Z') }
  const upstream = vi.fn(answer)
  const deps: UpcDeps = {
    fetch: upstream,
    reserve: (counter, key, caps) => {
      if (!counters.has(counter)) counters.set(counter, memoryStorage())
      return reserve(counters.get(counter)!, key, caps)
    },
    hashIp: async () => 'reseau',
    now: () => clock.now,
  }
  const all = { ...ENV, ...env }
  const request = (path: string, origin = SITE, method = 'GET') =>
    new Request(`https://relais/jeu-de-societe/${path}`, { method, headers: { Origin: origin, 'CF-Connecting-IP': '203.0.113.1' } })
  const get = (code = '3760116321181', origin = SITE, search = '') => handleBoardCode(request(code + search, origin), all, code, deps)
  const choose = (code = '222222222224', id = '265736', origin = SITE) =>
    handleBoardChoice(request(`${code}/${id}`, origin, 'POST'), all, code, id, deps)
  const warm = (origin = SITE) => handleBoardWarmup(request('reveil', origin), all, deps)
  const status = async () => (await handleBoardStatus(all, deps)).text()
  return { upstream, clock, get, choose, warm, status }
}

describe('relais : jeux de société par code-barres', () => {
  it('renvoie les jeux du plus sûr au moins sûr, sans remplissage ni adresse étrangère', async () => {
    const { get, upstream } = setup(async () => Response.json(ANSWER))
    const res = await get()
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(SITE)
    expect(await res.json()).toEqual({
      verified: false,
      name: 'Taggle',
      games: [
        { id: '123991', name: 'Taggle', confidence: 93, year: 2011, image: IMG },
        { id: '18736', name: 'CSI: Miami', confidence: 3, year: 2005 },
      ],
    })
    expect(upstream.mock.calls[0][0]).toBe(`${TEST}/upc/3760116321181`)
  })

  it('cherche un titre quand le code ne suffit pas', async () => {
    const { get, upstream } = setup(async () => Response.json(ANSWER))
    await get(undefined, undefined, '?titre=6+qui+prend+%26+co')
    expect(upstream.mock.calls[0][0]).toBe(`${TEST}/upc/3760116321181?search=6%20qui%20prend%20%26%20co`)
    expect((await get(undefined, undefined, `?titre=${'x'.repeat(101)}`)).status).toBe(400)
  })

  it('avec la clé de Mediamwa : base de production ; refusée : base de test, pour ne rien casser', async () => {
    const good = setup(async () => Response.json(ANSWER), KEY)
    await good.get()
    expect(good.upstream.mock.calls.map((c) => [c[0], c[1].headers])).toEqual([
      ['https://gameupc.test/v1/upc/3760116321181', { 'x-api-key': 'local-test-placeholder' }],
    ])
    expect(await good.status()).toMatch('Clé acceptée')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const bad = setup(async (url) => (url.startsWith(TEST) ? Response.json(ANSWER) : new Response('{}', { status: 403 })), KEY)
    expect((await bad.get()).status).toBe(200)
    expect(bad.upstream.mock.calls[1][1].headers).toEqual({ 'x-api-key': 'test_test_test_test_test' })
    expect(await bad.status()).toMatch('Clé refusée')
    expect(await setup(async () => Response.json({})).status()).toMatch('Pas encore de clé')
  })

  it('pas plus de 30 demandes par minute, tous réseaux confondus', async () => {
    const { get, clock, upstream } = setup(async () => Response.json(ANSWER))
    for (let i = 0; i < 30; i++) expect((await get()).status).toBe(200)
    const res = await get()
    expect([res.status, await res.json()]).toEqual([429, { error: 'slow' }])
    expect(upstream).toHaveBeenCalledTimes(30)
    clock.now = new Date('2026-12-28T10:06:00Z')
    expect((await get()).status).toBe(200)
  })

  it('réveille GameUPC, seulement pour l’appli', async () => {
    const { warm, upstream } = setup(async () => Response.json({ status: 'ok' }), KEY)
    expect(await (await warm()).json()).toEqual({ ok: true })
    expect(upstream.mock.calls[0][0]).toBe('https://gameupc.test/v1/warmup')
    expect((await warm('https://ailleurs.test')).status).toBe(403)
  })

  it('jeu choisi : renvoyé à GameUPC, avec le code et le numéro du jeu seulement', async () => {
    const { choose, upstream } = setup(async () => Response.json(ANSWER), KEY)
    expect(await (await choose()).json()).toEqual({ sent: true })
    const [url, init] = upstream.mock.calls[1]
    expect([url, init.method, init.body]).toEqual([
      'https://gameupc.test/v1/upc/222222222224/bgg_id/265736',
      'POST',
      '{"user_id":"mediamwa"}',
    ])
    expect((await choose('222222222224', '0')).status).toBe(400)
    expect((await choose('222222222224', '1', 'https://ailleurs.test')).status).toBe(403)
  })

  it('jeu choisi : jamais contre un code déjà validé, ni sans la clé de Mediamwa', async () => {
    const sure = setup(async () => Response.json({ ...ANSWER, bgg_info_status: 'verified' }), KEY)
    expect(await (await sure.choose()).json()).toEqual({ sent: false })
    expect(sure.upstream.mock.calls.every(([, init]) => init.method !== 'POST')).toBe(true)
    const noKey = setup(async () => Response.json(ANSWER))
    expect(await (await noKey.choose()).json()).toEqual({ sent: false })
    expect(noKey.upstream).not.toHaveBeenCalled()
  })

  it.each([
    ['clé refusée', async () => new Response('{}', { status: 403 }), 503, 'off'],
    ['trop de demandes', async () => new Response('{}', { status: 429 }), 429, 'slow'],
    ['panne', async () => new Response('', { status: 500 }), 502, 'upstream'],
    ['réponse illisible', async () => new Response('<html>'), 502, 'upstream'],
    ['délai dépassé', async () => Promise.reject(new Error('timeout')), 502, 'upstream'],
  ])('%s', async (_name, answer, status, error) => {
    const res = await setup(answer).get()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error })
  })

  it('adresse vide : coupé, sans appeler GameUPC', async () => {
    const { get, upstream } = setup(async () => Response.json(ANSWER), { GAMEUPC_URL: '' })
    expect(await (await get()).json()).toEqual({ error: 'off' })
    expect(upstream).not.toHaveBeenCalled()
  })

  it('refuse un autre site, un code invalide, et s’arrête au plafond du jour', async () => {
    const { get, upstream } = setup(async () => Response.json(ANSWER), { GAMEUPC_IP_DAILY: '2' })
    expect((await get('3760116321181', 'https://ailleurs.test')).status).toBe(403)
    expect((await get('123%2F..')).status).toBe(400)
    expect(upstream).not.toHaveBeenCalled()
    expect((await get()).status).toBe(200)
    expect((await get()).status).toBe(200)
    expect((await get()).status).toBe(429)
    expect(upstream).toHaveBeenCalledTimes(2)
  })

  it('réponse vide ou inattendue', () => {
    expect(readGameUpc({ bgg_info_status: 'verified', bgg_info: [] })).toEqual({ verified: false, games: [] })
    expect(readGameUpc({ bgg_info: 'x' })).toBeUndefined()
    expect(readGameUpc(null)).toBeUndefined()
    expect(readGameUpc({ bgg_info: [null, { id: 'x' }] })?.games).toEqual([])
  })
})
