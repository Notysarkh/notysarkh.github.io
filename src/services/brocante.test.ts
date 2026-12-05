import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import type { Cd, CdDraft } from '../db/types'

// Mode Brocante : réponses des bases simulées (aucune vraie demande).

const m = vi.hoisted(() => ({
  identifyBarcode: vi.fn(),
  identifyFilm: vi.fn(),
  identifyGame: vi.fn(),
  identifyBook: vi.fn(),
  marketStats: vi.fn(),
}))
vi.mock('./identify', async (orig) => ({ ...(await orig<object>()), identifyBarcode: m.identifyBarcode }))
vi.mock('./films', async (orig) => ({ ...(await orig<object>()), identifyFilm: m.identifyFilm }))
vi.mock('./games', async (orig) => ({ ...(await orig<object>()), identifyGame: m.identifyGame }))
vi.mock('./books', async (orig) => ({ ...(await orig<object>()), identifyBook: m.identifyBook }))
vi.mock('./discogs', async (orig) => ({ ...(await orig<object>()), hasDiscogsToken: () => false, marketStats: m.marketStats }))

import { checkBarcode, findSameWork, ownedAs, saleLinks, searchText, verdictOf, type BrocanteItem } from './brocante'

const none = { state: 'introuvable', candidates: [] }
const cd = (extra: Partial<Cd>): Cd =>
  ({
    id: `c${Math.random()}`, artist: 'The Beatles', artistSort: 'Beatles, The', title: 'Abbey Road', genres: [], styles: [], format: 'standard',
    discCount: 1, thicknessMm: 10.4, coverUrls: [], isCompilation: false, status: 'identifie', confidence: 95, confidenceReasons: [],
    source: 'manuel', createdAt: 0, updatedAt: 0, ...extra,
  }) as Cd

afterEach(async () => {
  await db.cds.clear()
  vi.unstubAllGlobals()
  Object.values(m).forEach((f) => f.mockReset())
})

describe('mode Brocante', () => {
  it('même œuvre : même album MusicBrainz, ou même titre et même artiste ; un jeu sur une autre console', () => {
    const all = [
      cd({ id: 'cd1', mbReleaseGroupId: 'rg1' }),
      cd({ id: 'v1', title: 'Abbey Road (Remastered)', musicFormat: 'vinyle' }),
      cd({ id: 'j1', media: 'jeu', title: 'Okami', artist: 'Capcom', platform: 'ps2' }),
    ]
    // Même album MusicBrainz ; le vinyle (sans identifiant MusicBrainz) est reconnu par son titre et son artiste.
    expect(findSameWork(all, { ...cd({}), mbReleaseGroupId: 'rg1', title: 'Abbey Road' } as CdDraft).map((c) => c.id).sort()).toEqual(['cd1', 'v1'])
    // Un autre album MusicBrainz du même nom (même artiste) n'est pas le même.
    expect(findSameWork([cd({ id: 'x', mbReleaseGroupId: 'rg2' })], { ...cd({}), mbReleaseGroupId: 'rg1' } as CdDraft)).toEqual([])
    expect(findSameWork(all, cd({ title: 'abbey road' })).map((c) => c.id).sort()).toEqual(['cd1', 'v1'])
    expect(findSameWork(all, cd({ title: 'Abbey Road', artist: 'Tribute Band' }))).toEqual([])
    expect(findSameWork(all, { ...cd({}), media: 'jeu', title: 'Ōkami HD', artist: 'X', platform: 'switch' } as CdDraft).map((c) => c.id)).toEqual(['j1'])
    expect(ownedAs(all[1])).toBe('en Vinyle 33 tours')
    expect(ownedAs(all[2])).toBe('sur PlayStation 2')
  })

  it('verdict : exact, même œuvre, nouveau, inconnu', () => {
    const draft = cd({}) as CdDraft
    expect(verdictOf({ exact: [cd({})], sameWork: [], draft })).toBe('exact')
    expect(verdictOf({ exact: [], sameWork: [cd({})], draft })).toBe('oeuvre')
    expect(verdictOf({ exact: [], sameWork: [], draft })).toBe('nouveau')
    expect(verdictOf({ exact: [], sameWork: [] })).toBe('inconnu')
  })

  it('liens de vente : eBay vendus (titre et code), Leboncoin, Vinted, Discogs pour la musique', () => {
    const item = { media: 'cd' as const, code: '0077774644020', draft: cd({ musicFormat: 'vinyle' }) as CdDraft, price: { releaseId: 42 } }
    expect(searchText(item)).toBe('The Beatles Abbey Road vinyle')
    const links = saleLinks(item)
    expect(links.map((l) => l.label)).toEqual(['Discogs : en vente', 'eBay : objets vendus', 'eBay : vendus (par code-barres)', 'Leboncoin', 'Vinted'])
    expect(links[1].url).toContain('LH_Sold=1')
    expect(links[0].url).toBe('https://www.discogs.com/sell/release/42')
    // Objet pas encore identifié : la recherche se fait par le code, sans lien en double.
    expect(saleLinks({ media: 'video', code: '3384442032803' }).map((l) => l.label)).toEqual(['eBay : objets vendus', 'Leboncoin', 'Vinted'])
    expect(searchText({ media: 'jeu', draft: { ...cd({}), title: 'Okami', platform: 'ps2' } as CdDraft })).toBe('Okami PlayStation 2')
  })

  it('sans réseau : « tu l’as déjà » grâce à ta collection, sans rien demander aux bases', async () => {
    await db.cds.add(cd({ id: 'mine', barcode: '0077774644020' }))
    vi.stubGlobal('navigator', { onLine: false })
    const steps: BrocanteItem[] = []
    const item = await checkBarcode('0077774644020', 1, (i) => steps.push(i))
    expect(item.state).toBe('hors-ligne')
    expect(verdictOf(item)).toBe('exact')
    expect(m.identifyBarcode).not.toHaveBeenCalled()
  })

  it('jeu inconnu de ta collection, mais tu l’as sur une autre console : « même œuvre »', async () => {
    await db.cds.add(cd({ id: 'okami-ps2', media: 'jeu', title: 'Okami', artist: 'Capcom', platform: 'ps2', barcode: '5055060923825' }))
    vi.stubGlobal('navigator', { onLine: true })
    m.identifyBarcode.mockResolvedValue(none)
    m.identifyFilm.mockResolvedValue(none)
    m.identifyGame.mockResolvedValue({ state: 'trouve', candidates: [{ key: 'bnf:1', enriched: true, draft: { ...cd({}), media: 'jeu', title: 'Okami HD', artist: 'Capcom', platform: 'switch' } }] })
    const item = await checkBarcode('0045496421977', 2, () => {})
    expect(item.media).toBe('jeu')
    expect(verdictOf(item)).toBe('oeuvre')
    expect(item.sameWork.map((c) => c.id)).toEqual(['okami-ps2'])
  })

  it('disque nouveau : prix Discogs de son édition', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    m.identifyBarcode.mockResolvedValue({ state: 'trouve', candidates: [{ key: 'dg:9', enriched: true, draft: { ...cd({}), discogsReleaseId: 9 } }] })
    m.identifyFilm.mockResolvedValue(none)
    m.identifyGame.mockResolvedValue(none)
    m.marketStats.mockResolvedValue({ num_for_sale: 12, lowest_price: { value: 8.5, currency: 'EUR' } })
    const item = await checkBarcode('0077774644020', 3, () => {})
    expect(item.media).toBe('cd')
    expect(verdictOf(item)).toBe('nouveau')
    expect(item.price).toMatchObject({ lowest: 8.5, forSale: 12, releaseId: 9 })
  })
})
