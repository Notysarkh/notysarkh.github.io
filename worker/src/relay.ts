import type { Caps, QuotaKey, Reservation } from './quota'
import type { DemoError, Env, Media, RawSeen } from './types'

// Le relais du mode démo : il lit une photo avec Claude Haiku, avec la clé de Mediamwa, pour un appareil sans clé.
// (« page » : une page de liste scannée, dont il recopie les lignes.)
// Il ne sait faire que ça : la demande à Claude est construite ici, avec les consignes figées de l'appli
// (prompts.json). L'appli n'envoie que la photo, l'univers et la console choisie. Aucune photo n'est gardée.

export const MODEL = 'claude-haiku-5-5'
/** Photo réduite par l'appli à 1 568 px : environ 0,5 Mo. Au-delà de 3 Mo (en base64), la demande est refusée. */
const MAX_IMAGE = 3_000_000
const MEDIA: Media[] = ['jeu', 'livre', 'cd', 'video', 'societe']

export interface Prompts {
  prompts: Record<Media, { system: string; question: string }>
  platforms: Record<string, string>
  /** Page de liste (PDF scanné) : consignes, forme et taille de la réponse. */
  pages: { prompts: Record<Media, { system: string; question: string }>; schema: Record<string, unknown>; maxTokens: number }
}

export interface ReadRequest {
  device: string
  token: string
  media: Media
  hint?: string
  /** Page de liste, et non photo d'objets. */
  page?: boolean
  mediaType: 'image/jpeg' | 'image/png'
  image: string
}

/** Vérifie la demande de l'appli. Renvoie la demande propre, ou undefined si elle est invalide. */
export function parseReadRequest(body: unknown, p: Prompts): ReadRequest | undefined {
  if (!body || typeof body !== 'object') return undefined
  const b = body as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const device = str(b.device)
  const token = str(b.token)
  const media = str(b.media) as Media
  const hint = str(b.hint)
  const mediaType = str(b.mediaType)
  const image = str(b.image)
  if (!/^[\w-]{8,64}$/.test(device) || !token || token.length > 4096) return undefined
  if (!MEDIA.includes(media)) return undefined
  if (b.page !== undefined && b.page !== true) return undefined
  if (hint && !(media === 'jeu' && Object.hasOwn(p.platforms, hint))) return undefined
  if (mediaType !== 'image/jpeg' && mediaType !== 'image/png') return undefined
  if (!image || image.length > MAX_IMAGE || !/^[A-Za-z0-9+/]+=*$/.test(image)) return undefined
  return { device, token, media, ...(hint ? { hint } : {}), ...(b.page ? { page: true } : {}), mediaType, image }
}

/** Forme de la réponse imposée à Claude (identique à celle de l'appli). */
export const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          creator: { type: 'string' },
          format: { type: 'string' },
          volume: { type: 'string' },
          confidence: { type: 'string', enum: ['haute', 'moyenne', 'basse'] },
        },
        required: ['title', 'creator', 'format', 'volume', 'confidence'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
} as const

/** La demande envoyée à Claude : modèle, consignes et taille de réponse imposés par le relais. */
export function claudeParams(r: ReadRequest, p: Prompts) {
  const prompt = r.page ? p.pages.prompts[r.media] : p.prompts[r.media]
  const hint = r.hint ? ` Les jeux photographiés sont probablement sur ${p.platforms[r.hint]} (sauf indice contraire).` : ''
  return {
    model: MODEL,
    max_tokens: r.page ? p.pages.maxTokens : 8000,
    output_config: {
      effort: 'low' as const,
      format: { type: 'json_schema' as const, schema: r.page ? p.pages.schema : (OUTPUT_SCHEMA as Record<string, unknown>) },
    },
    system: prompt.system,
    messages: [
      {
        role: 'user' as const,
        content: [
          { type: 'image' as const, source: { type: 'base64' as const, media_type: r.mediaType, data: r.image } },
          { type: 'text' as const, text: `${prompt.question}${hint}` },
        ],
      },
    ],
  }
}

/** Lignes lues dans la réponse de Claude (texte JSON), en ne gardant que des lignes bien formées. */
export function parseItems(text: string): RawSeen[] | undefined {
  try {
    const parsed = JSON.parse(text) as { items?: unknown }
    if (!Array.isArray(parsed.items)) return undefined
    return parsed.items
      .filter((i): i is RawSeen => {
        const x = i as Record<string, unknown>
        return (
          !!x &&
          ['title', 'creator', 'format', 'volume'].every((k) => typeof x[k] === 'string') &&
          ['haute', 'moyenne', 'basse'].includes(x.confidence as string)
        )
      })
      .map(({ title, creator, format, volume, confidence }) => ({ title, creator, format, volume, confidence }))
  } catch {
    return undefined
  }
}

/** Lignes d'une page de liste : seulement des champs attendus, en texte. */
export function parseRows(text: string, p: Prompts): Record<string, string>[] | undefined {
  const fields = (p.pages.schema as { properties: { rows: { items: { required: string[] } } } }).properties.rows.items.required
  try {
    const parsed = JSON.parse(text) as { rows?: unknown }
    if (!Array.isArray(parsed.rows)) return undefined
    return parsed.rows
      .filter((r): r is Record<string, string> => !!r && fields.every((f) => typeof (r as Record<string, unknown>)[f] === 'string'))
      .map((r) => Object.fromEntries(fields.map((f) => [f, r[f]])))
  } catch {
    return undefined
  }
}

/** Ce que renvoie l'appel à Claude, ramené à l'essentiel. */
export type ClaudeResult = { ok: true; stop: string; text: string } | { ok: false; error: 'paused' | 'busy' | 'upstream' }

export interface Deps {
  verifyTurnstile(token: string, ip: string): Promise<boolean>
  reserve(key: QuotaKey, caps: Caps): Promise<Reservation>
  refund(key: QuotaKey): Promise<void>
  callClaude(params: ReturnType<typeof claudeParams>): Promise<ClaudeResult>
  hashIp(ip: string, day: string): Promise<string>
  now(): Date
}

export function caps(env: Env): Caps {
  const n = (v: string | undefined, d: number) => (Number.isFinite(Number(v)) && v ? Number(v) : d)
  return { device: n(env.DEVICE_CAP, 7), ip: n(env.IP_DAILY_CAP, 20), daily: n(env.DAILY_CAP, 300) }
}

export function allowedOrigin(origin: string | null, env: Env): string | undefined {
  const list = (env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim())
  return origin && list.includes(origin) ? origin : undefined
}

export function corsHeaders(origin: string | undefined): Record<string, string> {
  return origin
    ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'content-type',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      }
    : { Vary: 'Origin' }
}

/** Réponse d'erreur : un code court, que l'appli traduit. */
function fail(error: DemoError, status: number, cors: Record<string, string>, remaining?: number): Response {
  return Response.json({ error, ...(remaining !== undefined ? { remaining } : {}) }, { status, headers: cors })
}

/** POST /lire : une lecture offerte. */
export async function handleRead(request: Request, env: Env, p: Prompts, deps: Deps): Promise<Response> {
  const origin = allowedOrigin(request.headers.get('Origin'), env)
  const cors = corsHeaders(origin)
  if (!origin) return fail('origin', 403, cors)
  // Réception de la photo : le relais démarre dès l'en-tête reçu, la photo arrive ensuite (réseau mobile faible = lent).
  const tBody = Date.now()
  const body = await request.json().catch(() => undefined)
  const upload = Date.now() - tBody
  const r = parseReadRequest(body, p)
  if (!r) return fail('bad_request', 400, cors)
  const ip = request.headers.get('CF-Connecting-IP') ?? ''
  const day = deps.now().toISOString().slice(0, 10)
  const t0 = Date.now()
  // Vérification anti-robot et réservation en même temps (gain de temps) ; la réservation est rendue si c'est un robot.
  const key: QuotaKey = { device: r.device, ipHash: await deps.hashIp(ip, day), day }
  const [human, seat] = await Promise.all([deps.verifyTurnstile(r.token, ip), deps.reserve(key, caps(env))])
  if (!human) {
    if (seat.ok) await deps.refund(key)
    return fail('robot', 403, cors)
  }
  if (!seat.ok) return fail(seat.reason, 429, cors, seat.remaining)
  const t1 = Date.now()

  const res = await deps.callClaude(claudeParams(r, p))
  const timing = { upload, check: t1 - t0, claude: Date.now() - t1 }
  if (!res.ok) {
    // Rien n'a été lu (panne, surcharge, plafond de dépense atteint) : la lecture est rendue.
    await deps.refund(key)
    return fail(res.error, res.error === 'busy' ? 429 : 503, cors, seat.remaining + 1)
  }
  if (res.stop === 'refusal') return fail('refusal', 422, cors, seat.remaining)
  if (res.stop === 'max_tokens') return fail('too_many', 422, cors, seat.remaining)
  const read = r.page ? { rows: parseRows(res.text, p) } : { items: parseItems(res.text) }
  if (!Object.values(read)[0]) return fail('upstream', 502, cors, seat.remaining)
  // timing : durées en millisecondes (réception de la photo, vérifications, lecture par Claude), affichées dans le Diagnostic de l'appli.
  return Response.json({ ...read, remaining: seat.remaining, timing }, { headers: cors })
}

/** Adresse IP hachée avec un sel secret et la date : impossible de retrouver l'adresse, ni de relier deux jours. */
export async function hashIp(ip: string, day: string, salt: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${day}|${ip}`))
  return [...new Uint8Array(bytes)]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}
