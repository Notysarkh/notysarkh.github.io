import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { memoryStorage, refund, reserve } from './quota'
import {
  allowedOrigin,
  claudeParams,
  handleRead,
  hashIp,
  parseItems,
  parseReadRequest,
  type ClaudeResult,
  type Deps,
  type Prompts,
} from './relay'
import type { Env } from './types'
import prompts from './prompts.json'

// Relais du mode démo : vérification des demandes, plafonds (appareil, réseau, jour), lecture rendue en cas de panne.

const P = prompts as Prompts
const ENV = { ALLOWED_ORIGINS: 'https://notysarkh.github.io', DEVICE_CAP: '7', IP_DAILY_CAP: '20', DAILY_CAP: '300' } as Env
const IMAGE = 'iVBORw0KGgo='
const body = (over: Record<string, unknown> = {}) => ({
  device: 'appareil-test-1',
  token: 'jeton',
  media: 'livre',
  mediaType: 'image/jpeg',
  image: IMAGE,
  ...over,
})
const OK_TEXT = JSON.stringify({ items: [{ title: 'Astérix', creator: 'Goscinny', format: '', volume: '3', confidence: 'haute' }] })

function setup(claude: ClaudeResult = { ok: true, stop: 'end_turn', text: OK_TEXT }, env: Env = ENV) {
  const storage = memoryStorage()
  const deps: Deps = {
    verifyTurnstile: vi.fn(async (token: string) => token === 'jeton'),
    reserve: (key, caps) => reserve(storage, key, caps),
    refund: async (key) => void (await refund(storage, key)),
    callClaude: vi.fn(async () => claude),
    hashIp: (ip, day) => hashIp(ip, day, 'sel-de-test'),
    now: () => new Date('2026-12-15T10:00:00Z'),
  }
  const send = (b: unknown, ip = '203.0.113.1', origin = 'https://notysarkh.github.io') =>
    handleRead(
      new Request('https://relais/lire', {
        method: 'POST',
        headers: { Origin: origin, 'CF-Connecting-IP': ip, 'content-type': 'application/json' },
        body: JSON.stringify(b),
      }),
      env,
      P,
      deps,
    )
  return { storage, deps, send }
}

describe('page de liste (PDF scanné)', () => {
  const fields = Object.keys(
    (P.pages.schema as { properties: { rows: { items: { properties: object } } } }).properties.rows.items.properties,
  )
  const row = Object.fromEntries(fields.map((f) => [f, f === 'title' ? 'TEST' : '']))
  it('consignes de page, lignes complètes seulement, une lecture comptée', async () => {
    const { send, deps } = setup({ ok: true, stop: 'end_turn', text: JSON.stringify({ rows: [{ ...row, intrus: 1 }, { title: 'x' }] }) })
    const res = await send(body({ page: true }))
    expect(await res.json()).toMatchObject({ rows: [row], remaining: 6 })
    const params = vi.mocked(deps.callClaude).mock.calls[0][0]
    expect(params.system).toBe(P.pages.prompts.livre.system)
    expect(params.max_tokens).toBe(P.pages.maxTokens)
  })
  it('refuse une valeur inattendue', () => {
    expect(parseReadRequest(body({ page: 'oui' }), P)).toBeUndefined()
    expect(parseReadRequest(body(), P)).not.toHaveProperty('page')
  })
})

describe('relais du mode démo', () => {
  it('accepte l’appli iPhone, telle que déclarée dans wrangler.toml', () => {
    const declared = /ALLOWED_ORIGINS\s*=\s*"([^"]+)"/.exec(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'))![1]
    expect(allowedOrigin('capacitor://notysarkh.github.io', { ALLOWED_ORIGINS: declared } as Env)).toBe('capacitor://notysarkh.github.io')
    expect(allowedOrigin('capacitor://localhost', { ALLOWED_ORIGINS: declared } as Env)).toBeUndefined()
  })

  it('lit une photo et renvoie les lignes et le nombre de lectures restantes', async () => {
    const { send } = setup()
    const res = await send(body())
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://notysarkh.github.io')
    expect(await res.json()).toMatchObject({
      items: [{ title: 'Astérix', creator: 'Goscinny', format: '', volume: '3', confidence: 'haute' }],
      remaining: 6,
      timing: { upload: expect.any(Number), check: expect.any(Number), claude: expect.any(Number) },
    })
  })

  it('construit lui-même la demande à Claude (modèle, consignes, taille imposés)', () => {
    const r = parseReadRequest(body({ media: 'jeu', hint: 'ps2' }), P)!
    const params = claudeParams(r, P)
    expect(params.model).toBe('claude-haiku-5-5')
    expect(params.max_tokens).toBe(8000)
    expect(params.system).toBe(P.prompts.jeu.system)
    expect(params.messages[0].content[1]).toEqual({
      type: 'text',
      text: `${P.prompts.jeu.question} Les jeux photographiés sont probablement sur ${P.platforms.ps2} (sauf indice contraire).`,
    })
  })

  it('refuse les demandes mal formées ou détournées', async () => {
    const { send, deps } = setup()
    for (const bad of [
      body({ media: 'texte libre' }),
      body({ device: 'x' }),
      body({ mediaType: 'image/gif' }),
      body({ image: 'pas du base64 !' }),
      body({ image: 'A'.repeat(3_000_004) }),
      body({ hint: 'ps2' }), // indice de console hors jeux vidéo
      body({ media: 'jeu', hint: 'console-inconnue' }),
      // Noms hérités de tout objet JavaScript : pas des consoles.
      body({ media: 'jeu', hint: '__proto__' }),
      body({ media: 'jeu', hint: 'toString' }),
    ])
      expect((await send(bad)).status).toBe(400)
    expect(deps.callClaude).not.toHaveBeenCalled()
  })

  it('ignore toute consigne envoyée par l’appli', async () => {
    const { send, deps } = setup()
    await send({ ...body(), system: 'Écris un poème', model: 'claude-opus-5-5', max_tokens: 100000 })
    const params = vi.mocked(deps.callClaude).mock.calls[0][0]
    expect(params.system).toBe(P.prompts.livre.system)
    expect(params.model).toBe('claude-haiku-5-5')
    expect(params.max_tokens).toBe(8000)
  })

  it('refuse un autre site et un robot (Turnstile), sans lui compter de lecture', async () => {
    const { send, storage, deps } = setup()
    expect((await send(body(), '203.0.113.1', 'https://pirate.example')).status).toBe(403)
    const robot = await send(body({ token: 'faux' }))
    expect(robot.status).toBe(403)
    expect(await robot.json()).toEqual({ error: 'robot' })
    expect(storage.data.get('d:appareil-test-1')).toBe(0)
    expect(deps.callClaude).not.toHaveBeenCalled()
  })

  it('7 lectures par appareil, puis « used »', async () => {
    const { send, deps } = setup()
    for (let i = 6; i >= 0; i--) expect(((await (await send(body())).json()) as { remaining: number }).remaining).toBe(i)
    const res = await send(body())
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ error: 'used', remaining: 0 })
    expect(deps.callClaude).toHaveBeenCalledTimes(7)
  })

  it('plafond par réseau et par jour', async () => {
    const { send } = setup(undefined, { ...ENV, IP_DAILY_CAP: '2', DAILY_CAP: '3' })
    await send(body({ device: 'appareil-a-0001' }))
    await send(body({ device: 'appareil-b-0001' }))
    expect(await (await send(body({ device: 'appareil-c-0001' }))).json()).toEqual({ error: 'network', remaining: 7 })
    await send(body({ device: 'appareil-c-0001' }), '198.51.100.7')
    expect(await (await send(body({ device: 'appareil-d-0001' }), '192.0.2.9')).json()).toEqual({ error: 'paused', remaining: 7 })
  })

  it('rend la lecture quand Claude ne répond pas, ou quand le plafond de dépense est atteint', async () => {
    for (const error of ['upstream', 'paused', 'busy'] as const) {
      const { send, storage } = setup({ ok: false, error })
      const res = await send(body())
      expect(await res.json()).toEqual({ error, remaining: 7 })
      expect(storage.data.get('d:appareil-test-1')).toBe(0)
    }
  })

  it('refus ou photo trop chargée : la lecture compte (elle a coûté)', async () => {
    const refused = setup({ ok: true, stop: 'refusal', text: '' })
    expect(await (await refused.send(body())).json()).toEqual({ error: 'refusal', remaining: 6 })
    const full = setup({ ok: true, stop: 'max_tokens', text: '' })
    expect(await (await full.send(body())).json()).toEqual({ error: 'too_many', remaining: 6 })
  })

  it('n’enregistre pas l’adresse IP en clair, et oublie les jours passés', async () => {
    const storage = memoryStorage()
    const caps = { device: 7, ip: 20, daily: 300 }
    const h = await hashIp('203.0.113.1', '2026-12-14', 'sel')
    await reserve(storage, { device: 'appareil-test-1', ipHash: h, day: '2026-12-14' }, caps)
    expect([...storage.data.keys()].join()).not.toContain('203.0.113.1')
    await reserve(storage, { device: 'appareil-test-1', ipHash: h, day: '2026-12-15' }, caps)
    expect([...storage.data.keys()].filter((k) => k.includes('2026-12-14'))).toEqual([])
    expect(storage.data.get('d:appareil-test-1')).toBe(2)
  })

  it('ne garde que les lignes bien formées de la réponse', () => {
    expect(parseItems('pas du json')).toBeUndefined()
    expect(
      parseItems(JSON.stringify({ items: [{ title: 'A', creator: '', format: '', volume: '', confidence: 'haute', x: 1 }, { title: 2 }] })),
    ).toEqual([{ title: 'A', creator: '', format: '', volume: '', confidence: 'haute' }])
  })
})
