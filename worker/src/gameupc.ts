import type { Caps, QuotaKey, Reservation } from './quota'
import { allowedOrigin, corsHeaders } from './relay'
import type { Env } from './types'

// Jeux de société par leur code-barres : le relais interroge GameUPC (gameupc.com) à la place de l'appli.
// La clé et l'adresse se changent donc ici, sans mettre à jour l'appli. En cas de coupure, le relais le dit
// (« off ») et l'appli passe toute seule aux autres bases.

/**
 * Clé de démonstration PUBLIQUE, publiée par GameUPC (gameupc.com/demo.py) : ce n'est pas un secret.
 * Elle ne marche qu'avec leur base de test. Recours quand la clé de Mediamwa (secret GAMEUPC_KEY chez Cloudflare,
 * jamais ici) n'est pas encore saisie, ou qu'elle est refusée.
 */
const DEMO = { base: 'https://api.gameupc.com/test', key: 'test_test_test_test_test' }
/** Pour GameUPC, Mediamwa est un seul contributeur : rien ne distingue ses utilisateurs. */
const CONTRIBUTOR = 'mediamwa'
/** GameUPC demande de rester sous 30 demandes par minute environ (tous utilisateurs confondus). */
const PER_MINUTE = 30
/** Choix renvoyés à GameUPC, par réseau et au total, par jour : un abus ne doit pas pouvoir abîmer leur base. */
const CHOICES: Caps = { device: Number.MAX_SAFE_INTEGER, ip: 60, daily: 500 }
/** Au-delà, l'utilisateur attend pour rien : l'appli passe aux autres bases. */
const TIMEOUT_MS = 8000
const MAX_GAMES = 8

export interface UpcGame {
  /** Identifiant BoardGameGeek. */
  id: string
  name: string
  year?: number
  image?: string
  /** Confiance de GameUPC, de 0 à 100. */
  confidence: number
}
export interface UpcAnswer {
  /** Correspondance validée par la communauté de GameUPC (sinon : des propositions, à choisir). */
  verified: boolean
  name?: string
  games: UpcGame[]
}
/**
 * off : GameUPC coupé ou clé refusée ; busy : plafond du jour atteint ;
 * slow : trop de demandes cette minute ; upstream : panne ou réponse illisible.
 */
export type UpcError = 'origin' | 'bad_request' | 'off' | 'busy' | 'slow' | 'upstream'

/** Garde l'essentiel de la réponse de GameUPC, en ne faisant confiance à aucun champ. */
export function readGameUpc(data: unknown): UpcAnswer | undefined {
  if (!data || typeof data !== 'object') return undefined
  const d = data as Record<string, unknown>
  if (d.bgg_info !== undefined && !Array.isArray(d.bgg_info)) return undefined
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : undefined)
  const games = ((d.bgg_info ?? []) as Record<string, unknown>[]).flatMap((g): UpcGame[] => {
    const id = String(g?.id ?? '')
    const name = text(g?.name)
    const confidence = Number(g?.confidence) || 0
    // Confiance nulle : du remplissage, sans rapport avec la boîte.
    if (!/^\d{1,9}$/.test(id) || !name || confidence <= 0) return []
    const year = Number(g.published)
    const image = text(g.thumbnail_url)
    return [
      {
        id,
        name,
        confidence,
        ...(year > 1800 ? { year } : {}),
        ...(image?.startsWith('https://cf.geekdo-images.com/') ? { image: g.thumbnail_url as string } : {}),
      },
    ]
  })
  games.sort((a, b) => b.confidence - a.confidence)
  const name = text(d.name)
  return { verified: d.bgg_info_status === 'verified' && games.length > 0, ...(name ? { name } : {}), games: games.slice(0, MAX_GAMES) }
}

export type UpcCounter = 'gameupc' | 'gameupc-minute' | 'gameupc-choix'

export interface UpcDeps {
  fetch(url: string, init: RequestInit): Promise<Response>
  /** Compteurs séparés : demandes du jour, demandes de la minute, choix du jour. */
  reserve(counter: UpcCounter, key: QuotaKey, caps: Caps): Promise<Reservation>
  hashIp(ip: string, day: string): Promise<string>
  now(): Date
}

/** Un appel à GameUPC : base de production avec la clé de Mediamwa, sinon base de test avec la clé publique. */
async function ask(env: Env, deps: UpcDeps, path: string): Promise<Response> {
  const get = (base: string, key: string) =>
    deps.fetch(`${base}${path}`, { headers: { 'x-api-key': key }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (env.GAMEUPC_KEY) {
    const res = await get(env.GAMEUPC_URL!, env.GAMEUPC_KEY)
    if (res.status !== 401 && res.status !== 403) return res
    console.error('GameUPC : clé refusée')
  }
  return get(DEMO.base, DEMO.key)
}

/** Une place dans la minute en cours. */
async function thisMinute(deps: UpcDeps): Promise<boolean> {
  const day = deps.now().toISOString().slice(0, 16)
  const all = Number.MAX_SAFE_INTEGER
  return (await deps.reserve('gameupc-minute', { device: 'tous', ipHash: 'tous', day }, { device: all, ip: all, daily: PER_MINUTE })).ok
}

/** GET /jeu-de-societe/<code-barres> ; `?titre=` : chercher ce titre quand le code ne suffit pas. */
export async function handleBoardCode(request: Request, env: Env, code: string, deps: UpcDeps): Promise<Response> {
  const { fail, cors, origin, today } = await open(request, env, deps)
  if (!origin) return fail('origin', 403)
  if (!/^\d{8,14}$/.test(code)) return fail('bad_request', 400)
  const title = new URL(request.url).searchParams.get('titre')?.trim() ?? ''
  if (title.length > 100) return fail('bad_request', 400)
  // Adresse vide dans wrangler.toml : GameUPC est coupé volontairement.
  if (!env.GAMEUPC_URL) return fail('off', 503)
  // Plafonds par réseau et par jour (pas par appareil) : chaque code nouveau coûte de l'argent à GameUPC.
  const caps: Caps = { device: Number.MAX_SAFE_INTEGER, ip: Number(env.GAMEUPC_IP_DAILY) || 300, daily: Number(env.GAMEUPC_DAILY) || 1500 }
  if (!(await thisMinute(deps))) return fail('slow', 429)
  if (!(await deps.reserve('gameupc', today, caps)).ok) return fail('busy', 429)
  try {
    const res = await ask(env, deps, `/upc/${code}${title ? `?search=${encodeURIComponent(title)}` : ''}`)
    if (res.status === 401 || res.status === 403) return fail('off', 503)
    if (res.status === 429) return fail('slow', 429)
    const answer = res.ok ? readGameUpc(await res.json()) : undefined
    if (!answer) return fail('upstream', 502)
    // Pas encore validé : la réponse peut changer dès qu'un utilisateur choisit le bon jeu.
    return Response.json(answer, { headers: { ...cors, 'Cache-Control': answer.verified ? 'private, max-age=86400' : 'no-store' } })
  } catch (e) {
    console.error('GameUPC', e instanceof Error ? e.message : e)
    return fail('upstream', 502)
  }
}

/**
 * POST /jeu-de-societe/<code-barres>/<numéro BoardGameGeek> : le jeu choisi à la main pour un code que GameUPC ne
 * connaissait pas avec certitude. Il est renvoyé à GameUPC (condition de leur clé), qui le propose ensuite à tous.
 * Seulement le code et le numéro du jeu. Un code déjà validé n'est jamais modifié.
 */
export async function handleBoardChoice(request: Request, env: Env, code: string, id: string, deps: UpcDeps): Promise<Response> {
  const { fail, cors, origin, today } = await open(request, env, deps)
  if (!origin) return fail('origin', 403)
  if (!/^\d{8,14}$/.test(code) || !/^[1-9]\d{0,8}$/.test(id)) return fail('bad_request', 400)
  const done = (sent: boolean) => Response.json({ sent }, { headers: cors })
  // Sans la clé de Mediamwa, rien n'est envoyé.
  if (!env.GAMEUPC_URL || !env.GAMEUPC_KEY) return done(false)
  if (!(await thisMinute(deps))) return fail('slow', 429)
  if (!(await deps.reserve('gameupc-choix', today, CHOICES)).ok) return fail('busy', 429)
  const url = `${env.GAMEUPC_URL}/upc/${code}`
  const headers = { 'x-api-key': env.GAMEUPC_KEY }
  try {
    const now = await deps.fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) })
    const known = now.ok ? readGameUpc(await now.json()) : undefined
    if (!known) return fail('upstream', 502)
    if (known.verified) return done(false)
    const res = await deps.fetch(`${url}/bgg_id/${id}`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ user_id: CONTRIBUTOR }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return res.ok ? done(true) : fail('upstream', 502)
  } catch (e) {
    console.error('GameUPC, choix', e instanceof Error ? e.message : e)
    return fail('upstream', 502)
  }
}

/** GET /jeu-de-societe/reveil : GameUPC s'endort quand personne ne l'utilise ; réveillé quand la caméra s'ouvre. */
export async function handleBoardWarmup(request: Request, env: Env, deps: UpcDeps): Promise<Response> {
  const { fail, cors, origin } = await open(request, env, deps)
  if (!origin) return fail('origin', 403)
  if (!env.GAMEUPC_URL) return fail('off', 503)
  if (!(await thisMinute(deps))) return fail('slow', 429)
  const ok = await ask(env, deps, '/warmup').then(
    (res) => res.ok,
    () => false,
  )
  return Response.json({ ok }, { headers: cors })
}

/** GET /jeu-de-societe/etat : page à ouvrir dans un navigateur, pour savoir si la clé saisie chez Cloudflare marche. */
export async function handleBoardStatus(env: Env, deps: UpcDeps): Promise<Response> {
  const say = (text: string) =>
    new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
  if (!env.GAMEUPC_URL) return say('GameUPC est coupé (adresse vide).')
  if (!env.GAMEUPC_KEY) return say('Pas encore de clé : GameUPC répond avec sa base de test.')
  if (!(await thisMinute(deps))) return say('Trop de demandes : réessaie dans une minute.')
  const status = await deps
    .fetch(`${env.GAMEUPC_URL}/warmup`, { headers: { 'x-api-key': env.GAMEUPC_KEY }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    .then(
      (res) => res.status,
      () => 0,
    )
  if (status === 200) return say('Clé acceptée : GameUPC est en production.')
  if (status === 401 || status === 403) return say('Clé refusée : GameUPC répond avec sa base de test. Vérifie la clé chez Cloudflare.')
  return say(`GameUPC ne répond pas pour le moment (${status || 'délai dépassé'}). Réessaie plus tard.`)
}

async function open(request: Request, env: Env, deps: UpcDeps) {
  const origin = allowedOrigin(request.headers.get('Origin'), env)
  const cors = corsHeaders(origin)
  const day = deps.now().toISOString().slice(0, 10)
  const today: QuotaKey = { device: 'codes', ipHash: await deps.hashIp(request.headers.get('CF-Connecting-IP') ?? '', day), day }
  const fail = (error: UpcError, status: number) => Response.json({ error }, { status, headers: cors })
  return { origin, cors, today, fail }
}
