import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import type { Cd } from '../db/types'

// Mes manques cherchés tout seuls après des ajouts : quand, et pour quels objets.

const world = vi.hoisted(() => ({ items: [] as unknown[], metered: false, complete: true, searched: [] as string[][] }))
vi.mock('./allItems', () => ({ allItemsNow: async () => world.items }))
vi.mock('../lib/metered', () => ({ onMeteredNetwork: () => world.metered }))
vi.mock('./missingSearch', () => ({ needsInfo: (c: { infoSearched?: unknown }) => !c.infoSearched }))
vi.mock('./gapsOnline', async () => {
  const { reactive } = await import('vue')
  const gapsJob = reactive({ running: false, complete: false })
  return {
    gapsJob,
    refreshOnlineGaps: async (_all: Cd[], o: { added: Cd[] }) => {
      gapsJob.running = true
      world.searched.push(o.added.map((c) => c.id))
      await Promise.resolve()
      Object.assign(gapsJob, { running: false, complete: world.complete })
    },
  }
})
vi.mock('./enrichJob', async () => {
  const { reactive } = await import('vue')
  return { enrichJob: reactive({ running: false, info: { step: '' } }) }
})

const store = new Map<string, string>()
const item = (id: string, more: Partial<Cd> = {}) => {
  const cd = { id, media: 'cd', status: 'identifie', artist: 'Epica', title: id, ...more }
  world.items = [...world.items, cd]
  return cd
}

let running = effectScope()
/** L'appli s'ouvre (modules neufs, comme après une fermeture). */
async function open() {
  running.stop()
  running = effectScope()
  vi.resetModules()
  const { noteAddition } = await import('./additions')
  const { startAutoGaps, QUIET_MS } = await import('./autoGaps')
  const { enrichJob } = await import('./enrichJob')
  running.run(startAutoGaps)
  return { noteAddition, enrichJob, quiet: () => vi.advanceTimersByTimeAsync(QUIET_MS + 1000) }
}

beforeEach(() => {
  vi.useFakeTimers()
  store.clear()
  Object.assign(world, { items: [], metered: false, complete: true, searched: [] })
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  })
  vi.stubGlobal('navigator', { onLine: true, language: 'fr-FR', languages: ['fr-FR'] })
  vi.stubGlobal('window', { addEventListener: () => {} })
})
afterEach(() => {
  running.stop()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Mes manques après des ajouts', () => {
  it('à l’ouverture, sans ajout : rien ne part', async () => {
    item('a')
    const app = await open()
    await app.quiet()
    expect(world.searched).toEqual([])
  })

  it('plusieurs ajouts à la suite : une seule recherche, à la fin, puis plus rien', async () => {
    const app = await open()
    for (const id of ['a', 'b', 'c']) {
      item(id)
      app.noteAddition(id)
      await vi.advanceTimersByTimeAsync(10_000)
    }
    expect(world.searched).toEqual([])
    await app.quiet()
    await app.quiet()
    expect(world.searched).toEqual([['a', 'b', 'c']])
    expect(store.size).toBe(0)
  })

  it('appli fermée avant la fin, ou réseau mobile : la recherche se fait à l’ouverture suivante', async () => {
    world.metered = true
    const app = await open()
    item('a')
    app.noteAddition('a')
    await app.quiet()
    expect(world.searched).toEqual([])
    world.metered = false
    const next = await open()
    await next.quiet()
    expect(world.searched).toEqual([['a']])
  })

  it('« À remplir » en cours : elle attend qu’il ait fini, sauf s’il ne reste que les prix', async () => {
    const app = await open()
    Object.assign(app.enrichJob, { running: true, info: { step: 'Images' } })
    item('a')
    app.noteAddition('a')
    await app.quiet()
    expect(world.searched).toEqual([])
    app.enrichJob.info.step = ''
    await app.quiet()
    expect(world.searched).toEqual([['a']])
  })

  it('en échec : les objets restent notés, sans nouvel essai en boucle', async () => {
    world.complete = false
    const app = await open()
    item('a')
    app.noteAddition('a')
    await app.quiet()
    await app.quiet()
    await app.quiet()
    expect(world.searched).toHaveLength(1)
    expect(store.size).toBe(1)
  })

  it('fiche à vérifier, ou livre sans série pas encore regardé : l’objet attend ; supprimé : oublié', async () => {
    const app = await open()
    item('douteux', { status: 'a_verifier' })
    item('livre', { media: 'livre' })
    item('film', { media: 'video', infoSearched: { at: 1, key: false } })
    for (const id of ['douteux', 'livre', 'film', 'supprime']) app.noteAddition(id)
    await app.quiet()
    expect(world.searched).toEqual([['film']])
    expect(JSON.parse([...store.values()][0])).toEqual(['douteux', 'livre'])
  })
})
