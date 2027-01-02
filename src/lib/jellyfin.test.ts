import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import {
  boxFilms,
  episodeChoice,
  episodeChoices,
  firstChoice,
  matchItem,
  playersOf,
  seasonsOfItem,
  serverUrl,
  type JellyfinItem,
} from './jellyfin'

const cd = (o: Partial<Cd>) => ({ id: 'a', title: 'TEST Film', artist: 'Artiste TEST', media: 'video', genres: [], ...o }) as Cd

describe('adresse du serveur Jellyfin', () => {
  it('complète ce qui manque : http, port, /web copié du navigateur', () => {
    expect(serverUrl('192.168.1.20')).toEqual({ url: 'http://192.168.1.20:8096' })
    expect(serverUrl(' http://nas.local:8097/web/#/home ')).toEqual({ url: 'http://nas.local:8097' })
    expect(serverUrl('192.168.1.20:80')).toEqual({ url: 'http://192.168.1.20' })
    expect(serverUrl('https://films.example.com/jellyfin/web/index.html')).toEqual({ url: 'https://films.example.com/jellyfin' })
  })
  it('sans chiffrement, seulement vers la maison', () => {
    for (const host of ['10.0.0.5', '172.20.1.1', '100.100.1.1', 'nas', 'nas.lan', '[fd00::1]'])
      expect(serverUrl(host)).toHaveProperty('url')
    for (const host of ['films.example.com', '8.8.8.8', '172.32.0.1', 'http://100.1.1.1', 'nas.local.example.com', '[2001:db8::1]'])
      expect(serverUrl(host)).toEqual({ error: 'public' })
  })
  it('refuse le reste', () => {
    for (const text of ['', 'pas une adresse', 'ftp://nas', 'http://moi:secret@nas'])
      expect(serverUrl(text)).toEqual({ error: 'illisible' })
  })
})

describe('l’objet dans Jellyfin', () => {
  const film = (Id: string, o: Partial<JellyfinItem> = {}): JellyfinItem => ({
    Id,
    Name: 'TEST Film',
    Type: 'Movie',
    ProductionYear: 2001,
    ...o,
  })

  it('film : le numéro d’abord, sans confondre film et série', () => {
    const items = [
      film('serie', { Type: 'Series', ProviderIds: { Tmdb: '1' } }),
      film('film', { Name: 'Autre', ProviderIds: { Tmdb: '1', Imdb: 'tt1' } }),
    ]
    expect(matchItem(cd({ tmdbId: 'movie:1' }), items)?.Id).toBe('film')
    expect(matchItem(cd({ tmdbId: 'tv:1' }), items)?.Id).toBe('serie')
    expect(matchItem(cd({ imdbId: 'tt1' }), items)?.Id).toBe('film')
  })
  it('film sans numéro : titre et année ; au moindre doute, rien', () => {
    const items = [film('a'), film('b', { ProductionYear: 1960 })]
    expect(matchItem(cd({ year: 2002 }), items)?.Id).toBe('a')
    expect(matchItem(cd({ year: 1980 }), items)).toBeUndefined()
    expect(matchItem(cd({}), items)).toBeUndefined()
    expect(matchItem(cd({ year: 2001, boxSet: true } as Partial<Cd>), items)).toBeUndefined()
  })
  it('album : MusicBrainz, sinon titre et artiste', () => {
    const items: JellyfinItem[] = [
      { Id: 'x', Name: 'Autre', Type: 'MusicAlbum', AlbumArtist: 'Z', ProviderIds: { MusicBrainzReleaseGroup: 'G' } },
      { Id: 'y', Name: 'Test album', Type: 'MusicAlbum', AlbumArtist: 'Artiste TEST' },
    ]
    expect(matchItem(cd({ media: 'cd', mbReleaseGroupId: 'g' }), items)?.Id).toBe('x')
    expect(matchItem(cd({ media: 'cd', title: 'TEST Album' }), items)?.Id).toBe('y')
    expect(matchItem(cd({ media: 'cd', title: 'TEST Album', artist: 'Un autre' }), items)).toBeUndefined()
  })
})

describe('saga et série', () => {
  const movie = (Id: string, Name: string, ProductionYear?: number): JellyfinItem => ({ Id, Name, ProductionYear, Type: 'Movie' })
  const box = (o: Partial<Cd>) => cd({ boxSet: true, title: 'TEST Trio, l’intégrale', ...o } as Partial<Cd>)
  const items = [
    movie('2', 'TEST Trio - La Suite (2003)', 2003),
    movie('1', 'TEST Trio : Le Début', 2001),
    movie('x', 'Un autre film'),
    movie('y', 'TEST Trionyx'),
  ]
  const ids = (list: JellyfinItem[]) => list.map((i) => i.Id)

  it('coffret : les films de sa liste, dans son ordre, même sous un titre plus long', () => {
    expect(ids(boxFilms(box({ contents: ['La suite', 'TEST Trio : Le début', 'Absent'] }), items).films)).toEqual(['2', '1'])
    // Un mot seul ne suffit que dans la saga.
    expect(ids(boxFilms(box({ contents: ['film'] }), items).films)).not.toContain('x')
  })
  it('coffret sans liste : la collection de la saga, ou les films qui en portent le nom', () => {
    expect(ids(boxFilms(box({}), items).films)).toEqual(['1', '2'])
    expect(boxFilms(box({}), [...items, { Id: 'c', Name: 'TEST Trio - Saga', Type: 'BoxSet' }]).collection?.Id).toBe('c')
  })
  it('un film du coffret, seul : par la fin de son titre, dans sa saga', () => {
    const alone = (title: string) => matchItem(cd({ title, series: 'TEST Trio', genres: [] }), items)?.Id
    expect(alone('La suite')).toBe('2')
    expect(alone('Début')).toBe('1')
    expect(alone('film')).toBeUndefined()
  })
  it('une saison retrouve sa série, sans numéro et malgré l’année', () => {
    const series: JellyfinItem[] = [
      { Id: 's', Name: 'TEST Série', Type: 'Series', ProductionYear: 2010 },
      { Id: 'f', Name: 'TEST Série', Type: 'Movie' },
    ]
    for (const o of [
      { title: 'TEST Série, saison 2', year: 2014 },
      { title: 'TEST Série — saisons 1 à 3' },
      { title: 'Autre', series: 'TEST Série' },
      { title: 'X', series: 'TEST Série, l’intégrale des saisons 1 à 5' },
    ])
      expect(matchItem(cd({ genres: ['Série TV'], ...o }), series)?.Id).toBe('s')
    expect(seasonsOfItem(cd({ title: 'TEST Série, saison 2', genres: [] }))).toEqual([2])
    expect(seasonsOfItem(cd({ genres: ['Série TV'], volume: 3 }))).toEqual([3])
    expect(seasonsOfItem(cd({ genres: [], volume: 3 }))).toEqual([])
  })
  it('propose le premier épisode pas encore vu de la bonne saison, jamais un épisode sans fichier', () => {
    const e = (season: number, n: number, Played = false, LocationType = 'FileSystem'): JellyfinItem => ({
      Id: `${season}-${n}`,
      Name: 'TEST',
      ParentIndexNumber: season,
      IndexNumber: n,
      LocationType,
      UserData: { Played },
    })
    const list = episodeChoices([e(0, 1), e(1, 1), e(2, 1, true), e(2, 2), e(2, 3, false, 'Virtual')])
    expect(list.map((c) => c.id)).toEqual(['0-1', '1-1', '2-1', '2-2'])
    expect(list[3].label).toBe('2. TEST')
    expect(episodeChoice(list, 2, 2)?.id).toBe('2-2')
    expect(episodeChoice(list, 2, 3)).toBeUndefined()
    expect(firstChoice(list, [2])?.id).toBe('2-2')
    // Après le dernier vu, comme Jellyfin : le 1-1 a été sauté.
    expect(firstChoice(list)?.id).toBe('2-2')
    // Saison absente de Jellyfin : la série reste lisible.
    expect(firstChoice(list, [7])?.id).toBe('2-2')
  })
})

describe('lecteurs', () => {
  const tv = {
    Id: '1',
    DeviceId: 'tv',
    DeviceName: 'Salon',
    Client: 'Android TV',
    SupportsRemoteControl: true,
    PlayableMediaTypes: ['Video'],
  }
  it('garde ceux qui obéissent et savent lire, sauf ce téléphone', () => {
    const list = [tv, { ...tv, Id: '2', DeviceId: 'moi' }, { ...tv, Id: '3', DeviceId: 'x', SupportsRemoteControl: false }]
    expect(playersOf(list, 'Video', 'moi').map((p) => p.id)).toEqual(['1'])
    expect(playersOf(list, 'Audio', 'moi')).toEqual([])
  })
  it('dit ce qui passe, avec sa série', () => {
    const playing = { ...tv, NowPlayingItem: { Id: 'e1', SeriesName: 'TEST Série', Name: 'Un' }, PlayState: { IsPaused: true } }
    expect(playersOf([playing], 'Video', 'moi')[0]).toMatchObject({ ids: ['e1'], paused: true, playing: 'TEST Série · Un' })
  })
  it('deux lecteurs du même nom sont distingués', () => {
    expect(playersOf([tv, { ...tv, Id: '2', DeviceId: 'b', Client: 'Kodi' }], 'Video', 'moi').map((p) => p.name)).toEqual([
      'Salon (Android TV)',
      'Salon (Kodi)',
    ])
  })
})
