import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Candidate, Cd, CdDraft } from '../db/types'

// « Compléter en ligne » : bases simulées, aucune vraie demande.
const m = vi.hoisted(() => ({ identifyGame: vi.fn(), searchItems: vi.fn(), scores: vi.fn(), duration: vi.fn() }))
vi.mock('./games', async (orig) => ({ ...(await orig<object>()), identifyGame: m.identifyGame }))
vi.mock('./photoItems', async (orig) => ({ ...(await orig<object>()), searchItems: m.searchItems }))
vi.mock('./scores', async (orig) => ({ ...(await orig<object>()), refreshScoresOf: m.scores }))
vi.mock('./durations', async (orig) => ({ ...(await orig<object>()), refreshDurationOf: m.duration }))

import { db } from '../db/database'
import { applyCompletion, canCompleteOnline, compareWith, searchForItem } from './completeItem'

const cd = (over: Partial<Cd> = {}): Cd => ({
  id: 'test-complete',
  media: 'jeu',
  title: 'Star harbor - lost crew',
  artist: 'Blue pixel',
  artistSort: 'Blue pixel',
  label: 'Blue pixel',
  year: 2024,
  genres: [],
  styles: [],
  barcode: '3701234567891',
  platform: 'switch',
  format: 'autre',
  discCount: 1,
  thicknessMm: 11,
  coverUrls: [],
  isCompilation: false,
  status: 'manuel',
  confidence: 100,
  confidenceReasons: [],
  source: 'manuel',
  rating: 75,
  createdAt: 1,
  updatedAt: 1,
  ...over,
})
const draft = (over: Partial<CdDraft> = {}): CdDraft => {
  const { id: _id, createdAt: _c, updatedAt: _u, rating: _r, barcode: _b, ...base } = cd()
  return {
    ...base,
    title: 'Star Harbor: Lost Crew',
    artist: 'Éditeur inconnu',
    label: undefined,
    genres: ['RPG'],
    coverUrls: ['https://img/a.jpg'],
    year: 2023,
    source: 'rawg',
    rawgId: 7,
    thicknessMm: 99,
    ...over,
  }
}
const cand = (key: string, d = draft()): Candidate => ({ key, draft: d, enriched: true })
const query = { title: 'Star harbor', creator: '', byCode: true }
const row = (c: ReturnType<typeof compareWith>, key: string) => c.rows.find((r) => r.key === key)

afterEach(async () => {
  vi.resetAllMocks()
  await db.cds.delete('test-complete')
})

describe('canCompleteOnline', () => {
  it('fiche manuelle ou sans image ; pas une fiche à vérifier ni une compilation perso', () => {
    expect(canCompleteOnline(cd({ coverUrls: ['x'] }))).toBe(true)
    expect(canCompleteOnline(cd({ status: 'identifie' }))).toBe(true)
    expect(canCompleteOnline(cd({ status: 'identifie', coverUrls: ['x'] }))).toBe(false)
    expect(canCompleteOnline(cd({ status: 'a_verifier' }))).toBe(false)
    expect(canCompleteOnline(cd({ personalCompilation: true }))).toBe(false)
  })
})

describe('compareWith', () => {
  it('coche ce qui manque, propose décoché ce qui diffère, ignore la même chose écrite autrement', () => {
    const c = compareWith(cd(), draft())
    expect(row(c, 'cover')?.checked).toBe(true)
    expect(row(c, 'genres')?.checked).toBe(true)
    expect(row(c, 'year')).toMatchObject({ before: '2024', after: '2023', checked: false })
    expect(row(c, 'title')).toBeUndefined()
    // « Éditeur inconnu » n'est pas une information.
    expect(row(c, 'artist')).toBeUndefined()
    expect(c.extra.rawgId).toBe(7)
  })
  it('éditeur inconnu sur la fiche : rempli en une seule ligne', () => {
    const c = compareWith(cd({ artist: 'Éditeur inconnu', label: undefined }), draft({ artist: 'Nova', label: 'Nova' }))
    expect(row(c, 'artist')).toMatchObject({ checked: true, changes: { artist: 'Nova', label: 'Nova' } })
    expect(row(c, 'label')).toBeUndefined()
  })
  it('ma photo reste ; l’image trouvée est gardée derrière', () => {
    const c = compareWith(cd({ coverPhoto: 'data:x' }), draft())
    expect(row(c, 'cover')).toBeUndefined()
    expect(c.extra.coverUrls).toEqual(['https://img/a.jpg'])
  })
  it('code-barres trouvé par le titre : décoché (autre édition possible)', () => {
    const found = draft({ barcode: '3700000000001' })
    expect(row(compareWith(cd({ barcode: undefined }), found), 'barcode')?.checked).toBe(false)
    expect(row(compareWith(cd({ barcode: undefined, noBarcode: true }), found), 'barcode')).toBeUndefined()
  })
  it('musique déjà reliée : pas de mélange d’identifiants de deux albums', () => {
    const c = compareWith(cd({ media: 'cd', mbReleaseGroupId: 'mine' }), draft({ media: 'cd', mbReleaseId: 'r', discogsReleaseId: 3 }))
    expect(c.extra.mbReleaseId).toBeUndefined()
    expect(c.extra.discogsReleaseId).toBeUndefined()
  })
})

describe('searchForItem', () => {
  it('code-barres d’abord, sans doublon', async () => {
    m.identifyGame.mockResolvedValue({ state: 'trouve', candidates: [cand('bnf:1')] })
    m.searchItems.mockResolvedValue([cand('rawg:7'), cand('bnf:1')])
    const r = await searchForItem(cd(), query)
    expect(r.candidates.map((c) => c.key)).toEqual(['bnf:1', 'rawg:7'])
    expect(r.exact.has('bnf:1')).toBe(true)
  })
  it('une base en panne : les autres résultats restent ; rien du tout = erreur, pas « aucun résultat »', async () => {
    m.identifyGame.mockRejectedValue(new Error('panne'))
    m.searchItems.mockResolvedValueOnce([cand('rawg:7')]).mockResolvedValueOnce([])
    expect((await searchForItem(cd(), query)).candidates).toHaveLength(1)
    await expect(searchForItem(cd(), query)).rejects.toThrow('panne')
  })
})

describe('applyCompletion', () => {
  it('enregistre seulement le coché, garde note et taille, et s’annule sans perdre un changement fait entre-temps', async () => {
    m.scores.mockResolvedValue(undefined)
    m.duration.mockResolvedValue(undefined)
    await db.cds.add(cd())
    const c = compareWith(cd(), draft())
    const { undo } = await applyCompletion(
      cd(),
      draft(),
      c.rows.filter((r) => r.checked),
      c.extra,
    )
    const after = (await db.cds.get('test-complete'))!
    expect(after).toMatchObject({ year: 2024, genres: ['RPG'], status: 'identifie', rating: 75, thicknessMm: 11, rawgId: 7 })
    expect(after.title).toBe('Star harbor - lost crew')
    expect(after.updatedAt).toBeGreaterThan(1)

    await db.cds.update('test-complete', { rating: 90 })
    await undo()
    const back = (await db.cds.get('test-complete'))!
    expect(back).toMatchObject({ genres: [], coverUrls: [], status: 'manuel', source: 'manuel', rating: 90 })
    expect(back.rawgId).toBeUndefined()
  })

  it('« Annuler » retire aussi les avis cherchés ensuite, et garde un titre retouché entre-temps', async () => {
    await db.cds.clear()
    await db.cds.add(cd())
    m.scores.mockImplementation(async (id: string) => void (await db.cds.update(id, { scores: { metacritic: 12 }, scoresAt: 5 })))
    m.duration.mockResolvedValue(undefined)
    const c = compareWith(cd(), draft({ title: 'Autre jeu' }))
    const { undo, more } = await applyCompletion(cd(), draft(), c.rows, c.extra)
    await more
    await db.cds.update('test-complete', { title: 'Mon titre' })
    await undo()
    const back = (await db.cds.get('test-complete'))!
    expect(back.scores).toEqual(cd().scores)
    expect(back.title).toBe('Mon titre')
  })
})
