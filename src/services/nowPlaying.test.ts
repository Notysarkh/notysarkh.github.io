import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Cd } from '../db/types'
import type { Choice, Player } from '../lib/jellyfin'
import { forgetPlaying, nowPlaying, played, seePlayers } from './nowPlaying'
import { settings } from './settings'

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
