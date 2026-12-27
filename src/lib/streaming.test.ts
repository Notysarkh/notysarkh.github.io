import { describe, expect, it } from 'vitest'
import { albumLink, pickAlbumLinks, serviceOfProvider, servicesFor, streamGroups, streamMedia } from './streaming'

describe('services en ligne', () => {
  it('pas de lecture en ligne pour les jeux ; Canal+ et Arte en France seulement', () => {
    expect(streamMedia('jeu')).toBeUndefined()
    expect(streamMedia('societe')).toBeUndefined()
    const ids = (c: 'FR' | 'US') => servicesFor('video', c).map((s) => s.id)
    expect(ids('FR')).toEqual(expect.arrayContaining(['canal', 'arte']))
    expect(ids('US')).not.toContain('canal')
  })

  it('page d’album : réécrite pour l’appli du service et le pays', () => {
    const url = (u: string) => albumLink(u, 'FR')?.url
    expect(url('https://www.qobuz.com/gb-en/album/test-titre/0724384960650')).toBe('https://open.qobuz.com/album/0724384960650')
    expect(url('https://itunes.apple.com/gb/album/id697194953')).toBe('https://music.apple.com/fr/album/697194953')
    expect(url('https://music.apple.com/gb/album/test/697194953')).toBe('https://music.apple.com/fr/album/697194953')
    expect(url('https://www.deezer.com/fr/album/302127')).toBe('https://www.deezer.com/album/302127')
    expect(url('https://music.amazon.com/albums/B0064UPU4G')).toBe('https://music.amazon.fr/albums/B0064UPU4G')
  })

  it('ignorés : disque en vente, artiste, adresse trompeuse ou illisible', () => {
    for (const u of [
      'https://www.amazon.fr/gp/product/B000059MEL',
      'https://www.deezer.com/artist/27',
      'https://faux.test/album/302127',
      'https://fauxqobuz.com/album/123',
      'pas une adresse',
    ])
      expect(albumLink(u, 'FR')).toBeUndefined()
  })

  it('plusieurs éditions : la mienne d’abord, sinon la plus citée', () => {
    const album = (n: number) => `https://www.deezer.com/album/${n}`
    const editions = [
      { barcode: '724384960650', urls: [album(1), album(1)] },
      { barcode: '0724384960650', urls: [album(1)] },
      { barcode: '5099902987620', urls: [album(2)] },
    ]
    expect(pickAlbumLinks(editions, 'FR').deezer).toBe(album(1))
    expect(pickAlbumLinks(editions, 'FR', '5099902987620').deezer).toBe(album(2))
    expect(pickAlbumLinks([{ barcode: null, urls: [] }], 'FR')).toEqual({})
  })

  it('musique : exact si connu, sinon recherche ; seulement mes services', () => {
    const g = streamGroups(['qobuz', 'ytmusic', 'netflix'], 'cd', 'FR', 'TEST & Un', { links: { qobuz: 'https://open.qobuz.com/album/1' } })
    expect(g.exact.map((l) => l.id)).toEqual(['qobuz'])
    expect(g.search.map((l) => l.url)).toEqual(['https://music.youtube.com/search?q=TEST%20%26%20Un'])
    expect(g.offered).toEqual([])
  })

  it('film : une page connue ne sert que si le film est annoncé dans l’abonnement', () => {
    const links = { netflix: 'https://www.netflix.com/title/1' }
    const mine = ['netflix', 'canal']
    const unknown = streamGroups(mine, 'video', 'FR', 'TEST', { links })
    expect(unknown.offered).toEqual([])
    expect(unknown.search[0].url).toContain('/search?q=TEST')
    expect(unknown.home[0]).toMatchObject({ id: 'canal', copy: true })
    const announced = streamGroups(mine, 'video', 'FR', 'TEST', { links, offered: ['netflix', 'canal'] })
    expect(announced.offered.map((l) => [l.url, l.copy])).toEqual([
      ['https://www.netflix.com/title/1', false],
      ['https://www.canalplus.com/', true],
    ])
  })

  it('noms de JustWatch : formules reconnues, chaînes en option ignorées', () => {
    expect(serviceOfProvider('Netflix Standard with Ads')).toBe('netflix')
    expect(serviceOfProvider('Amazon Prime Video')).toBe('prime')
    expect(serviceOfProvider('Canal+')).toBe('canal')
    expect(serviceOfProvider('Disney Plus')).toBe('disney')
    expect(serviceOfProvider('HBO Max Amazon Channel')).toBeUndefined()
    expect(serviceOfProvider('Autre TEST')).toBeUndefined()
  })
})
