import { describe, expect, it, vi } from 'vitest'
import { handleBoardCode, readGameUpc } from './gameupc'
import { memoryStorage, reserve } from './quota'
import type { Env } from './types'

// GameUPC par le relais : réponse réduite à l'essentiel, plafonds, et un code clair quand le service est coupé.

const SITE = 'https://notysarkh.github.io'
const ENV = { ALLOWED_ORIGINS: SITE, GAMEUPC_URL: 'https://gameupc.test/upc' } as Env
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

function setup(answer: () => Promise<Response>, env: Partial<Env> = {}) {
  const storage = memoryStorage()
  const upstream = vi.fn((_url: string, _init: RequestInit) => answer())
  const get = (code = '3760116321181', origin = SITE, search = '') =>
    handleBoardCode(
      new Request(`https://relais/jeu-de-societe/${code}${search}`, { headers: { Origin: origin, 'CF-Connecting-IP': '203.0.113.1' } }),
      { ...ENV, ...env },
      code,
      {
        fetch: upstream,
        reserve: (key, caps) => reserve(storage, key, caps),
        hashIp: async () => 'reseau',
        now: () => new Date('2026-12-23T10:00:00Z'),
      },
    )
  return { upstream, get }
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
    expect(upstream.mock.calls[0][0]).toBe('https://gameupc.test/upc/3760116321181')
  })

  it('cherche un titre quand le code ne suffit pas', async () => {
    const { get, upstream } = setup(async () => Response.json(ANSWER))
    await get(undefined, undefined, '?titre=6+qui+prend+%26+co')
    expect(upstream.mock.calls[0][0]).toBe('https://gameupc.test/upc/3760116321181?search=6%20qui%20prend%20%26%20co')
    expect((await get(undefined, undefined, `?titre=${'x'.repeat(101)}`)).status).toBe(400)
  })

  it('la clé de Mediamwa remplace la clé de démonstration dès qu’elle existe', async () => {
    const { get, upstream } = setup(async () => Response.json(ANSWER), { GAMEUPC_KEY: 'local-test-placeholder' })
    await get()
    expect(upstream.mock.calls[0][1].headers).toEqual({ 'x-api-key': 'local-test-placeholder' })
  })

  it.each([
    ['clé refusée', async () => new Response('{}', { status: 403 }), 503, 'off'],
    ['trop de demandes', async () => new Response('{}', { status: 429 }), 429, 'busy'],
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
