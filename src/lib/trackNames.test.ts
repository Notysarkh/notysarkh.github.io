import { describe, expect, it } from 'vitest'
import { playersOf, type JellyfinSession } from './jellyfin'
import { trackNames } from './trackNames'

// Session copiée d'un vrai serveur Jellyfin 12.4.
const session: JellyfinSession = {
  Id: 's',
  DeviceName: 'TEST',
  SupportsRemoteControl: true,
  SupportedCommands: ['SetVolume', 'SetAudioStreamIndex', 'SetSubtitleStreamIndex'],
  NowPlayingItem: {
    Id: 'f',
    MediaStreams: [
      { Type: 'Video', Index: 0, DisplayTitle: '240p' },
      { Type: 'Audio', Index: 1, Language: 'fra', DisplayTitle: 'French - AAC' },
      { Type: 'Audio', Index: 2, Language: 'eng', DisplayTitle: 'English - AAC' },
      { Type: 'Subtitle', Index: 3, Language: 'fre', DisplayTitle: 'French - Forced' },
      { Type: 'Subtitle', Index: 4, Language: 'fra', DisplayTitle: 'French' },
      { Type: 'Subtitle', Index: 5, Language: null, DisplayTitle: null },
    ],
  },
  PlayState: { VolumeLevel: 37, AudioStreamIndex: 2, SubtitleStreamIndex: -1 },
}
const tuning = (s: JellyfinSession) => playersOf([s], 'Video', 'moi')[0].tuning

describe('volume, langue et sous-titres', () => {
  it('donne le nom des pistes, et distingue deux pistes de la même langue', () => {
    const x = tuning(session)
    expect(x).toMatchObject({ volume: 37, audioNow: 2, subtitleNow: -1 })
    expect(trackNames(x.audio)).toEqual(['Français', 'Anglais'])
    expect(trackNames(x.subtitles)).toEqual(['French - Forced', 'French', 'Piste 3'])
  })

  it('ne propose que ce que le lecteur accepte, et rien quand il n’y a pas de choix', () => {
    expect(tuning({ ...session, SupportedCommands: [] })).toEqual({ audio: [], audioNow: 2, subtitles: [], subtitleNow: -1 })
    const MediaStreams = session.NowPlayingItem!.MediaStreams!.slice(0, 2)
    expect(tuning({ ...session, NowPlayingItem: { MediaStreams } })).toMatchObject({ audio: [], subtitles: [] })
  })
})
