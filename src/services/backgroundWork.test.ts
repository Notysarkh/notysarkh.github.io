import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { startBackgroundWork, workNotice } from './backgroundWork'
import { enrichJob } from './enrichJob'
import { gapsJob } from './gapsOnline'

// Notification de l'appli Android pendant les longues recherches.

afterEach(() => {
  enrichJob.running = false
  gapsJob.running = false
})

describe('Recherches quand l’appli est réduite', () => {
  it('rien ne tourne : pas de notification', () => {
    expect(workNotice([null, null])).toBeNull()
  })
  it('deux recherches : une seule notification, avancement additionné', () => {
    const n = workNotice([
      { text: 'Infos manquantes : 20 / 505', done: 20, total: 505 },
      { text: 'Mes manques : 3 / 40', done: 3, total: 40 },
    ])
    expect(n).toMatchObject({ title: 'Infos manquantes : 20 / 505', text: 'Mes manques : 3 / 40', done: 23, total: 545 })
  })
  it('la notification suit la recherche, demande l’accord une fois, puis disparaît', async () => {
    let stop = () => {}
    const plugin = {
      show: vi.fn(async () => {}),
      hide: vi.fn(async () => {}),
      askNotifications: vi.fn(async () => {}),
      addListener: vi.fn(async (_e: 'stop', cb: () => void) => {
        stop = cb
        return { remove: async () => {} }
      }),
    }
    startBackgroundWork(plugin)
    await nextTick()
    expect(plugin.show).not.toHaveBeenCalled()
    expect(plugin.hide).not.toHaveBeenCalled()

    enrichJob.running = true
    enrichJob.info.progress = { done: 1, total: 9 }
    await nextTick()
    enrichJob.info.progress = { done: 2, total: 9 }
    await nextTick()
    expect(plugin.show).toHaveBeenLastCalledWith(expect.objectContaining({ title: expect.stringMatching(/2 \/ 9$/), done: 2, total: 9 }))
    expect(plugin.askNotifications).toHaveBeenCalledTimes(1)
    expect(() => stop()).not.toThrow()

    enrichJob.running = false
    await nextTick()
    expect(plugin.hide).toHaveBeenCalledTimes(1)
  })
})
