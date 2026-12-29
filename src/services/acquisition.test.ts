import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import { Throttle, throttledText } from '../lib/throttle'
import { checkBarcode, type BrocanteItem } from './brocante'
import { identifyFilm } from './films'
import { identifyBarcode } from './identify'
import { resolveSeenItems } from './photoItems'
import { photoSize } from './photoReader'
import { addScan } from './scanQueue'
import { settings } from './settings'
import { useFastClock } from '../test-clock'

useFastClock()

// Revue de l'acquisition (23/12/2026) : ordre des appels, pannes d'une seule base, codes américains. Aucune vraie demande.

const xml = (name: string) => readFileSync(`src/services/fixtures/${name}`, 'utf8')
const EMPTY = '<srw:numberOfRecords>0</srw:numberOfRecords>'
const DVD = xml('bnf-coffret-3333290001387.xml')
const discogs = {
  results: [{ id: 1, type: 'release', title: 'Artiste - Album', genre: ['Rock'], style: [], format: ['CD'], master_id: 2, year: '1999' }],
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
type Answer = Response | Promise<Response>
/** Réponses par site ; note les adresses demandées. */
function serve(routes: { bnf?: (url: string) => Answer; mb?: () => Answer; other?: (url: string) => Answer }): string[] {
  const urls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(decodeURIComponent(url.replace(/\+/g, ' ')))
      if (url.includes('bnf.fr')) return routes.bnf?.(url) ?? new Response(EMPTY)
      if (url.includes('musicbrainz')) return routes.mb?.() ?? new Response('{}')
      return routes.other?.(url) ?? new Response('{}')
    }),
  )
  return urls
}

beforeEach(() => vi.stubGlobal('navigator', { onLine: true }))
afterEach(async () => {
  settings.discogsToken = ''
  await db.scans.clear()
  vi.unstubAllGlobals()
})

describe('une base en panne', () => {
  it('MusicBrainz en panne, Discogs connaît le disque : le disque est trouvé', async () => {
    settings.discogsToken = 'local-test-placeholder'
    serve({ mb: () => new Response('', { status: 500 }), other: () => Response.json(discogs) })
    const r = await identifyBarcode('5099902987125')
    expect(r.candidates[0].draft).toMatchObject({ artist: 'Artiste', title: 'Album', source: 'discogs' })
  })

  it('MusicBrainz en panne et rien chez Discogs : une erreur à réessayer, pas « introuvable »', async () => {
    serve({ mb: () => new Response('', { status: 500 }) })
    await expect(identifyBarcode('5099902987125')).rejects.toThrow()
  })

  it('Brocante : une base muette et rien ailleurs se dit, au lieu de passer pour un objet inconnu', async () => {
    serve({ mb: () => new Response('', { status: 500 }) })
    const done = await checkBarcode('5099902987132', 1, () => {})
    expect(done).toMatchObject({ state: 'erreur', error: 'Une base n’a pas répondu : scanne-le de nouveau.' })
  })

  it('502 ou 504 passager : un seul nouvel essai', async () => {
    let n = 0
    serve({ other: () => (n++ ? new Response('ok') : new Response('', { status: 504 })) })
    expect(await throttledText(new Throttle(1), 'https://example.test/')).toBe('ok')
    n = -5
    serve({ other: () => (n++, new Response('', { status: 504 })) })
    await expect(throttledText(new Throttle(1), 'https://example.test/')).rejects.toMatchObject({ status: 504 })
    expect(n).toBe(-3)
  })
})

describe('DVD et Blu-ray', () => {
  it('code américain : la BnF est interrogée aussi sur 12 chiffres', async () => {
    const urls = serve({})
    await identifyFilm('0883929168699')
    expect(urls[0]).toContain('"0883929168699" or bib.ean adj "883929168699"')
  })
})

describe('Brocante', () => {
  it('film trouvé : une seule demande à la BnF pour film et jeu, sans attendre MusicBrainz', async () => {
    let music!: (r: Response) => void
    const urls = serve({ bnf: () => new Response(DVD), mb: () => new Promise<Response>((r) => (music = r)) })
    const steps: BrocanteItem[] = []
    const done = await checkBarcode('3333290001387', 1, (i) => steps.push(i))
    expect(done).toMatchObject({ state: 'pret', media: 'video' })
    expect(urls.filter((u) => u.includes('bnf.fr'))).toHaveLength(1)
    // (libère la file MusicBrainz pour les tests suivants)
    music(new Response('{}'))
  })
})

describe('plusieurs objets à la suite', () => {
  it('une réponse lente ne bloque pas la demande suivante, dans la limite prévue', async () => {
    const th = new Throttle(5, { maxInFlight: 2 })
    let now = 0
    let most = 0
    const job = async () => {
      most = Math.max(most, ++now)
      await wait(40)
      now--
    }
    await Promise.all([job, job, job, job].map((j) => th.run(j)))
    expect(most).toBe(2)
    expect(th.pending).toBe(0)
  })

  it('photo : les objets sont rendus dans l’ordre de la photo', async () => {
    serve({})
    const seen = ['Un', 'Deux', 'Trois', 'Quatre'].map((title) => ({ title, confidence: 'haute' as const }))
    const found = await Promise.all(resolveSeenItems(seen, 'livre'))
    expect(found.map((f) => f.seen.title)).toEqual(['Un', 'Deux', 'Trois', 'Quatre'])
  })

  it('file de scan : chaque code est cherché une seule fois, et un code lent ne retient pas les autres', async () => {
    let slow!: (r: Response) => void
    const urls = serve({
      bnf: (url) => (url.includes('9782012101333') ? new Promise<Response>((r) => (slow = r)) : new Response(xml('bnf-9782266320542.xml'))),
    })
    for (const code of ['9782012101333', '9782266320542', '9782723478991']) await addScan(code, 'livre')
    await vi.waitFor(async () => expect(await db.scans.where('state').equals('trouve').count()).toBe(2), 4000)
    slow(new Response(xml('bnf-9782012101333.xml')))
    await vi.waitFor(async () => expect(await db.scans.where('state').equals('trouve').count()).toBe(3), 4000)
    expect(urls.filter((u) => u.includes('bnf.fr'))).toHaveLength(3)
  })

  it('hors connexion : la file s’arrête sans tourner en rond', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    expect(await addScan('9782012101333', 'livre')).toBe('ajoute')
    expect((await db.scans.toArray())[0].state).toBe('en_attente')
  })
})

describe('photo à lire', () => {
  it('la taille dépend du lecteur, pas de l’écran', () => {
    expect(photoSize('telephone')).toBe(3072)
    expect(photoSize('claude')).toBe(1568)
  })

  it('2160p : plus grande avec la clé ou le téléphone, jamais en lecture offerte', () => {
    settings.photo2160 = true
    try {
      expect(photoSize('claude')).toBe(1568)
      expect(photoSize('telephone')).toBe(3840)
      settings.anthropicKey = 'local-test-placeholder'
      expect(photoSize('claude')).toBe(2576)
    } finally {
      settings.photo2160 = false
      settings.anthropicKey = ''
    }
  })
})
