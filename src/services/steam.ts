import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { t } from '../i18n'
import type { ListTable } from './listFile'
import { settings } from './settings'

// Mes jeux Steam, lus en direct avec ma propre clé (API officielle de Valve, « GetOwnedGames »).
// La clé et l'identifiant restent sur l'appareil et ne partent que chez Steam. Dans les applis seulement :
// un navigateur n'a pas le droit de lire les réponses de Steam depuis un autre site.

const API = 'https://api.steampowered.com'

export const steamAvailable = (): boolean => Capacitor.isNativePlatform()
export const hasSteamKey = (): boolean => !!settings.steamKey.trim()

/** Ce qui est tapé (numéro, lien du profil, ou nom choisi dans le lien) : le numéro à 17 chiffres, ou le nom à chercher. */
export function steamProfile(text: string): { id: string } | { name: string } | undefined {
  const raw = text.trim()
  const link = raw.match(/steamcommunity\.com\/(?:profiles|id)\/([^/?#\s]+)/i)?.[1]
  const value = link ?? raw
  if (/^7656\d{13}$/.test(value)) return { id: value }
  return /^[\w-]{2,64}$/.test(value) ? { name: value } : undefined
}

async function get(path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  if (navigator.onLine === false) throw new Error(t('Pas de connexion internet.'))
  // (l'adresse contient la clé : elle ne va dans aucun message d'erreur)
  const r = await CapacitorHttp.get({
    url: `${API}/${path}/?${new URLSearchParams({ key: settings.steamKey.trim(), format: 'json', ...params })}`,
    responseType: 'json',
    connectTimeout: 15_000,
    readTimeout: 30_000,
  }).catch(() => {
    throw new Error(t('Steam ne répond pas : réessaie dans un moment.'))
  })
  if (r.status === 401 || r.status === 403) throw new Error(t('Steam refuse la clé : vérifie-la.'))
  if (r.status < 200 || r.status >= 300) throw new Error(t('Steam ne répond pas : réessaie dans un moment.'))
  let data: unknown = r.data
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data)
    } catch {
      data = undefined
    }
  }
  const response = (data as { response?: unknown } | undefined)?.response
  return response && typeof response === 'object' ? (response as Record<string, unknown>) : {}
}

const byName = (name: string) => get('ISteamUser/ResolveVanityURL/v1', { vanityurl: name })

export async function testSteamKey(): Promise<boolean> {
  try {
    await byName('steam')
    return true
  } catch {
    return false
  }
}

async function steamId(profile: string): Promise<string> {
  const p = steamProfile(profile)
  if (p && 'id' in p) return p.id
  const id = p && (await byName(p.name)).steamid
  if (typeof id !== 'string') throw new Error(t('Profil Steam introuvable : colle le lien de ta page de profil.'))
  return id
}

export const STEAM_HEADERS = ['Steam appid', 'Name', 'Platform', 'Status', 'Photo']

/** Mes jeux, sous la forme d'une liste à importer (rien n'est ajouté sans validation). */
export async function readSteam(profile: string): Promise<ListTable> {
  const r = await get('IPlayerService/GetOwnedGames/v1', {
    steamid: await steamId(profile),
    include_appinfo: 'true',
    include_played_free_games: 'false',
  })
  // Profil privé : Steam répond sans erreur, mais sans liste.
  if (!Array.isArray(r.games))
    throw new Error(t('Steam ne montre pas tes jeux : dans ton profil, Confidentialité, mets « Détails des jeux » sur Public.'))
  const games = (r.games as { appid?: unknown; name?: unknown; playtime_forever?: unknown }[])
    .filter(
      (g): g is { appid: number; name: string; playtime_forever?: number } => typeof g.appid === 'number' && typeof g.name === 'string',
    )
    .sort((a, b) => a.name.localeCompare(b.name))
  if (!games.length) throw new Error(t('Aucun jeu sur ce compte Steam.'))
  return {
    headers: STEAM_HEADERS,
    rows: games.map((g) => [
      String(g.appid),
      g.name,
      'PC',
      // Du temps de jeu ne dit pas si le jeu est en cours ou fini : on ne note que « jamais joué ».
      g.playtime_forever === 0 ? 'jamais' : '',
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.appid}/library_600x900.jpg`,
    ]),
  }
}
