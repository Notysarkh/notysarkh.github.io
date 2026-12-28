import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { guessMapping, knownExport, rowsToDrafts } from './listImport'
import { settings } from './settings'
import { readSteam, steamProfile, testSteamKey } from './steam'

// Steam : réponses simulées (aucun vrai compte), clé factice.

const { get } = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@capacitor/core', async (original) => ({ ...(await original<object>()), CapacitorHttp: { get } }))

const answer = (status: number, data: unknown) => get.mockResolvedValue({ status, data })
const ID = '76561190000000000'

beforeEach(() => {
  settings.steamKey = 'local-test-placeholder'
})
afterEach(() => {
  settings.steamKey = ''
  get.mockReset()
})

describe('Steam', () => {
  it('comprend un numéro, un lien de profil ou un nom', () => {
    expect(steamProfile(ID)).toEqual({ id: ID })
    expect(steamProfile(`https://steamcommunity.com/profiles/${ID}/`)).toEqual({ id: ID })
    expect(steamProfile('steamcommunity.com/id/nom-test/games')).toEqual({ name: 'nom-test' })
    expect(steamProfile('pas un profil !')).toBeUndefined()
  })
  it('jeux → liste à importer', async () => {
    answer(200, {
      response: {
        games: [
          { appid: 20, name: 'TEST Zeta', playtime_forever: 90 },
          { appid: 10, name: 'TEST Alpha', playtime_forever: 0 },
        ],
      },
    })
    const table = await readSteam(ID)
    expect(get.mock.calls[0][0].url).toContain(`steamid=${ID}`)
    expect(knownExport(table.headers)).toMatchObject({ app: 'steam', media: 'jeu', store: 'Steam' })
    const rows = rowsToDrafts(table.rows, guessMapping(table.headers, 'jeu'), 'jeu')
    expect(rows.map((r) => [r.draft.title, r.draft.platform, r.draft.playStatus])).toEqual([
      ['TEST Alpha', 'pc', 'jamais'],
      ['TEST Zeta', 'pc', undefined],
    ])
    expect(rows[0].photo).toContain('/apps/10/')
  })
  it('un nom de profil est d’abord cherché', async () => {
    get
      .mockResolvedValueOnce({ status: 200, data: { response: { steamid: ID, success: 1 } } })
      .mockResolvedValueOnce({ status: 200, data: { response: { games: [{ appid: 1, name: 'TEST' }] } } })
    await readSteam('nom-test')
    expect(get.mock.calls[1][0].url).toContain(`steamid=${ID}`)
  })
  it('profil privé, clé refusée, profil inconnu : dit clairement, sans montrer la clé', async () => {
    answer(200, { response: {} })
    await expect(readSteam(ID)).rejects.toThrow(/Détails des jeux/)
    await expect(readSteam('inconnu')).rejects.toThrow(/introuvable/)
    answer(403, 'Forbidden')
    await expect(readSteam(ID)).rejects.toThrow(/refuse la clé/)
    expect(await testSteamKey()).toBe(false)
    get.mockRejectedValue(new Error('url?key=local-test-placeholder'))
    await expect(readSteam(ID)).rejects.not.toThrow(/placeholder/)
  })
})
