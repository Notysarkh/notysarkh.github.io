import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import { matchItem, playersOf, serverUrl, type JellyfinItem } from './jellyfin'

const cd = (o: Partial<Cd>) => ({ id: 'a', title: 'TEST Film', artist: 'Artiste TEST', media: 'video', ...o }) as Cd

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
  it('reconnaît l’objet en lecture, même par un épisode', () => {
    const playing = {
      ...tv,
      NowPlayingItem: { Id: 'e1', SeriesId: 's', SeriesName: 'TEST Série', Name: 'Un' },
      PlayState: { IsPaused: true },
    }
    expect(playersOf([playing], 'Video', 'moi', 's')[0]).toMatchObject({ mine: true, paused: true, playing: 'TEST Série · Un' })
    expect(playersOf([playing], 'Video', 'moi', 'z')[0].mine).toBe(false)
  })
  it('deux lecteurs du même nom sont distingués', () => {
    expect(playersOf([tv, { ...tv, Id: '2', DeviceId: 'b', Client: 'Kodi' }], 'Video', 'moi').map((p) => p.name)).toEqual([
      'Salon (Android TV)',
      'Salon (Kodi)',
    ])
  })
})
