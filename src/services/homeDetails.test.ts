import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Cd } from '../db/types'
import type { JellyfinItem } from '../lib/jellyfin'
import { settings } from './settings'

const server = vi.hoisted(() => ({ items: [] as unknown[], sent: [] as unknown[][], down: false, asked: 0 }))
vi.mock('./jellyfin', () => ({
  jellyfinAvailable: () => true,
  homeItems: async () => {
    server.asked++
    if (server.down) throw new Error('éteint')
    return server.items
  },
  withTexts: async (id: string) => (server.items as JellyfinItem[]).find((i) => i.Id === id),
  seasonWithText: async (_id: string, n: number) => ({ Id: `s${n}`, Overview: n === 2 ? 'Texte de la saison 2' : '' }),
  posterOf: async () => 'data:image/jpeg;base64,AA',
  sendPlayed: async (...a: unknown[]) => void server.sent.push(['vu', ...a]),
  takePlayedBack: async (...a: unknown[]) => void server.sent.push(['annule', ...a]),
}))
const { homeDetails, sendSeen } = await import('./homeDetails')

const cd = (more: Partial<Cd>) => ({ id: 'a', media: 'video', title: 'TEST Film', artist: 'x', genres: [], ...more }) as unknown as Cd
const film = (UserData = {}): JellyfinItem => ({
  Id: 'f',
  Type: 'Movie',
  Name: 'TEST Film',
  Overview: 'Un phare.',
  People: [
    { Name: 'Ana', Type: 'Actor' },
    { Name: 'Hugo', Type: 'Director' },
  ],
  UserData,
})

beforeEach(() => {
  Object.assign(server, { items: [film({ PlaybackPositionTicks: 5 })], sent: [], down: false, asked: 0 })
  settings.jellyfin = { url: 'http://x', token: 'local-test-placeholder', userId: 'u', server: 's', user: 't', device: 'd' }
  settings.jellyfinSeen = null
})

describe('ce que Jellyfin sait d’une fiche', () => {
  it('film : son texte, ses acteurs sans le réalisateur, pas vu', async () => {
    expect(await homeDetails(cd({}))).toEqual({ id: 'f', synopsis: 'Un phare.', actors: ['Ana'], played: false, position: 5 })
  })
  it('saison : son texte à elle, sinon celui de la série ; pas de « Vu » à envoyer', async () => {
    server.items = [{ Id: 'h', Type: 'Series', Name: 'Halte', Overview: 'La série' }]
    const season = (n: number) => homeDetails(cd({ title: `Halte, saison ${n}`, series: 'Halte', seasons: [n] }))
    expect(await season(2)).toMatchObject({ id: 's2', synopsis: 'Texte de la saison 2' })
    expect(await season(1)).toMatchObject({ synopsis: 'La série' })
    expect((await season(1))!.played).toBeUndefined()
  })
  it('un coffret n’a pas le texte d’un seul de ses films', async () => {
    expect(await homeDetails(cd({ boxSet: true, contents: ['TEST Film', 'Autre'] }))).toBeUndefined()
  })
})

it('« Vu » envoyé : avec sa date, retenu pour ne pas revenir tout seul, et « Annuler » rend la position', async () => {
  settings.jellyfinSeen = { auto: true, handled: { b: 1 } }
  const undo = await sendSeen('a', (await homeDetails(cd({})))!, 1000)
  expect(server.sent).toEqual([['vu', 'f', 1000]])
  expect(settings.jellyfinSeen).toEqual({ auto: true, handled: { a: 1000, b: 1 } })
  await undo()
  expect(server.sent.at(-1)).toEqual(['annule', 'f', 5])
  expect(settings.jellyfinSeen).toEqual({ auto: true, handled: { b: 1 } })
})

it('serveur éteint : aucune erreur, et il n’est pas redemandé à chaque fiche', async () => {
  server.down = true
  expect(await homeDetails(cd({}))).toBeUndefined()
  await homeDetails(cd({ id: 'b' }))
  expect(server.asked).toBe(1)
})
