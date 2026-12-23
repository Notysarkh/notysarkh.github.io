import type { Caps, QuotaKey, Reservation } from './quota'
import { allowedOrigin, corsHeaders } from './relay'
import type { Env } from './types'

// Jeux de société par leur code-barres : le relais interroge GameUPC (gameupc.com) à la place de l'appli.
// La clé et l'adresse se changent donc ici, sans mettre à jour l'appli. En cas de coupure, le relais le dit
// (« off ») et l'appli passe toute seule aux autres bases.

/**
 * Clé de démonstration PUBLIQUE, publiée par GameUPC (gameupc.com/demo.py) : ce n'est pas un secret.
 * Provisoire, en attendant la clé de Mediamwa (secret GAMEUPC_KEY chez Cloudflare, jamais ici).
 */
const DEMO_KEY = 'test_test_test_test_test'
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
/** off : GameUPC coupé ou clé refusée ; busy : trop de demandes ; upstream : panne ou réponse illisible. */
export type UpcError = 'origin' | 'bad_request' | 'off' | 'busy' | 'upstream'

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

export interface UpcDeps {
  fetch(url: string, init: RequestInit): Promise<Response>
  reserve(key: QuotaKey, caps: Caps): Promise<Reservation>
  hashIp(ip: string, day: string): Promise<string>
  now(): Date
}

/** GET /jeu-de-societe/<code-barres> ; `?titre=` : chercher ce titre quand le code ne suffit pas. */
export async function handleBoardCode(request: Request, env: Env, code: string, deps: UpcDeps): Promise<Response> {
  const origin = allowedOrigin(request.headers.get('Origin'), env)
  const cors = corsHeaders(origin)
  const fail = (error: UpcError, status: number) => Response.json({ error }, { status, headers: cors })
  if (!origin) return fail('origin', 403)
  if (!/^\d{8,14}$/.test(code)) return fail('bad_request', 400)
  const title = new URL(request.url).searchParams.get('titre')?.trim() ?? ''
  if (title.length > 100) return fail('bad_request', 400)
  // Adresse vide dans wrangler.toml : GameUPC est coupé volontairement.
  if (!env.GAMEUPC_URL) return fail('off', 503)
  const day = deps.now().toISOString().slice(0, 10)
  const ipHash = await deps.hashIp(request.headers.get('CF-Connecting-IP') ?? '', day)
  // Plafonds par réseau et par jour (pas par appareil) : ne jamais abuser d'un service gratuit.
  const caps: Caps = { device: Number.MAX_SAFE_INTEGER, ip: Number(env.GAMEUPC_IP_DAILY) || 300, daily: Number(env.GAMEUPC_DAILY) || 1500 }
  const seat = await deps.reserve({ device: 'codes', ipHash, day }, caps)
  if (!seat.ok) return fail('busy', 429)
  try {
    const search = title ? `?search=${encodeURIComponent(title)}` : ''
    const res = await deps.fetch(`${env.GAMEUPC_URL}/${code}${search}`, {
      headers: { 'x-api-key': env.GAMEUPC_KEY || DEMO_KEY },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.status === 401 || res.status === 403) return fail('off', 503)
    if (res.status === 429) return fail('busy', 429)
    const answer = res.ok ? readGameUpc(await res.json()) : undefined
    if (!answer) return fail('upstream', 502)
    return Response.json(answer, { headers: { ...cors, 'Cache-Control': 'private, max-age=86400' } })
  } catch (e) {
    console.error('GameUPC', e instanceof Error ? e.message : e)
    return fail('upstream', 502)
  }
}
