import { describe, expect, it } from 'vitest'
import manifest from '../../android/app/src/main/AndroidManifest.xml?raw'
import {
  albumLink,
  deviceOf,
  linkFor,
  pickAlbumLinks,
  serviceOfProvider,
  SERVICES,
  servicesFor,
  streamGroups,
  streamMedia,
} from './streaming'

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

  it('l’appli du service d’abord : Android, iPhone, ordinateur', () => {
    const prime = streamGroups(['prime'], 'video', 'FR', 'TEST Un').search[0]
    const site = 'https://www.primevideo.com/search?phrase=TEST%20Un'
    expect(linkFor(prime, 'other')).toBe(site)
    expect(linkFor(prime, 'ios')).toBe('https://app.primevideo.com/search?query=TEST%20Un')
    expect(linkFor(prime, 'android')).toBe(
      'intent://app.primevideo.com/search?query=TEST%20Un#Intent;scheme=https;package=com.amazon.avod.thirdpartyclient;' +
        `S.browser_fallback_url=${encodeURIComponent(site)};end`,
    )
    const page = 'https://www.primevideo.com/detail/amzn1.dv.gti.test'
    const known = streamGroups(['prime'], 'video', 'FR', 'TEST', { links: { prime: page }, offered: ['prime'] }).offered[0]
    expect([known.url, known.appUrl]).toEqual([page, 'https://app.primevideo.com/detail?gti=amzn1.dv.gti.test'])
  })

  it('Kindle : l’appli ou la liseuse en ligne du pays, jamais la boutique', () => {
    const kindle = streamGroups(['kindle'], 'livre', 'FR', 'TEST').home[0]
    expect(kindle).toMatchObject({ url: 'https://lire.amazon.fr/', copy: true })
    expect(linkFor(kindle, 'android')).toContain('package=com.amazon.kindle;')
  })

  it('appareil reconnu, iPad compris', () => {
    expect(deviceOf('Mozilla/5.0 (Linux; Android 10; K)', 5)).toBe('android')
    expect(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', 5)).toBe('ios')
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios')
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('other')
  })

  it('appli Android : chaque appli de service est déclarée (sinon Android la cache)', () => {
    const declared = [...manifest.matchAll(/<package android:name="([^"]+)"/g)].map((m) => m[1])
    expect(declared.sort()).toEqual(SERVICES.flatMap((s) => s.android ?? []).sort())
  })
})
