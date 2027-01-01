import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveSeenItem, resolveSeenItems } from './photoItems'
import { settings } from './settings'
import { useFastClock } from '../test-clock'
import type { MediaKind } from '../lib/media'

useFastClock()

// Rangée de livres, films, jeux vidéo ou jeux de société lue sur une photo (01/01/2027) : la BnF est lente (0,1 s par
// notice) et Wikidata compte les demandes. Une rangée en envoie donc le moins possible. Aucune vraie demande.

const Q = 'http://www.wikidata.org/entity/'
const notice = (title: string, kind: string, author = 'Auteur') => `<srw:record><mxc:leader>00000n${kind}m</mxc:leader>
<mxc:datafield tag="200"><mxc:subfield code="a">${title}</mxc:subfield><mxc:subfield code="b">${kind === 'g' ? 'Images animées' : 'Texte imprimé'}</mxc:subfield></mxc:datafield>
<mxc:datafield tag="700"><mxc:subfield code="a">${author}</mxc:subfield></mxc:datafield></srw:record>`

interface World {
  /** Titres connus de Wikidata : l'objet « Q1 » est le premier. */
  wikidata?: string[]
  /** Notices de la BnF pour une demande (texte de la demande, nombre demandé). */
  bnf?: (query: string, max: number) => string[] | number
  /** Les demandes de détails qui portent sur plus d'un objet échouent. */
  heavy?: boolean
}
function serve({ wikidata = [], bnf = () => [], heavy }: World) {
  const asked = { search: 0, details: [] as number[], bnf: [] as number[], openLibrary: 0 }
  const json = (x: unknown) => new Response(JSON.stringify(x))
  vi.stubGlobal(
    'fetch',
    vi.fn(async (address: string) => {
      const url = new URL(address)
      const p = url.searchParams
      if (url.host === 'catalogue.bnf.fr') {
        const max = Number(p.get('maximumRecords'))
        asked.bnf.push(max)
        const answer = bnf(p.get('query')!, max)
        return typeof answer === 'number' ? new Response('', { status: answer }) : new Response(answer.slice(0, max).join(''))
      }
      if (url.host === 'openlibrary.org') {
        asked.openLibrary++
        return json({ docs: [] })
      }
      if (url.host === 'query.wikidata.org') {
        const ids = [...new Set(p.get('query')!.match(/wd:Q9\d+/g))].map((x) => Number(x.slice(5)))
        asked.details.push(ids.length)
        await new Promise((r) => setTimeout(r, 1000))
        if (heavy && ids.length > 1) return new Response('', { status: 500 })
        const type = p.get('query')!.includes('wd:Q11424') ? 'Q11424' : 'Q7889'
        const bindings = ids.map((i) => ({
          item: { value: `${Q}Q9${i}` },
          itemLabel: { value: wikidata[i] },
          type: { value: Q + type },
          bgg: { value: String(i + 1) },
        }))
        return json({ results: { bindings } })
      }
      if (url.host === 'www.wikidata.org') {
        asked.search++
        const text = (p.get('search') ?? p.get('srsearch')!.split(' haswb')[0]).toLowerCase()
        const ids = wikidata.flatMap((t, i) => (t.toLowerCase() === text ? [i] : []))
        if (p.get('search')) return json({ search: ids.map((i) => ({ id: `Q9${i}`, label: wikidata[i] })) })
        return json({ query: { search: ids.map((i) => ({ title: `Q9${i}` })) } })
      }
      return new Response('{}', { status: 404 })
    }),
  )
  return asked
}
const row = (titles: string[], media: MediaKind) =>
  Promise.all(
    resolveSeenItems(
      titles.map((title) => ({ title, confidence: 'haute' as const })),
      media,
    ),
  )
const names = Array.from({ length: 12 }, (_, i) => `Objet numero ${i}`)

beforeEach(() => {
  settings.language = 'fr'
  settings.country = 'FR'
})
afterEach(() => vi.unstubAllGlobals())

describe('photo d’une rangée : films, jeux vidéo et jeux de société', () => {
  it.each(['video', 'jeu'] as const)(
    '%s : titres connus de Wikidata, la BnF n’est pas attendue et les détails sont groupés',
    async (media) => {
      const asked = serve({ wikidata: names })
      const found = await row(names, media)
      expect(found.map((f) => f.chosen?.draft.title)).toEqual(names)
      expect(asked.bnf).toEqual([])
      expect(asked.search).toBe(12)
      expect(asked.details.length).toBeLessThan(8)
      expect(asked.details.reduce((a, b) => a + b)).toBe(12)
    },
  )

  it('jeux de société : une seule recherche par jeu, au lieu de trois', async () => {
    const asked = serve({ wikidata: names })
    const found = await row(names, 'societe')
    expect(found.map((f) => f.chosen?.draft.bggId)).toEqual(names.map((_, i) => String(i + 1)))
    expect(asked.search).toBe(12)
  })

  it('un groupe de détails refusé : chaque objet est redemandé seul', async () => {
    const asked = serve({ wikidata: names, heavy: true })
    const found = await row(names, 'jeu')
    expect(found.map((f) => f.chosen?.draft.title)).toEqual(names)
    expect(asked.details.some((n) => n > 1)).toBe(true)
  })

  it('film inconnu de Wikidata : la BnF est interrogée, pour les films seulement', async () => {
    const queries: string[] = []
    serve({ wikidata: [names[0]], bnf: (q) => (queries.push(q), [notice('Film rare', 'g')]) })
    const found = await row([names[0], 'Film rare'], 'video')
    expect(found[1].chosen?.draft.title).toBe('Film rare')
    expect(queries).toEqual(['bib.title all "Film rare" and bib.doctype any "h"'])
  })
})

describe('photo d’une rangée : livres', () => {
  it('titre exact dans les dix premières notices : ni les suivantes, ni Open Library', async () => {
    const asked = serve({ bnf: () => [notice('Dune', 'a'), ...Array<string>(40).fill(notice('Autour de Dune', 'a'))] })
    const found = await row(['Dune', 'Dune'], 'livre')
    expect(found[0].chosen?.draft.title).toBe('Dune')
    expect(asked.bnf).toEqual([10, 10])
    expect(asked.openLibrary).toBe(0)
  })

  it('titre exact plus loin : trouvé quand même', async () => {
    const asked = serve({ bnf: () => [...Array<string>(20).fill(notice('Études sur la saga', 'a')), notice('Dune', 'a')] })
    const found = await row(['Dune', 'Dune'], 'livre')
    expect(found[0].chosen?.draft.title).toBe('Dune')
    expect(asked.bnf).toContain(30)
  })

  it('un livre seul : recherche complète, comme avant', async () => {
    const asked = serve({ bnf: () => [notice('Dune', 'a')] })
    await resolveSeenItem({ title: 'Dune', confidence: 'haute' }, 'livre')
    expect(asked.bnf).toEqual([30])
    expect(asked.openLibrary).toBe(1)
  })

  it('la BnF refuse deux fois de suite : on insiste', async () => {
    let n = 0
    serve({ bnf: () => (++n <= 2 ? 429 : [notice('Dune', 'a')]) })
    expect((await row(['Dune', 'Dune'], 'livre')).map((f) => f.chosen?.draft.title)).toEqual(['Dune', 'Dune'])
  })
})
