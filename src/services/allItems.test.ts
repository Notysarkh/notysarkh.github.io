import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { allItemsNow, BUSY_INTERVAL_MS, setItemsBusy, useAllItems } from './allItems'

const cd = (id: string, title = id) => ({ id, title, status: 'manuel', coverUrls: [] }) as unknown as Cd
const titles = () => useAllItems().value.map((c) => c.title)

describe('Collection lue une fois pour tous les écrans', () => {
  beforeEach(async () => {
    setItemsBusy(() => false)
    await db.cds.clear()
    await allItemsNow()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    setItemsBusy(() => false)
  })

  it('suit chaque ajout, modification et suppression', async () => {
    await db.cds.add(cd('a'))
    await vi.waitFor(() => expect(titles()).toEqual(['a']))
    await db.cds.update('a', { title: 'b' })
    await vi.waitFor(() => expect(titles()).toEqual(['b']))
    await db.cds.delete('a')
    await vi.waitFor(() => expect(titles()).toEqual([]))
  })
  it('est à jour juste après une transaction', async () => {
    await db.transaction('rw', db.cds, async () => {
      await db.cds.add(cd('a'))
      await db.cds.add(cd('c'))
    })
    expect((await allItemsNow()).map((c) => c.id)).toEqual(['a', 'c'])
  })
  it('base illisible : une erreur, jamais une collection vide', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const read = vi.spyOn(db.cds, 'toArray').mockImplementation((() => Promise.reject(new Error('illisible'))) as never)
    await db.cds.add(cd('a'))
    await expect(allItemsNow()).rejects.toThrow('illisible')
    read.mockRestore()
    expect(await allItemsNow()).toHaveLength(1)
  })
  it('sans modification, ouvrir un autre écran ne relit rien', async () => {
    const read = vi.spyOn(db.cds, 'toArray')
    useAllItems()
    await allItemsNow()
    expect(read).not.toHaveBeenCalled()
  })
  it('pendant une longue recherche, les relectures sont espacées et rien n’est perdu', async () => {
    setItemsBusy(() => true)
    const read = vi.spyOn(db.cds, 'toArray')
    for (let i = 0; i < 10; i++) await db.cds.add(cd(`x${i}`))
    await vi.waitFor(() => expect(titles()).toHaveLength(10), { timeout: BUSY_INTERVAL_MS + 1000 })
    expect(read.mock.calls.length).toBeLessThanOrEqual(2)
  })
})
