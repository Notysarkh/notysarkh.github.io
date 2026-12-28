import Anthropic from '@anthropic-ai/sdk'
import { DemoQuota, type Caps, type QuotaKey, type Reservation } from './quota'
import { allowedOrigin, corsHeaders, handleRead, hashIp, type ClaudeResult, type Deps, type Prompts } from './relay'
import { handleBoardChoice, handleBoardCode, handleBoardStatus, handleBoardWarmup, type UpcCounter, type UpcDeps } from './gameupc'
import type { Env } from './types'
import prompts from './prompts.json'

// Point d'entrée du relais (Cloudflare Worker). Routes :
// - POST /lire : une lecture offerte (voir relay.ts) ;
// - GET /jeu-de-societe/<code-barres> : le jeu de société de ce code, par GameUPC (voir gameupc.ts) ;
// - POST /jeu-de-societe/<code-barres>/<numéro BoardGameGeek> : le jeu choisi à la main, renvoyé à GameUPC ;
// - GET /jeu-de-societe/reveil et /jeu-de-societe/etat : réveiller GameUPC, vérifier sa clé ;
// - GET /sante : le relais répond (pour vérifier la mise en ligne).

export { DemoQuota }

/** Clé secrète de test de Turnstile (« toujours valide »), documentée par Cloudflare : utilisée seulement en local. */
const TURNSTILE_TEST_SECRET = '1x0000000000000000000000000000000AA'

async function verifyTurnstile(env: Env, token: string, ip: string): Promise<boolean> {
  if (env.TURNSTILE_SECRET === TURNSTILE_TEST_SECRET) return true
  const form = new FormData()
  form.append('secret', env.TURNSTILE_SECRET)
  form.append('response', token)
  if (ip) form.append('remoteip', ip)
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })
  const out = (await res.json().catch(() => ({}))) as { success?: boolean }
  return out.success === true
}

async function callClaude(env: Env, params: Parameters<Deps['callClaude']>[0]): Promise<ClaudeResult> {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined, maxRetries: 1 })
  try {
    const response = await client.messages.create(params)
    const text = response.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
    return { ok: true, stop: response.stop_reason ?? '', text }
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return { ok: false, error: 'busy' }
    // Plafond de dépense de l'espace de travail atteint, ou crédit épuisé : la démo est en pause.
    if (e instanceof Anthropic.APIError && /usage limit|spend|credit balance|billing/i.test(e.message))
      return { ok: false, error: 'paused' }
    console.error('Anthropic', e instanceof Anthropic.APIError ? e.status : '', e instanceof Error ? e.message : e)
    return { ok: false, error: 'upstream' }
  }
}

/** Compteurs : « global » pour les lectures offertes, « gameupc… » pour les codes-barres (jamais mélangés). */
function quota(env: Env, name: 'global' | UpcCounter = 'global') {
  const stub = env.QUOTA.get(env.QUOTA.idFromName(name))
  const call = async <T>(action: 'reserve' | 'refund', key: QuotaKey, caps?: Caps) =>
    (await (await stub.fetch('https://quota/', { method: 'POST', body: JSON.stringify({ action, key, caps }) })).json()) as T
  return {
    reserve: (key: QuotaKey, caps: Caps) => call<Reservation>('reserve', key, caps),
    refund: async (key: QuotaKey) => void (await call('refund', key)),
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (request.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: corsHeaders(allowedOrigin(request.headers.get('Origin'), env)) })
    if (url.pathname === '/sante') return Response.json({ ok: true })
    if (url.pathname === '/lire' && request.method === 'POST') {
      const q = quota(env)
      return handleRead(request, env, prompts as Prompts, {
        verifyTurnstile: (token, ip) => verifyTurnstile(env, token, ip),
        reserve: q.reserve,
        refund: q.refund,
        callClaude: (params) => callClaude(env, params),
        hashIp: (ip, day) => hashIp(ip, day, env.IP_SALT || env.TURNSTILE_SECRET),
        now: () => new Date(),
      })
    }
    const board = /^\/jeu-de-societe\/([^/]+)(?:\/([^/]+))?$/.exec(url.pathname)
    if (board) {
      const [, code, game] = board
      const deps: UpcDeps = {
        fetch: (u, init) => fetch(u, init),
        reserve: (counter, key, caps) => quota(env, counter).reserve(key, caps),
        hashIp: (ip, day) => hashIp(ip, day, env.IP_SALT || env.TURNSTILE_SECRET),
        now: () => new Date(),
      }
      if (game && request.method === 'POST') return handleBoardChoice(request, env, code, game, deps)
      if (!game && request.method === 'GET') {
        if (code === 'etat') return handleBoardStatus(env, deps)
        if (code === 'reveil') return handleBoardWarmup(request, env, deps)
        return handleBoardCode(request, env, code, deps)
      }
    }
    return new Response('Not found', { status: 404 })
  },
}
