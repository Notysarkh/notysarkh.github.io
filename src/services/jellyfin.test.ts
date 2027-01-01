import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Cd } from '../db/types'
import { command, findAtHome, finishLink, listPlayers, playOn, startLink, unlink } from './jellyfin'
import { settings } from './settings'

// Jellyfin : réponses simulées, copiées d'un vrai serveur 12.4 (aucune vraie collection).

const { request } = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('@capacitor/core', async (original) => ({ ...(await original<object>()), CapacitorHttp: { request } }))

let replies: Record<string, { status?: number; data?: unknown }> = {}
request.mockImplementation(async ({ url }: { url: string }) => {
  const path = new URL(url).pathname
  if (!(path in replies)) throw new Error('réseau')
  return { status: 200, ...replies[path] }
})
const TOKEN = 'local-test-placeholder'
const film = { id: 'a', title: 'TEST Film', artist: '', media: 'video', tmdbId: 'movie:1' } as unknown as Cd
const START = {
  '/System/Info/Public': { data: { ServerName: 'maison', Version: '12.4.0' } },
  '/QuickConnect/Enabled': { data: true },
  '/QuickConnect/Initiate': { data: { Code: '123456', Secret: 'S' } },
}

async function link() {
  replies = {
    ...START,
    '/QuickConnect/Connect': { data: { Authenticated: true } },
    '/Users/AuthenticateWithQuickConnect': { data: { AccessToken: TOKEN, User: { Id: 'u', Name: 'test' } } },
  }
  await finishLink(await startLink('192.168.1.20'))
}

afterEach(async () => {
  replies = {}
  await unlink()
  request.mockClear()
})

describe('Jellyfin', () => {
  it('se relie par un code, sans mot de passe', async () => {
    replies = { ...START, '/QuickConnect/Connect': { data: { Authenticated: false } } }
    const pending = await startLink('192.168.1.20')
    expect(pending).toMatchObject({ code: '123456', server: 'maison' })
    expect(await finishLink(pending)).toBe(false)
    expect(settings.jellyfin).toBeNull()
    await link()
    expect(settings.jellyfin).toMatchObject({ url: 'http://192.168.1.20:8096', token: TOKEN, userId: 'u', user: 'test' })
  })

  it('dit ce qui ne va pas, sans jamais montrer le jeton', async () => {
    await expect(startLink('192.168.1.20')).rejects.toThrow('ne répond pas')
    replies = { ...START, '/QuickConnect/Enabled': { data: false } }
    await expect(startLink('192.168.1.20')).rejects.toThrow('Connexion rapide')
    replies = { '/System/Info/Public': { data: '<html>' } }
    await expect(startLink('192.168.1.20')).rejects.toThrow('pas un serveur Jellyfin')
    await link()
    replies = { '/Items': { status: 401 } }
    const error = await findAtHome(film).catch((e: Error) => e.message)
    expect(error).toContain('reconnecte-le')
    expect(error).not.toContain(TOKEN)
  })

  it('trouve le film, le lance et le commande', async () => {
    await link()
    replies = {
      '/Items': { data: { Items: [{ Id: 'f', Type: 'Movie', Name: 'Autre', ProviderIds: { Tmdb: '1' } }] } },
      '/Sessions': { data: [{ Id: 's', DeviceId: 'tv', DeviceName: 'Salon', SupportsRemoteControl: true, PlayableMediaTypes: ['Video'] }] },
      '/Sessions/s/Playing': { status: 204, data: '' },
      '/Sessions/s/Playing/Stop': { status: 204, data: '' },
    }
    expect((await findAtHome(film))?.first.id).toBe('f')
    expect((await listPlayers(film)).map((p) => p.name)).toEqual(['Salon'])
    await playOn('s', 'f')
    expect(request.mock.lastCall![0].url).toContain('/Sessions/s/Playing?playCommand=PlayNow&itemIds=f')
    await command('s', 'Stop')
    // Le jeton voyage dans l'en-tête, jamais dans l'adresse.
    for (const [r] of request.mock.calls) expect(r.url).not.toContain(TOKEN)
    expect(request.mock.lastCall![0].headers.Authorization).toContain(TOKEN)
  })

  it('film ajouté depuis dans Jellyfin : la bibliothèque est relue', async () => {
    await link()
    replies = { '/Items': { data: { Items: [] } } }
    expect(await findAtHome(film)).toBeUndefined()
    replies = { '/Items': { data: { Items: [{ Id: 'f', Type: 'Movie', ProviderIds: { Tmdb: '1' } }] } } }
    expect((await findAtHome(film))?.first.id).toBe('f')
  })

  it('série : ses épisodes, en commençant par la saison de la fiche', async () => {
    await link()
    replies = {
      '/Items': { data: { Items: [{ Id: 's', Type: 'Series', Name: 'TEST Série' }] } },
      '/Shows/s/Episodes': {
        data: {
          Items: [
            { Id: 'e1', Name: 'Un', ParentIndexNumber: 1, IndexNumber: 1 },
            { Id: 'e2', Name: 'Un', ParentIndexNumber: 2, IndexNumber: 1 },
          ],
        },
      },
    }
    const season = { ...film, title: 'TEST Série, saison 2', tmdbId: undefined } as Cd
    expect(await findAtHome(season)).toMatchObject({ first: { id: 'e2', season: 2 }, choices: [{ id: 'e1' }, { id: 'e2' }] })
  })
})
