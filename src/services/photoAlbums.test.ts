import { afterEach, describe, expect, it, vi } from 'vitest'
import { perf } from './perf'
import { resolveSeenItems } from './photoItems'
import { settings } from './settings'
import { useFastClock } from '../test-clock'

useFastClock()

// Une rangée de CD lue sur une photo : les disques sont cherchés par groupes. Un par un, 23 CD prenaient plusieurs
// minutes (01/01/2027), car MusicBrainz n'accepte qu'une demande par seconde et en refuse souvent. Aucune vraie demande.

const group = (title: string, artist: string, type = 'Album') => ({
  id: `${title}-${type}`,
  title,
  'primary-type': type,
  'artist-credit': [{ name: artist, artist: { id: artist, name: artist, 'sort-name': artist } }],
})
/** Répond à chaque demande MusicBrainz avec `mb`, à Discogs avec `discogs` ; note les recherches reçues. */
function serve(mb: (query: string, n: number) => object[] | number, discogs: object[] = []) {
  const asked = { mb: [] as string[], discogs: [] as string[] }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (address: string) => {
      const url = new URL(address)
      if (url.host === 'api.discogs.com') {
        asked.discogs.push(url.searchParams.get('release_title')!)
        return new Response(JSON.stringify({ results: discogs }))
      }
      const query = url.searchParams.get('query')!
      asked.mb.push(query)
      const answer = mb(query, asked.mb.length)
      return typeof answer === 'number'
        ? new Response('{}', { status: answer })
        : new Response(JSON.stringify({ 'release-groups': answer }))
    }),
  )
  return asked
}
const seen = (title: string, creator?: string) => ({ title, creator, confidence: 'haute' as const })

afterEach(() => {
  vi.unstubAllGlobals()
  settings.discogsToken = ''
})

describe('photo d’une rangée de CD', () => {
  it('20 disques : trois demandes, et chacun reçoit son album', async () => {
    const albums = Array.from({ length: 20 }, (_, i) => ({ title: `Disque numéro ${i}`, artist: `Groupe ${i}` }))
    const asked = serve((q) => albums.filter((a) => q.includes(`"${a.title}"`)).map((a) => group(a.title, a.artist)))
    const found = await Promise.all(
      resolveSeenItems(
        albums.map((a) => seen(a.title, a.artist)),
        'cd',
      ),
    )
    expect(found.map((f) => f.chosen?.draft.title)).toEqual(albums.map((a) => a.title))
    expect(asked.mb).toHaveLength(3)
    await vi.waitFor(() => expect(perf.photoSearches.at(-1)).toMatchObject({ what: 'cd', items: 20, found: 20 }))
  })

  it('même titre, deux artistes : chacun le sien, et l’album plutôt que le single', async () => {
    serve(() => [group('Thriller', 'Artiste A', 'Single'), group('Thriller', 'Artiste A'), group('Thriller', 'Groupe B')])
    const [a, b] = await Promise.all(resolveSeenItems([seen('Thriller', 'Artiste A'), seen('Thriller', 'Groupe B')], 'cd'))
    expect(a.chosen?.key).toBe('mb:Thriller-Album')
    expect(a.chosen?.draft.artist).toBe('Artiste A')
    expect(b.chosen?.draft.artist).toBe('Groupe B')
  })

  it('mal lu : une 2e demande pour lui seul ; les autres n’attendent pas', async () => {
    let free = () => {}
    const held = new Promise<void>((r) => (free = r))
    const asked = serve((q) => (q.includes('~') ? [group('Abbey Road', 'The Beatles')] : [group('Nevermind', 'Nirvana')]))
    const answer = fetch
    vi.stubGlobal('fetch', async (u: string) => {
      if (u.includes('~') || u.includes('%7E')) await held
      return answer(u)
    })
    const [ok, late] = resolveSeenItems([seen('Nevermind', 'Nirvana'), seen('Abey Road', 'Beatls')], 'cd')
    expect((await ok).chosen?.draft.title).toBe('Nevermind')
    free()
    expect((await late).chosen?.draft.title).toBe('Abbey Road')
    expect(asked.mb).toHaveLength(2)
    expect(asked.mb[1]).not.toContain('Nevermind')
  })

  it('absent de MusicBrainz : Discogs est interrogé pour ce disque seulement', async () => {
    settings.discogsToken = 'local-test-placeholder'
    const asked = serve(
      (q) => (q.includes('Nevermind') ? [group('Nevermind', 'Nirvana')] : []),
      [{ id: 7, type: 'master', title: 'Groupe Rare - Disque Rare' }],
    )
    const found = await Promise.all(resolveSeenItems([seen('Nevermind', 'Nirvana'), seen('Disque Rare', 'Groupe Rare')], 'cd'))
    expect(found.map((f) => f.chosen?.draft.title)).toEqual(['Nevermind', 'Disque Rare'])
    expect(asked.discogs).toEqual(['Disque Rare'])
  })

  it('MusicBrainz saturé : on insiste ; en panne pour de bon, l’erreur est dite pour chaque disque', async () => {
    serve((_, n) => (n <= 10 ? 503 : [group('Nevermind', 'Nirvana'), group('Dummy', 'Portishead')]))
    const two = [seen('Nevermind', 'Nirvana'), seen('Dummy', 'Portishead')]
    expect((await Promise.all(resolveSeenItems(two, 'cd'))).map((f) => f.chosen?.draft.title)).toEqual(['Nevermind', 'Dummy'])
    serve(() => 503)
    for (const f of await Promise.all(resolveSeenItems(two, 'cd'))) expect(f.error).toContain("MusicBrainz n'a pas répondu")
  })

  it('titre en japonais : il ne prend pas l’album d’un autre', async () => {
    serve(() => [group('Nevermind', 'Nirvana'), group('無罪モラトリアム', '椎名林檎')])
    const [a, b] = await Promise.all(resolveSeenItems([seen('無罪モラトリアム', '椎名林檎'), seen('Nevermind', 'Nirvana')], 'cd'))
    expect(a.candidates[0].draft.title).toBe('無罪モラトリアム')
    expect(a.candidates).toHaveLength(1)
    expect(b.chosen?.draft.title).toBe('Nevermind')
  })
})
