import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { NOTICE_INTERVAL_MS, startBackgroundWork, workNotice } from './backgroundWork'
import { enrichJob } from './enrichJob'
import { gapsJob } from './gapsOnline'
import { beginLongWork, longWorks } from './longWork'

// Notification de l'appli Android pendant les longues recherches.

afterEach(() => {
  enrichJob.running = false
  gapsJob.running = false
})

describe('Autres travaux en série', () => {
  it('un import s’affiche, « Arrêter » l’arrête ; un travail sans arrêt n’a pas de bouton', () => {
    const stop = vi.fn()
    const end = beginLongWork({ line: () => ({ text: 'Import : 1 / 8', done: 1, total: 8 }), stop })
    expect(longWorks).toHaveLength(1)
    expect(workNotice(longWorks.map((w) => w.line()))).toMatchObject({ title: 'Import : 1 / 8', done: 1, total: 8 })
    longWorks[0].stop?.()
    expect(stop).toHaveBeenCalled()
    end()
    end()
    expect(longWorks).toHaveLength(0)
    expect(workNotice([{ text: 'Photo', done: 0, total: 6 }], false)?.stopLabel).toBe('')
  })
})

describe('Recherches quand l’appli est réduite', () => {
  it('rien ne tourne : pas de notification', () => {
    expect(workNotice([null, null])).toBeNull()
  })
  it('deux recherches : une seule notification, avancement additionné', () => {
    const n = workNotice([
      { text: 'À remplir : 20 / 505', done: 20, total: 505 },
      { text: 'Mes manques : 3 / 40', done: 3, total: 40 },
    ])
    expect(n).toMatchObject({ title: 'À remplir : 20 / 505', text: 'Mes manques : 3 / 40', done: 23, total: 545 })
  })
  it('remplissage lancé par l’appli à l’ouverture : aucune notification', async () => {
    const plugin = {
      show: vi.fn(async () => {}),
      hide: vi.fn(async () => {}),
      askNotifications: vi.fn(async () => {}),
      addListener: vi.fn(async () => ({ remove: async () => {} })),
    }
    startBackgroundWork(plugin)
    Object.assign(enrichJob, { running: true, auto: true })
    await nextTick()
    Object.assign(enrichJob, { running: false, auto: false })
    await nextTick()
    expect(plugin.show).not.toHaveBeenCalled()
    expect(plugin.askNotifications).not.toHaveBeenCalled()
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
    vi.useFakeTimers()
    startBackgroundWork(plugin)
    await nextTick()
    expect(plugin.show).not.toHaveBeenCalled()
    expect(plugin.hide).not.toHaveBeenCalled()

    enrichJob.running = true
    enrichJob.info.progress = { done: 1, total: 9 }
    await nextTick()
    enrichJob.info.progress = { done: 2, total: 9 }
    await nextTick()
    // La suite est groupée : une mise à jour toutes les 2 secondes au plus.
    expect(plugin.show).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(NOTICE_INTERVAL_MS)
    expect(plugin.show).toHaveBeenCalledTimes(2)
    expect(plugin.show).toHaveBeenLastCalledWith(expect.objectContaining({ title: expect.stringMatching(/2 \/ 9$/), done: 2, total: 9 }))
    expect(plugin.askNotifications).toHaveBeenCalledTimes(1)
    expect(() => stop()).not.toThrow()

    enrichJob.running = false
    await nextTick()
    expect(plugin.hide).toHaveBeenCalledTimes(1)
    // Rien n'arrive après la fin.
    vi.advanceTimersByTime(NOTICE_INTERVAL_MS * 2)
    expect(plugin.show).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })
})
