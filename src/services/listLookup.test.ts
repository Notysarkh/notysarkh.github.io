import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CdDraft } from '../db/types'
import type { MediaKind } from '../lib/media'
import { useFastClock } from '../test-clock'
import type { ListRow } from './listImport'
import { mergeFound } from './listImport'
import { lookupListRow } from './listLookup'

useFastClock()

// Importer une liste : le code-barres d'un film ou d'un jeu passe avant son titre. Aucune vraie demande.

const xml = (name: string) => readFileSync(`src/services/fixtures/${name}`, 'utf8')
let urls: string[] = []

/** La BnF ne connaît que ce code ; les autres bases ne savent rien. */
function serve(code: string, file: string) {
  urls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(decodeURIComponent(String(url).replace(/\+/g, ' ')))
      if (url.includes('bnf.fr') && url.includes(code)) return new Response(xml(file))
      return new Response(url.includes('bnf.fr') ? '<srw:numberOfRecords>0</srw:numberOfRecords>' : '{}')
    }),
  )
}
const row = (media: MediaKind, title: string, barcode: string) =>
  ({
    quantity: 1,
    draft: { media, title, barcode, artist: 'Inconnu', genres: [], styles: [], coverUrls: [] } as unknown as CdDraft,
  }) as ListRow

beforeEach(() => vi.stubGlobal('navigator', { onLine: true }))
afterEach(() => vi.unstubAllGlobals())

describe('liste importée : recherche par code-barres', () => {
  it('jeu vidéo : trouvé par son code, avec sa console', async () => {
    serve('5026555190541', 'bnf-jeu-5026555190541.xml')
    const { identifyGame } = await import('./games')
    const known = (await identifyGame('5026555190541')).candidates[0].draft
    const r = row('jeu', known.title, '5026555190541')
    const found = await lookupListRow(r, 'jeu')
    expect(found).toMatchObject({ title: known.title, barcode: '5026555190541' })
    expect(mergeFound(r.draft, found!).confidenceReasons[0]).toContain('code-barres')
  })

  it('film : trouvé par son code', async () => {
    serve('3333290001387', 'bnf-coffret-3333290001387.xml')
    const { identifyFilm } = await import('./films')
    const known = (await identifyFilm('3333290001387')).candidates[0].draft
    expect(await lookupListRow(row('video', known.title, '3333290001387'), 'video')).toMatchObject({ barcode: '3333290001387' })
  })

  it('code d’un autre objet : son résultat est écarté, la recherche continue par le titre', async () => {
    serve('5026555190541', 'bnf-jeu-5026555190541.xml')
    expect(await lookupListRow(row('jeu', 'TEST Zzyzx Quux', '5026555190541'), 'jeu')).toBeUndefined()
    expect(urls.some((u) => u.includes('Zzyzx'))).toBe(true)
  })
})
