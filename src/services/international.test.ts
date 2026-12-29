import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { currencySymbol, defaultRegion, tmdbLanguage } from '../lib/region'
import { sourceLabel } from '../lib/sources'
import { identifyBook, searchBooks } from './books'
import { saleLinks } from './brocante'
import { bookDraftFromGoogle, type GbVolume } from './googleBooks'
import { estimatedValue, money, totalValue } from './prices'
import { titleFromProductName } from './products'
import { settings } from './settings'
import type { Cd } from '../db/types'
import { useFastClock } from '../test-clock'

useFastClock()

// Version internationale, étape 1 : pays et monnaie, sources américaines et britanniques, liens de vente.

const harryPotterUk: GbVolume = {
  id: 'gb1',
  volumeInfo: {
    title: "Harry Potter and the Philosopher's Stone",
    authors: ['J. K. Rowling'],
    publisher: 'Bloomsbury',
    publishedDate: '1997-06-26',
    pageCount: 223,
    categories: ['Juvenile Fiction'],
    language: 'en',
    imageLinks: { thumbnail: 'http://books.google.com/books/content?id=gb1&printsec=frontcover&img=1&zoom=1&edge=curl' },
    industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780747532699' }],
  },
}

const EMPTY_SRU = '<srw:searchRetrieveResponse><srw:numberOfRecords>0</srw:numberOfRecords></srw:searchRetrieveResponse>'

/** `fetch` simulé : chaque base répond selon l'adresse ; on garde l'ordre des appels. */
function mockFetch(routes: { bnf?: string; bnfStatus?: number; google?: unknown; googleStatus?: number; ol?: unknown }) {
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('catalogue.bnf.fr')) {
        calls.push('bnf')
        return new Response(routes.bnf ?? EMPTY_SRU, { status: routes.bnfStatus ?? 200 })
      }
      if (url.includes('googleapis.com')) {
        calls.push('google')
        return new Response(JSON.stringify(routes.google ?? {}), { status: routes.googleStatus ?? 200 })
      }
      calls.push('ol')
      return new Response(JSON.stringify(routes.ol ?? {}), { status: 200 })
    }),
  )
  return calls
}

beforeEach(() => {
  settings.country = 'FR'
  settings.currency = 'EUR'
  settings.googleBooksKey = ''
})
afterEach(() => {
  vi.unstubAllGlobals()
  settings.country = 'FR'
  settings.currency = 'EUR'
})

describe('pays et monnaie', () => {
  it('par défaut selon la langue du téléphone', () => {
    expect(defaultRegion(['fr-FR'])).toEqual({ country: 'FR', currency: 'EUR' })
    expect(defaultRegion(['en-US', 'fr-FR'])).toEqual({ country: 'US', currency: 'USD' })
    expect(defaultRegion(['en-GB'])).toEqual({ country: 'GB', currency: 'GBP' })
    expect(defaultRegion(['en'])).toEqual({ country: 'US', currency: 'USD' })
    expect(defaultRegion(['de-DE'])).toEqual({ country: 'FR', currency: 'EUR' })
    expect(defaultRegion([])).toEqual({ country: 'FR', currency: 'EUR' })
    // Le fuseau horaire passe avant la langue : téléphone en anglais (US) réglé en France → France / €.
    expect(defaultRegion(['en-US'], 'Europe/Paris')).toEqual({ country: 'FR', currency: 'EUR' })
    expect(defaultRegion(['fr-FR'], 'Europe/London')).toEqual({ country: 'GB', currency: 'GBP' })
    expect(defaultRegion(['fr-FR'], 'America/New_York')).toEqual({ country: 'US', currency: 'USD' })
    expect(defaultRegion(['en-GB'], 'Indian/Reunion')).toEqual({ country: 'FR', currency: 'EUR' })
    // Fuseau inconnu ou absent : la langue décide, comme avant.
    expect(defaultRegion(['en-GB'], 'Asia/Tokyo')).toEqual({ country: 'GB', currency: 'GBP' })
    expect(defaultRegion(['en-US'], undefined)).toEqual({ country: 'US', currency: 'USD' })
  })

  it('langue au premier lancement : français si le téléphone est en français, sinon anglais', async () => {
    const { defaultLanguage } = await import('../lib/region')
    expect(defaultLanguage(['fr-FR'])).toBe('fr')
    expect(defaultLanguage(['fr-CA', 'en-US'])).toBe('fr')
    expect(defaultLanguage(['en-GB'])).toBe('en')
    expect(defaultLanguage(['de-DE', 'en-US'])).toBe('en')
    expect(defaultLanguage(['de-DE'])).toBe('en')
    expect(defaultLanguage([])).toBe('en')
  })

  it('symboles, langue TMDB et nom des sources', () => {
    expect(currencySymbol('GBP')).toBe('£')
    expect(currencySymbol('CHF')).toBe('CHF')
    expect(tmdbLanguage('GB')).toBe('en-GB')
    expect(sourceLabel('gb:abc')).toBe('Google Books')
    expect(sourceLabel('ol:/works/OL1W')).toBe('Open Library')
    expect(sourceLabel('dg:12')).toBe('Discogs')
  })

  it('mes montants sont dans la monnaie de la collection ; le total ne mélange pas les monnaies', () => {
    settings.currency = 'GBP'
    const mine = { myValue: 10 } as Cd
    const discogsEur = { market: { lowest: 4, at: 0 } } as Cd
    const discogsGbp = { market: { lowest: 3, lowestCurrency: 'GBP', at: 0 } } as Cd
    expect(estimatedValue(mine)).toEqual({ value: 10, currency: 'GBP', source: 'moi' })
    // Prix récupéré avant la version internationale : en euros.
    expect(estimatedValue(discogsEur)?.currency).toBe('EUR')
    expect(totalValue([mine, discogsEur, discogsGbp])).toEqual({ sum: 13, counted: 2, other: 1 })
    expect(money(13)).toContain('£')
  })
})

describe('liens de vente selon le pays', () => {
  const game = { media: 'jeu' as const, code: '0045496590741', draft: { title: 'Zelda', platform: 'switch' } as never }

  it('France : eBay.fr, Leboncoin, Vinted', () => {
    const links = saleLinks({ media: 'video', code: '3384442032803' }, 'FR')
    expect(links.map((l) => l.label)).toEqual(['eBay : objets vendus', 'Leboncoin', 'Vinted'])
    expect(links[0].url).toContain('www.ebay.fr')
  })

  it('Royaume-Uni : eBay.co.uk, CeX, Vinted UK ; États-Unis : eBay.com, Mercari ; jeux : cote PriceCharting', () => {
    const uk = saleLinks(game, 'GB')
    expect(uk.map((l) => l.label)).toEqual([
      'eBay : objets vendus',
      'eBay : vendus (par code-barres)',
      'CeX',
      'Vinted',
      'PriceCharting (cote)',
    ])
    expect(uk[1].url).toContain('www.ebay.co.uk')
    expect(uk[3].url).toContain('vinted.co.uk')
    const us = saleLinks(game, 'US')
    expect(us.map((l) => l.label)).toEqual(['eBay : objets vendus', 'eBay : vendus (par code-barres)', 'Mercari', 'PriceCharting (cote)'])
    expect(us[0].url).toContain('www.ebay.com/')
  })
})

describe('livres américains et britanniques', () => {
  it('fiche Google Books : auteur, éditeur, image en https sans effet « page cornée »', () => {
    const d = bookDraftFromGoogle(harryPotterUk, '9780747532699')
    expect(d.artist).toBe('J. K. Rowling')
    expect(d.artistSort).toBe('Rowling, J. K.')
    expect(d.label).toBe('Bloomsbury')
    expect(d.year).toBe(1997)
    expect(d.bookKind).toBe('livre')
    expect(d.genres).toContain('Jeunesse')
    expect(d.coverUrls[0]).toMatch(/^https:\/\//)
    expect(d.coverUrls[0]).not.toContain('edge=curl')
    expect(d.status).toBe('identifie')
  })

  it('catégorie Google « Comics & Graphic Novels » en anglais : un comics', () => {
    const v = { id: 'x', volumeInfo: { title: 'Watchmen', categories: ['Comics & Graphic Novels'], language: 'en', pageCount: 416 } }
    expect(bookDraftFromGoogle(v).bookKind).toBe('comics')
  })

  it('collection française : la BnF d’abord, puis Google Books si elle ne connaît pas le livre', async () => {
    const calls = mockFetch({ google: { items: [harryPotterUk] } })
    const r = await identifyBook('9780747532699')
    expect(calls).toEqual(['bnf', 'google'])
    expect(r.state).toBe('trouve')
    expect(r.candidates[0].key).toBe('gb:gb1')
  })

  it('collection britannique : Google Books d’abord (la BnF n’est pas interrogée si Google connaît le livre)', async () => {
    settings.country = 'GB'
    const calls = mockFetch({ google: { items: [harryPotterUk] } })
    await identifyBook('9780747532699')
    expect(calls).toEqual(['google'])
  })

  it('quota Google épuisé (sans clé) : on passe aussitôt à la base suivante, sans attendre', async () => {
    settings.country = 'US'
    const calls = mockFetch({
      googleStatus: 429,
      ol: { 'ISBN:9780747532699': { title: "Harry Potter and the Philosopher's Stone", authors: [{ name: 'J. K. Rowling' }] } },
    })
    const started = Date.now()
    const r = await identifyBook('9780747532699')
    expect(Date.now() - started).toBeLessThan(1000)
    expect(calls).toEqual(['google', 'bnf', 'ol'])
    expect(r.candidates[0].key).toBe('ol:9780747532699')
  })

  it('une base en panne et aucune ne connaît le livre : erreur (à réessayer), pas « introuvable »', async () => {
    mockFetch({ bnfStatus: 500, googleStatus: 429 })
    await expect(identifyBook('9780747532699', 'high')).rejects.toThrow()
    // Toutes ont répondu (Google : quota sans clé) sans le connaître : vraiment introuvable.
    mockFetch({ googleStatus: 429 })
    expect((await identifyBook('9780747532699', 'high')).state).toBe('introuvable')
  })

  it('recherche par titre : toutes les bases, le titre exact d’abord, sans doublon d’ISBN', async () => {
    mockFetch({
      google: { items: [harryPotterUk] },
      ol: {
        docs: [
          {
            key: '/works/OL1W',
            title: "Harry Potter and the Philosopher's Stone",
            author_name: ['J. K. Rowling'],
            isbn: ['9780747532699'],
          },
          {
            key: '/works/OL2W',
            title: "Harry Potter and the Philosopher's Stone (Illustrated)",
            author_name: ['J. K. Rowling'],
            isbn: ['9781408845646'],
          },
        ],
      },
    })
    const r = await searchBooks("Harry Potter and the Philosopher's Stone", '')
    expect(r.map((c) => c.key)).toEqual(['gb:gb1', 'ol:/works/OL2W'])
  })
})

describe('règle Google Books : résultats ni réordonnés ni modifiés', () => {
  it('le bloc Google garde son ordre, même si son titre exact arrive en second', async () => {
    const vol = (id: string, title: string) => ({
      id,
      volumeInfo: { title, industryIdentifiers: [{ type: 'ISBN_13', identifier: `978000000000${id.slice(-1)}` }] },
    })
    for (const country of ['FR', 'US'] as const) {
      settings.country = country
      mockFetch({
        google: { items: [vol('g1', 'Dune Messiah'), vol('g2', 'Dune')] },
        ol: { docs: [{ key: '/works/OL9W', title: 'Dune', author_name: ['Frank Herbert'], isbn: ['9780441172719'] }] },
      })
      const keys = (await searchBooks('Dune', '')).map((c) => c.key)
      expect(keys.filter((k) => k.startsWith('gb:'))).toEqual(['gb:g1', 'gb:g2'])
      // Les deux résultats Google se suivent (un seul bloc).
      expect(keys.indexOf('gb:g2') - keys.indexOf('gb:g1')).toBe(1)
    }
  })
})

describe('films et jeux au code inconnu : titre tiré du nom du produit', () => {
  it('sans format, édition ni console', () => {
    expect(titleFromProductName("Harry Potter and the Philosopher's Stone DVD", 'video')).toBe("Harry Potter and the Philosopher's Stone")
    expect(titleFromProductName('The Dark Knight [Blu-ray] [2008] [Region Free]', 'video')).toBe('The Dark Knight')
    expect(titleFromProductName('Halo 3 (Xbox 360) - Limited Edition', 'jeu')).toBe('Halo 3')
    expect(titleFromProductName('Mario Kart 8 Deluxe - Nintendo Switch', 'jeu')).toBe('Mario Kart 8')
    expect(titleFromProductName('Okami PS2 PAL', 'jeu')).toBe('Okami')
  })
})
