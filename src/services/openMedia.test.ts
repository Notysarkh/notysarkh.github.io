import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TICKS } from '../lib/jellyfin'
import { readHere, watchHere } from './openMedia'
import { settings } from './settings'

// Ouvrir un film ou un livre du serveur dans une appli du téléphone : ce qui part, et ce que Jellyfin apprend au retour.

const { request, video, book } = vi.hoisted(() => ({ request: vi.fn(), video: vi.fn(), book: vi.fn() }))
vi.mock('@capacitor/core', async (original) => ({
  ...(await original<object>()),
  CapacitorHttp: { request },
  registerPlugin: () => ({ video, book, addListener: async () => ({ remove: async () => {} }) }),
}))

const TOKEN = 'local-test-placeholder'
const sent = () => request.mock.calls.map(([o]) => o).filter((o) => o.method === 'POST')
const back = (o: object) => video.mockImplementation(async (asked: object) => ({ ...asked, from: 30_000, ended: false, vlc: false, ...o }))

beforeEach(() => {
  vi.clearAllMocks()
  request.mockResolvedValue({ status: 200, data: '' })
  settings.jellyfin = { url: 'http://192.168.1.20:8096', token: TOKEN, userId: 'u', server: 's', user: 't', device: 'd' }
})

describe('film dans une appli du téléphone', () => {
  it('donne l’adresse sans le jeton, et l’endroit où reprendre en millisecondes', async () => {
    back({ position: 60_000 })
    await watchHere('f', 'TEST Film', 30 * TICKS, 100 * TICKS)
    expect(video).toHaveBeenCalledWith({
      id: 'f',
      // Une adresse neuve à chaque fois : sinon, VLC reprend où lui s'était arrêté.
      url: expect.stringMatching(/^http:\/\/192\.168\.1\.20:8096\/Videos\/f\/stream\?static=true&lecture=\d+$/),
      title: 'TEST Film',
      position: 30_000,
      length: 100_000,
      started: expect.any(Number),
    })
    expect(JSON.stringify(video.mock.calls)).not.toContain(TOKEN)
    // L'essai de l'adresse se fait comme l'autre appli le fera : sans se présenter.
    expect(JSON.stringify(request.mock.calls[0])).not.toContain(TOKEN)
    expect(sent().at(-1)).toMatchObject({ data: { ItemId: 'f', PositionTicks: 60 * TICKS } })
  })

  it('une appli qui ne dit rien, ou zéro, n’efface pas l’endroit où reprendre', async () => {
    for (const position of [-1, 0]) {
      back({ position })
      expect(await watchHere('f', 'TEST Film', 30 * TICKS, 100 * TICKS)).toBe(false)
    }
    expect(sent()).toEqual([])
  })

  it('un film regardé jusqu’au bout est dit fini, même sans position', async () => {
    back({ position: -1, ended: true })
    await watchHere('f', 'TEST Film', 0, 100 * TICKS)
    expect(sent().at(-1).data.PositionTicks).toBe(100 * TICKS)
  })

  it('VLC se tait en fin de film : fini après assez de temps, rien s’il se ferme aussitôt', async () => {
    back({ position: 0, vlc: true, started: Date.now() - 5_000 })
    expect(await watchHere('f', 'TEST Film', 30 * TICKS, 100 * TICKS)).toBe(false)
    back({ position: 0, vlc: true, started: Date.now() - 69_000 })
    await watchHere('f', 'TEST Film', 30 * TICKS, 100 * TICKS)
    expect(sent().at(-1).data.PositionTicks).toBe(100 * TICKS)
    // Une autre appli qui ne dit rien n'a peut-être pas lu le film.
    request.mockClear()
    back({ position: -1, started: Date.now() - 69_000 })
    expect(await watchHere('f', 'TEST Film', 30 * TICKS, 100 * TICKS)).toBe(false)
  })

  it('un serveur qui refuse l’adresse se dit, sans ouvrir d’appli', async () => {
    request.mockResolvedValue({ status: 401 })
    await expect(watchHere('f', 'TEST Film')).rejects.toThrow('ne laisse pas')
    expect(video).not.toHaveBeenCalled()
  })
})

describe('livre dans la liseuse', () => {
  const comic = { id: 'k', label: 'Tome 7', file: 'Koro T07.cbz' }
  it('un fichier qu’aucune appli ne lit dit lequel', async () => {
    book.mockRejectedValue(Object.assign(new Error('x'), { code: 'noApp' }))
    await expect(readHere(comic, () => {})).rejects.toThrow('CBZ')
  })
  it('un abandon ou une appli réduite n’est pas une erreur', async () => {
    book.mockRejectedValue(Object.assign(new Error('x'), { code: 'ready' }))
    expect(await readHere(comic, () => {})).toBe(false)
  })
})
