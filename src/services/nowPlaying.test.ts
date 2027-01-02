import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Cd } from '../db/types'
import type { Choice, Player } from '../lib/jellyfin'
import { forgetPlaying, nowPlaying, played, seePlayers, skip } from './nowPlaying'
import { settings } from './settings'

const { seek } = vi.hoisted(() => ({ seek: vi.fn(async (_player: string, _at: number) => {}) }))
vi.mock('./jellyfin', async (original) => ({ ...(await original<object>()), seek }))

const cd = { id: 'fiche/film-2', title: 'TEST', media: 'video' } as unknown as Cd
const choice: Choice = { id: 'e1', label: 'TEST', series: 's', seen: false }
const tv: Player = {
  id: 'tv',
  name: 'Salon TEST',
  playing: '',
  ids: [],
  paused: false,
  tuning: { audio: [], subtitles: [], subtitleNow: -1 },
}
const on: Player = { ...tv, playing: 'TEST', ids: ['e1', 's'] }

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }))
afterEach(async () => {
  await forgetPlaying()
  seek.mockClear()
  vi.useRealTimers()
})

describe('lecture en cours', () => {
  it('retient la fiche et l’écran de départ', async () => {
    await played(tv, choice, cd, '/cd/fiche/titre/film-2')
    expect(settings.launched).toMatchObject({ player: 'tv', cd: 'fiche', path: '/cd/fiche/titre/film-2', ids: ['e1', 's'] })
  })

  it('laisse à la télé le temps de commencer, puis oublie une lecture finie', async () => {
    await played(tv, choice, cd, '/cd/fiche')
    for (let i = 0; i < 5; i++) seePlayers([tv])
    expect(settings.launched).not.toBeNull()
    seePlayers([on])
    expect(nowPlaying.value?.name).toBe('Salon TEST')
    // Un instant sans rien entre deux épisodes.
    seePlayers([tv])
    seePlayers([on])
    seePlayers([tv])
    expect(nowPlaying.value).toBeDefined()
    seePlayers([tv])
    expect(nowPlaying.value).toBeUndefined()
  })

  it('une lecture qui n’a jamais commencé finit par être oubliée', async () => {
    await played(tv, choice, cd, '/cd/fiche')
    vi.setSystemTime(Date.now() + 120_000)
    seePlayers([])
    seePlayers([])
    await vi.waitFor(() => expect(settings.launched).toBeNull())
  })

  it('ne montre pas ce que lit un autre appareil', async () => {
    await played(tv, choice, cd, '/cd/fiche')
    seePlayers([{ ...on, id: 'tablette' }])
    expect(nowPlaying.value).toBeUndefined()
  })
})

describe('avancer et reculer', () => {
  const s = 10_000_000
  const film = (at: number): Player => ({ ...on, time: { at: at * s, length: 600 * s }, done: at / 600 })
  const at = () => Math.round(nowPlaying.value!.time!.at / s)
  it('additionne les appuis en un seul saut, et garde la position demandée', async () => {
    await played(tv, choice, cd, '/cd/fiche')
    seePlayers([film(100)])
    await Promise.all([skip(30), skip(30), skip(-10)])
    expect(seek.mock.calls.map(([, to]) => Math.round(to / s))).toEqual([150])
    // Le lecteur n'a pas encore dit sa nouvelle position.
    seePlayers([film(103)])
    expect(at()).toBe(150)
    vi.setSystemTime(Date.now() + 15_000)
    seePlayers([film(165)])
    expect(at()).toBe(165)
  })
  it('ne dépasse ni le début, ni la fin', async () => {
    await played(tv, choice, cd, '/cd/fiche')
    seePlayers([film(4)])
    await skip(-10)
    expect(at()).toBe(0)
    await played(tv, choice, cd, '/cd/fiche')
    seePlayers([film(580)])
    await skip(30)
    expect(at()).toBe(590)
  })
})
