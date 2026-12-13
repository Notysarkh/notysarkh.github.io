import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fuzzyTerms } from '../lib/fuzzy'
import { fuzzyReleaseGroupQuery } from './musicbrainz'
import { fuzzyOpenLibraryQuery } from './books'
import { searchWikidataFilms } from './wikidata'

// Recherches en ligne tolérantes aux fautes de frappe (13/12/2026) : réponses simulées (bases non joignables en développement).

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('recherche en ligne avec fautes', () => {
  it('ajoute « ~ » aux mots de 4 lettres ou plus et retire les signes spéciaux', () => {
    expect(fuzzyTerms('Le Seigneur des "Anneaux": tome 1')).toEqual(['Le', 'Seigneur~', 'des', 'Anneaux~', 'tome~', '1'])
    expect(fuzzyTerms(' ** ')).toEqual([])
  })

  it('MusicBrainz : titre et artiste', () => {
    expect(fuzzyReleaseGroupQuery('Beatls', 'Abey Road')).toBe('releasegroup:(Abey~ AND Road~) AND artist:(Beatls~)')
    expect(fuzzyReleaseGroupQuery('', 'Thriler')).toBe('releasegroup:(Thriler~)')
  })

  it('Open Library : titre et auteur', () => {
    expect(fuzzyOpenLibraryQuery('Harry Poter', '')).toBe('title:(Harry~ AND Poter~)')
  })

  it('films Wikidata : « Incepton » ne donne rien en exact, puis Inception grâce à la recherche avec fautes', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        const u = new URL(url)
        if (u.searchParams.get('action') === 'wbsearchentities') return new Response(JSON.stringify({ search: [] }), { status: 200 })
        if (u.searchParams.get('list') === 'search')
          return new Response(JSON.stringify({ query: { search: [{ title: 'Q25188' }] } }), { status: 200 })
        const row = {
          item: { value: 'http://www.wikidata.org/entity/Q25188' },
          itemLabel: { value: 'Inception' },
          type: { value: 'http://www.wikidata.org/entity/Q11424' },
          date: { value: '2010-07-08T00:00:00Z' },
        }
        return new Response(JSON.stringify({ results: { bindings: [row] } }), { status: 200 })
      }),
    )
    const found = await searchWikidataFilms('Incepton')
    expect(found.map((c) => c.draft.title)).toEqual(['Inception'])
    expect(found[0].draft.year).toBe(2010)
    const fuzzy = calls.map((c) => new URL(c).searchParams.get('srsearch')).find(Boolean)
    expect(fuzzy).toContain('Incepton~')
    expect(fuzzy).toContain('P31=Q11424')
  })
})
