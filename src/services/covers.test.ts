import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Candidate, Cd, CdDraft } from '../db/types'

// Pochettes manquantes : réponses des bases simulées (aucune vraie demande), images « chargées » à la demande.

const m = vi.hoisted(() => ({
  identifyBarcode: vi.fn(),
  identifyBook: vi.fn(),
  getRelease: vi.fn(),
  searchItems: vi.fn(),
  token: false,
}))
vi.mock('./identify', async (orig) => ({ ...(await orig<object>()), identifyBarcode: m.identifyBarcode }))
vi.mock('./books', async (orig) => ({ ...(await orig<object>()), identifyBook: m.identifyBook }))
vi.mock('./discogs', async (orig) => ({ ...(await orig<object>()), getRelease: m.getRelease, hasDiscogsToken: () => m.token }))
vi.mock('./photoItems', async (orig) => ({ ...(await orig<object>()), searchItems: m.searchItems }))

import { coverMatch, findCover, wantsCover } from './covers'

const cand = (title: string, artist: string, urls: string[] = [`https://img/${title}-${artist}.jpg`]): Candidate => ({
  key: `${title}:${artist}`,
  enriched: false,
  draft: { title, artist, coverUrls: urls } as CdDraft,
})
const cd = (over: Partial<Cd>): Cd =>
  ({ id: '1', media: 'cd', title: 'Paper Planets', artist: 'Velvet Atlas', coverUrls: [], genres: [], ...over }) as Cd
const loads = (good: string[]) => async (u: string) => good.includes(u)

afterEach(() => {
  vi.clearAllMocks()
  m.token = false
})

describe('coverMatch (recherche par titre)', () => {
  it('même titre et même artiste : retenu', () => {
    const c = coverMatch([cand('Paper Planets', 'Someone Else'), cand('Paper Planets', 'Velvet Atlas')], cd({}))
    expect(c?.draft.artist).toBe('Velvet Atlas')
  })
  it('même titre mais autre artiste : rien (pas la pochette d’un autre album)', () => {
    expect(coverMatch([cand('Paper Planets', 'Someone Else')], cd({}))).toBeUndefined()
  })
  it('« Greatest Hits » : seulement le même artiste, titre complet identique', () => {
    const queen = cd({ title: 'Greatest Hits', artist: 'Queen' })
    expect(coverMatch([cand('Greatest Hits', 'ABBA')], queen)).toBeUndefined()
    expect(coverMatch([cand('Greatest Hits II', 'Queen')], queen)).toBeUndefined()
    expect(coverMatch([cand('Greatest Hits', 'Queen')], queen)?.draft.artist).toBe('Queen')
    expect(coverMatch([cand('Greatest Hits', 'Queen')], cd({ title: 'Greatest Hits', artist: 'Various Artists' }))).toBeUndefined()
  })
  it('compilation sans artiste : titre identique exigé', () => {
    const various = cd({ title: 'Now Dance 2004', artist: 'Various Artists' })
    expect(coverMatch([cand('Now Dance 2005', 'Various')], various)).toBeUndefined()
    expect(coverMatch([cand('Now Dance 2004', 'Various')], various)).toBeDefined()
  })
  it('résultat sans pochette : ignoré', () => {
    expect(coverMatch([cand('Paper Planets', 'Velvet Atlas', [])], cd({}))).toBeUndefined()
  })
  it('films : titre identique, le réalisateur ne compte pas', () => {
    const film = cd({ media: 'video', title: 'Le Phare', artist: 'Réalisateur inconnu' })
    expect(coverMatch([cand('Le Phare', 'Hugo Blanc')], film)).toBeDefined()
    expect(coverMatch([cand('Le Phare 2', 'Hugo Blanc')], film)).toBeUndefined()
  })
})

describe('findCover', () => {
  it('compilation perso ou photo déjà prise : pas concernée', () => {
    expect(wantsCover(cd({ personalCompilation: true }))).toBe(false)
    expect(wantsCover(cd({ coverPhoto: 'data:' }))).toBe(false)
    expect(wantsCover(cd({}))).toBe(true)
  })
  it('édition Discogs d’abord (avec le jeton), image principale', async () => {
    m.token = true
    m.getRelease.mockResolvedValue({
      images: [
        { type: 'secondary', uri: 'https://dg/b.jpg' },
        { type: 'primary', uri: 'https://dg/a.jpg' },
      ],
    })
    const { urls } = await findCover(cd({ discogsReleaseId: 5, coverUrls: ['https://caa/dead.jpg'] }), loads(['https://dg/a.jpg']))
    expect(urls).toEqual(['https://dg/a.jpg', 'https://caa/dead.jpg'])
    expect(m.identifyBarcode).not.toHaveBeenCalled()
  })
  it('puis le code-barres, en sautant les adresses déjà essayées et les images qui ne se chargent pas', async () => {
    m.identifyBarcode.mockResolvedValue({ state: 'trouve', candidates: [cand('X', 'Y', ['https://caa/dead.jpg', 'https://dg/ok.jpg'])] })
    const { urls } = await findCover(cd({ barcode: '5099902988726', coverUrls: ['https://caa/dead.jpg'] }), loads(['https://dg/ok.jpg']))
    expect(urls?.[0]).toBe('https://dg/ok.jpg')
  })
  it('puis le titre ; rien de sûr : undefined', async () => {
    m.searchItems.mockResolvedValue([cand('Paper Planets', 'Other Band')])
    expect(await findCover(cd({}), loads(['https://img/Paper Planets-Other Band.jpg']))).toEqual({ failed: false })
  })
  it('livre : par l’ISBN', async () => {
    m.identifyBook.mockResolvedValue({ state: 'trouve', candidates: [cand('Le Jardin', 'Fontaine', ['https://ol/1.jpg'])] })
    const { urls } = await findCover(cd({ media: 'livre', barcode: '9782070368228' }), loads(['https://ol/1.jpg']))
    expect(urls).toEqual(['https://ol/1.jpg'])
  })
  it('une base en panne n’arrête pas la recherche', async () => {
    m.identifyBarcode.mockRejectedValue(new Error('réseau'))
    m.searchItems.mockResolvedValue([cand('Paper Planets', 'Velvet Atlas', ['https://t/ok.jpg'])])
    expect(await findCover(cd({ barcode: '5099902988726' }), loads(['https://t/ok.jpg']))).toEqual({
      urls: ['https://t/ok.jpg'],
      failed: true,
    })
  })
  it('base en panne et rien trouvé : à réessayer (failed)', async () => {
    m.identifyBarcode.mockRejectedValue(new Error('réseau'))
    m.searchItems.mockResolvedValue([])
    expect(await findCover(cd({ barcode: '5099902988726' }), loads([]))).toEqual({ failed: true })
  })
})
