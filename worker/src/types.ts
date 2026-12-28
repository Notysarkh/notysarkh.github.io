// Types minimaux de Cloudflare Workers utilisés par le relais (sans dépendre du paquet de types complet).

export interface DurableObjectStorage {
  get<T>(key: string): Promise<T | undefined>
  put(key: string, value: unknown): Promise<void>
  delete(keys: string[]): Promise<number>
  list<T>(options: { prefix: string }): Promise<Map<string, T>>
}

export interface DurableObjectState {
  storage: DurableObjectStorage
}

interface DurableObjectStub {
  fetch(url: string, init?: RequestInit): Promise<Response>
}

interface DurableObjectNamespace {
  idFromName(name: string): unknown
  get(id: unknown): DurableObjectStub
}

export interface Env {
  QUOTA: DurableObjectNamespace
  ANTHROPIC_API_KEY: string
  TURNSTILE_SECRET: string
  IP_SALT?: string
  /** Tests en local seulement : faux service Anthropic. */
  ANTHROPIC_BASE_URL?: string
  DEVICE_CAP?: string
  IP_DAILY_CAP?: string
  DAILY_CAP?: string
  ALLOWED_ORIGINS?: string
  /** GameUPC (jeux de société par code-barres) : adresse de production (vide = coupé), clé secrète, plafonds par jour. */
  GAMEUPC_URL?: string
  GAMEUPC_KEY?: string
  GAMEUPC_IP_DAILY?: string
  GAMEUPC_DAILY?: string
}

export type Media = 'jeu' | 'livre' | 'cd' | 'video' | 'societe'

/** Une ligne lue par Claude (même forme que la sortie structurée de l'appli). */
export interface RawSeen {
  title: string
  creator: string
  format: string
  volume: string
  confidence: 'haute' | 'moyenne' | 'basse'
}

/** Pourquoi une lecture offerte est refusée ou a échoué (l'appli traduit chaque cas en message clair). */
export type DemoError = 'bad_request' | 'origin' | 'robot' | 'used' | 'network' | 'paused' | 'busy' | 'refusal' | 'too_many' | 'upstream'
