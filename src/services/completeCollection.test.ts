import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import type { Cd, CdDraft } from '../db/types'

// « Genres de la musique » peut durer plus d'une heure : les fiches sont relues au moment de les compléter.

const run = vi.hoisted(() => ({ discogs: (_d: unknown): Promise<boolean> => Promise.resolve(false) }))
vi.mock('./discogs', () => ({ hasDiscogsToken: () => true }))
vi.mock('./identify', () => ({ topNames: () => [], completeWithDiscogs: (d: CdDraft) => run.discogs(d) }))

const disc = (id: string): Cd => ({
  id,
  title: `TEST ${id}`,
  artist: 'Artiste',
  artistSort: 'Artiste',
  sortCheckedAt: 1,
  genres: [],
  styles: [],
  format: 'standard',
  discCount: 1,
  thicknessMm: 10,
  coverUrls: [],
  isCompilation: false,
  status: 'identifie',
  confidence: 90,
  confidenceReasons: [],
  source: 'manuel',
  createdAt: 1,
  updatedAt: 1,
})

describe('completeCollection', () => {
  beforeEach(async () => {
    vi.stubGlobal('navigator', { onLine: true, language: 'fr', languages: ['fr'] })
    await db.cds.clear()
    await db.cds.bulkAdd([disc('a'), disc('b')])
  })

  it('n’écrase pas une fiche modifiée depuis le début', async () => {
    const { completeCollection } = await import('./classification')
    run.discogs = async (d) => {
      // Pendant la recherche du premier disque, tu ranges et complètes le second.
      await db.cds.update('b', { label: 'Mon label', genres: ['Jazz'] })
      Object.assign(d as Cd, { discogsCheckedAt: 5, styles: ['Bop'] })
      return true
    }
    await completeCollection()
    expect(await db.cds.get('b')).toMatchObject({ label: 'Mon label', genres: ['Jazz'], styles: ['Bop'] })
  })

  it('Discogs en panne : la fiche reste à chercher', async () => {
    const { completeCollection, completion } = await import('./classification')
    run.discogs = async () => false
    await completeCollection()
    expect((await db.cds.get('a'))!.discogsCheckedAt).toBeUndefined()
    expect(completion.errors).toBe(2)
  })
})
