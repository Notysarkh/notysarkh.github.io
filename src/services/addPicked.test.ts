import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import type { Candidate, CdDraft } from '../db/types'
import { addPicked, pickedDraft, removeAdded } from './addPicked'
import { searchByText } from './identify'
import { ownedFinder } from './photoItems'
import { settings } from './settings'

const candidate = (key: string, draft: Partial<CdDraft> = {}): Candidate => ({
  key,
  enriched: true,
  draft: {
    title: `TEST ${key}`,
    artist: 'Artiste TEST',
    artistSort: 'Artiste TEST',
    genres: [],
    styles: [],
    format: 'standard',
    discCount: 1,
    thicknessMm: 10,
    coverUrls: [],
    isCompilation: false,
    status: 'a_verifier',
    confidence: 40,
    confidenceReasons: [],
    source: 'musicbrainz',
    ...draft,
  },
})

beforeEach(async () => {
  await db.cds.clear()
  settings.discogsToken = ''
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 200 })),
  )
})
afterEach(() => {
  settings.discogsToken = ''
  vi.unstubAllGlobals()
})

describe('ajout de plusieurs résultats', () => {
  it('ajoute chaque résultat coché, avec le support choisi, puis annule', async () => {
    const ids: string[] = []
    await addPicked([candidate('a'), candidate('b')], { support: 'vinyle' }, (_c, id) => ids.push(id))
    const all = await db.cds.bulkGet(ids)
    expect(all.map((c) => c?.title)).toEqual(['TEST a', 'TEST b'])
    expect(all.every((c) => c?.musicFormat === 'vinyle' && c.status === 'identifie')).toBe(true)
    await removeAdded(ids)
    expect(await db.cds.count()).toBe(0)
  })

  it('numérique seul : pas de support, hors des meubles', async () => {
    await addPicked([candidate('a')], { support: 'vinyle', digital: { stores: ['Qobuz'], only: true } }, () => {})
    const [cd] = await db.cds.toArray()
    expect(cd).toMatchObject({ digital: { stores: ['Qobuz'], only: true }, noBox: true })
    expect(cd.musicFormat).toBeUndefined()
  })

  it('jeu : la console de la recherche ne remplace pas celle de la base', () => {
    expect(pickedDraft(candidate('a', { media: 'jeu' }), 'ps2').platform).toBe('ps2')
    expect(pickedDraft(candidate('a', { media: 'jeu', platform: 'switch' }), 'ps2').platform).toBe('switch')
  })

  it('reconnaît ce qui est déjà dans la collection', async () => {
    await addPicked([candidate('a')], {}, () => {})
    const owned = ownedFinder(await db.cds.toArray(), 'cd')
    expect(owned({ title: 'test A', creator: 'Artiste TEST' })).toBeTruthy()
    expect(owned({ title: 'TEST a', creator: 'Quelqu’un d’autre' })).toBeUndefined()
    expect(owned({ title: 'TEST b', creator: 'Artiste TEST' })).toBeUndefined()
  })
})

it('jeton Discogs refusé (401) : signalé à part, les résultats de MusicBrainz restent', async () => {
  settings.discogsToken = 'local-test-placeholder'
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.includes('discogs.com')
        ? new Response('{}', { status: 401 })
        : new Response(JSON.stringify({ 'release-groups': [{ id: 'rg1', title: 'TEST Album' }] }), { status: 200 }),
    ),
  )
  const r = await searchByText('Artiste TEST', '')
  expect(r).toMatchObject({ discogsRefused: true, warnings: [] })
  expect(r.candidates).toHaveLength(1)
})
