import type { DurableObjectState, DurableObjectStorage } from './types'

// Compteurs des lectures offertes. Un seul objet (« global ») pour tout le relais : les demandes passent une par une,
// donc deux lectures simultanées ne peuvent pas dépasser un plafond.
// - par appareil : DEVICE_CAP lectures, pour toujours (l'identifiant est créé par l'appli, sur l'appareil) ;
// - par réseau : IP_DAILY_CAP par jour (adresse IP hachée avec un sel du jour : illisible et effacée le lendemain) ;
// - au total : DAILY_CAP par jour, tous appareils confondus.
// Le plafond de dépense mensuel de l'espace de travail Anthropic reste le filet final.

export interface Caps {
  device: number
  ip: number
  daily: number
}

export interface QuotaKey {
  device: string
  ipHash: string
  day: string
}

export type Reservation = { ok: true; remaining: number } | { ok: false; reason: 'used' | 'network' | 'paused'; remaining: number }

const deviceKey = (k: QuotaKey) => `d:${k.device}`
const ipKey = (k: QuotaKey) => `i:${k.day}:${k.ipHash}`
const dayKey = (k: QuotaKey) => `t:${k.day}`

/** Réserve une lecture (avant d'appeler Claude). */
export async function reserve(storage: DurableObjectStorage, k: QuotaKey, caps: Caps): Promise<Reservation> {
  await forgetOldDays(storage, k.day)
  const used = (await storage.get<number>(deviceKey(k))) ?? 0
  if (used >= caps.device) return { ok: false, reason: 'used', remaining: 0 }
  const remaining = caps.device - used
  if (((await storage.get<number>(dayKey(k))) ?? 0) >= caps.daily) return { ok: false, reason: 'paused', remaining }
  if (((await storage.get<number>(ipKey(k))) ?? 0) >= caps.ip) return { ok: false, reason: 'network', remaining }
  await bump(storage, deviceKey(k), 1)
  await bump(storage, dayKey(k), 1)
  await bump(storage, ipKey(k), 1)
  return { ok: true, remaining: remaining - 1 }
}

/** Rend une lecture réservée quand Claude n'a pas pu lire (panne, surcharge) : elle n'a rien coûté. */
export async function refund(storage: DurableObjectStorage, k: QuotaKey): Promise<number> {
  await bump(storage, deviceKey(k), -1)
  await bump(storage, dayKey(k), -1)
  await bump(storage, ipKey(k), -1)
  return (await storage.get<number>(deviceKey(k))) ?? 0
}

async function bump(storage: DurableObjectStorage, key: string, by: number): Promise<void> {
  const next = Math.max(0, ((await storage.get<number>(key)) ?? 0) + by)
  await storage.put(key, next)
}

/** Efface les compteurs des jours passés (réseaux et total du jour). Les compteurs d'appareils restent. */
async function forgetOldDays(storage: DurableObjectStorage, day: string): Promise<void> {
  if ((await storage.get<string>('lastDay')) === day) return
  for (const prefix of ['i:', 't:']) {
    const old = [...(await storage.list<number>({ prefix })).keys()].filter((key) => !key.startsWith(`${prefix}${day}`))
    if (old.length) await storage.delete(old)
  }
  await storage.put('lastDay', day)
}

/** L'objet Cloudflare qui garde les compteurs (appelé par le relais, jamais directement depuis internet). */
export class DemoQuota {
  private storage: DurableObjectStorage
  constructor(state: DurableObjectState) {
    this.storage = state.storage
  }

  async fetch(request: Request): Promise<Response> {
    const { action, key, caps } = (await request.json()) as { action: 'reserve' | 'refund'; key: QuotaKey; caps: Caps }
    if (action === 'reserve') return Response.json(await reserve(this.storage, key, caps))
    return Response.json({ used: await refund(this.storage, key) })
  }
}

/** Stockage en mémoire, pour les tests (même interface que celui de Cloudflare). */
export function memoryStorage(): DurableObjectStorage & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>()
  return {
    data,
    get: async <T>(key: string) => data.get(key) as T | undefined,
    put: async (key, value) => void data.set(key, value),
    delete: async (keys) => keys.filter((key) => data.delete(key)).length,
    list: async <T>({ prefix }: { prefix: string }) => new Map([...data].filter(([key]) => key.startsWith(prefix)) as [string, T][]),
  }
}
