import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import type { JellyfinItem } from '../lib/jellyfin'
import { compareBooks } from '../lib/jellyfinBooks'
import { compareWithJellyfin } from '../lib/jellyfinCompare'
import { rowOf } from './jellyfinAdd'

const season = (n: number): JellyfinItem => ({ Id: `s${n}`, Type: 'Season', SeriesId: 's', IndexNumber: n })
const again = (draft: object, item: JellyfinItem, seasons: JellyfinItem[] = []) =>
  compareWithJellyfin([{ ...draft, id: 'a' } as Cd], [item], seasons)

describe('une fiche depuis Jellyfin', () => {
  it('film : numérique seul, ses numéros, et rien des textes du serveur', () => {
    const film = {
      Id: '1',
      Type: 'Movie',
      Name: 'TEST Film (2001) [tmdbid-7]',
      ProductionYear: 2001,
      ProviderIds: { Tmdb: '7', Imdb: 'tt7' },
    }
    const { draft } = rowOf({ ...film, Overview: 'Texte du serveur' } as JellyfinItem, undefined, 'video')
    expect(draft).toMatchObject({ title: 'TEST Film', year: 2001, tmdbId: 'movie:7', imdbId: 'tt7', noBox: true })
    expect(draft.digital).toEqual({ stores: ['Jellyfin'], only: true })
    expect(JSON.stringify(draft)).not.toContain('Texte du serveur')
  })
  it('série : ses saisons, et elle n’est plus proposée ensuite', () => {
    const show = { Id: 's', Type: 'Series', Name: 'TEST Série', ProductionYear: 2010 }
    const all = [season(1), season(2), season(3)]
    const whole = rowOf(show, [1, 2, 3], 'video').draft
    expect(whole).toMatchObject({ title: 'TEST Série', series: 'TEST Série', seasons: [1, 2, 3] })
    expect(again(whole, show, all)).toMatchObject({ both: [{ id: 'a' }], serverOnly: [] })
    expect(rowOf(show, [2], 'video').draft).toMatchObject({ title: 'TEST Série, saison 2', volume: 2 })
    const rest = rowOf(show, [2, 3], 'video').draft
    expect(again(rest, show, all).serverOnly).toEqual([{ item: show, seasons: [1] }])
  })
  it('album : artiste et numéros MusicBrainz', () => {
    const album = {
      Id: '1',
      Type: 'MusicAlbum',
      Name: 'TEST Album',
      AlbumArtist: 'Les Testeurs',
      ProviderIds: { MusicBrainzReleaseGroup: 'G' },
    }
    const { draft } = rowOf(album, undefined, 'cd')
    expect(draft).toMatchObject({ title: 'TEST Album', artist: 'Les Testeurs', mbReleaseGroupId: 'g' })
    expect(again(draft, album)).toMatchObject({ both: [{ id: 'a' }] })
  })
  it('BD : série et tome lus dans le nom du fichier, et elle n’est plus proposée ensuite', () => {
    const file = { Id: '1', Type: 'Book', Name: 'TEST Brume T05', SeriesName: 'bd', Path: '/bd/TEST Brume T05.cbz' }
    const { draft } = rowOf(file, undefined, 'livre')
    expect(draft).toMatchObject({ title: 'TEST Brume', series: 'TEST Brume', volume: 5, noBox: true })
    expect(compareBooks([{ ...draft, id: 'a' } as Cd], [file])).toMatchObject({ both: [{ id: 'a' }], serverOnly: [] })
  })
})
