import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Candidate, Cd, CdDraft } from '../db/types'

// Ajouter un code-barres à une fiche qui n'en a pas : bases simulées, aucune vraie demande.
const m = vi.hoisted(() => ({ code: vi.fn(), title: vi.fn(), boards: vi.fn() }))
vi.mock('./completeItem', async (orig) => ({ ...(await orig<object>()), searchByCode: m.code, searchByTitle: m.title }))
vi.mock('./boardSearch', async (orig) => ({ ...(await orig<object>()), searchBoardsByCode: m.boards }))

import { db } from '../db/database'
import { dropAutoNoBarcode, readCode } from '../lib/barcode'
import { checkCode, markNoCode, saveCode, walkOrder } from './addBarcode'
import { rowsToDrafts } from './listImport'
import { missingOf } from './missingInfo'

const CODE = '9782070368228'
const cd = (over: Partial<Cd> = {}): Cd => ({
  id: 'test-code',
  media: 'livre',
  title: 'TEST Le Phare',
  artist: 'Auteur TEST',
  artistSort: 'TEST, Auteur',
  genres: [],
  styles: [],
  format: 'autre',
  discCount: 1,
  thicknessMm: 25,
  coverUrls: [],
  isCompilation: false,
  status: 'identifie',
  confidence: 80,
  confidenceReasons: [],
  source: 'manuel',
  createdAt: 1,
  updatedAt: 1,
  ...over,
})
const cand = (over: Partial<CdDraft> = {}): Candidate => ({ key: 'bnf:1', enriched: true, draft: { ...cd(), ...over } as CdDraft })

afterEach(async () => {
  vi.resetAllMocks()
  await db.cds.clear()
})

describe('readCode', () => {
  it('ISBN à 10 chiffres, tirets, code américain ; clé fausse refusée', () => {
    expect(readCode('2-07-036822-X')).toBe(CODE)
    expect(readCode('978 2 07 036822 8')).toBe(CODE)
    expect(readCode('045496420246')).toBe('0045496420246')
    expect(readCode('2070368221')).toBeUndefined()
    expect(readCode('9782070368229')).toBeUndefined()
    expect(readCode('')).toBeUndefined()
  })
})

describe('checkCode', () => {
  it('même titre : oui ; autre titre ou autre tome : à confirmer', async () => {
    m.code.mockResolvedValue([cand({ title: 'TEST Le phare' })])
    expect((await checkCode(cd(), CODE)).verdict).toBe('same')
    m.code.mockResolvedValue([cand({ title: 'Cuisine facile' })])
    expect((await checkCode(cd(), CODE)).verdict).toBe('other')
    m.code.mockResolvedValue([cand({ title: 'TEST Manga', volume: 5 })])
    expect((await checkCode(cd({ title: 'TEST Manga T03' }), CODE)).verdict).toBe('other')
    expect((await checkCode(cd({ title: 'TEST Manga', volume: 5 }), CODE)).verdict).toBe('same')
  })
  it('inconnu, panne, et code déjà sur une autre fiche', async () => {
    await db.cds.add(cd({ id: 'deja', barcode: CODE }))
    m.code.mockResolvedValue([])
    expect(await checkCode(cd(), CODE)).toMatchObject({ verdict: 'unknown', owned: [{ id: 'deja' }] })
    m.code.mockRejectedValue(new Error('panne'))
    expect((await checkCode(cd(), CODE)).verdict).toBe('failed')
  })
  it('jeu de société : plusieurs jeux possibles, aucun ressemblant : inconnu, pas une erreur', async () => {
    m.boards.mockResolvedValue({ sure: false, candidates: [cand({ title: 'Autre chose' })] })
    expect((await checkCode(cd({ media: 'societe' }), CODE)).verdict).toBe('unknown')
  })
})

describe('saveCode', () => {
  it('remplit les cases vides, garde ce qui est écrit, et s’annule en entier', async () => {
    const before = cd({ noBarcode: true, year: 1990, infoSearched: { at: 5, key: false } })
    await db.cds.add(before)
    const saved = await saveCode('test-code', CODE, {
      byCode: [cand({ year: 2001, genres: ['Roman'], pages: 120, coverUrls: ['https://example.test/c.jpg'] })],
      loads: async () => true,
    })
    await saved!.done
    const after = (await db.cds.get('test-code'))!
    expect(after).toMatchObject({ barcode: CODE, year: 1990, genres: ['Roman'], pages: 120, coverUrls: ['https://example.test/c.jpg'] })
    expect(after.noBarcode).toBeUndefined()
    expect(after.updatedAt).toBeGreaterThan(1)
    await saved!.undo()
    const { updatedAt: _u, ...back } = (await db.cds.get('test-code'))!
    const { updatedAt: _b, ...old } = before
    expect(back).toEqual(old)
  })
  it('un code déjà écrit n’est jamais remplacé', async () => {
    await db.cds.add(cd({ barcode: '3770011651009' }))
    expect(await saveCode('test-code', CODE)).toBeUndefined()
    expect((await db.cds.get('test-code'))?.barcode).toBe('3770011651009')
  })
  it('« Pas de code-barres » : ne manque plus, et s’annule', async () => {
    await db.cds.add(cd())
    const undo = await markNoCode('test-code')
    expect(missingOf((await db.cds.get('test-code'))!)).not.toContain('barcode')
    await undo()
    expect(missingOf((await db.cds.get('test-code'))!)).toContain('barcode')
  })
})

describe('« Sans code-barres » mis d’office', () => {
  it('liste importée sans code : la fiche n’est plus notée « sans code-barres »', () => {
    const [row] = rowsToDrafts([['TEST Un', '']], { title: 0, barcode: 1 }, 'livre')
    expect(row.draft.noBarcode).toBeUndefined()
  })
  it('fiches existantes : retiré après un import ou une photo, gardé ailleurs', () => {
    const cleaned = (c: Cd) => (dropAutoNoBarcode(c), c.noBarcode)
    const reasons = (r: string) => cd({ noBarcode: true, confidenceReasons: [r] })
    expect(cleaned(reasons('Importé depuis une liste (tableur), complété par son titre'))).toBeUndefined()
    expect(cleaned(reasons('Reconnu sur photo (lecture haute), aucun résultat trouvé'))).toBeUndefined()
    expect(cleaned(reasons('Saisi à la main'))).toBe(true)
  })
})

it('walkOrder : étagère par étagère, puis par auteur et tome', () => {
  const at = (slotId: string, position: number) => ({ furnitureId: 'f', slotId, position })
  const list = [
    cd({ id: 'b2', artistSort: 'B', series: 'S', volume: 10 }),
    cd({ id: 'b1', artistSort: 'B', series: 'S', volume: 2 }),
    cd({ id: 's2', location: at('s1', 2) }),
    cd({ id: 's1', location: at('s1', 1) }),
    cd({ id: 'a', artistSort: 'A' }),
  ]
  expect(walkOrder(list).map((c) => c.id)).toEqual(['s1', 's2', 'a', 'b1', 'b2'])
})
