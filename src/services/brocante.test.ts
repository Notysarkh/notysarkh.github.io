import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import type { Cd, CdDraft } from '../db/types'

// Mode Brocante : réponses des bases simulées (aucune vraie demande).

const m = vi.hoisted(() => ({
  identifyBarcode: vi.fn(),
  identifyFilm: vi.fn(),
  identifyGame: vi.fn(),
  identifyBook: vi.fn(),
  marketStats: vi.fn(),
  priceSuggestions: vi.fn(),
}))
const dgToken = vi.hoisted(() => ({ on: false }))
vi.mock('./identify', async (orig) => ({ ...(await orig<object>()), identifyBarcode: m.identifyBarcode }))
vi.mock('./films', async (orig) => ({ ...(await orig<object>()), identifyFilm: m.identifyFilm }))
vi.mock('./games', async (orig) => ({ ...(await orig<object>()), identifyGame: m.identifyGame }))
vi.mock('./books', async (orig) => ({ ...(await orig<object>()), identifyBook: m.identifyBook }))
vi.mock('./discogs', async (orig) => ({
  ...(await orig<object>()),
  hasDiscogsToken: () => dgToken.on,
  marketStats: m.marketStats,
  priceSuggestions: m.priceSuggestions,
}))

import {
  checkBarcode,
  checkFound,
  lotSummary,
  splitLotPrice,
  findSameWork,
  ownedAs,
  purchaseDraft,
  purchaseSummary,
  saleLinks,
  searchText,
  verdictOf,
  versusMine,
  type BrocanteItem,
} from './brocante'
import { followAgain, unfollowSeries } from './releases'

const none = { state: 'introuvable', candidates: [] }
const cd = (extra: Partial<Cd>): Cd =>
  ({
    id: `c${Math.random()}`,
    artist: 'The Beatles',
    artistSort: 'Beatles, The',
    title: 'Abbey Road',
    genres: [],
    styles: [],
    format: 'standard',
    discCount: 1,
    thicknessMm: 10.4,
    coverUrls: [],
    isCompilation: false,
    status: 'identifie',
    confidence: 95,
    confidenceReasons: [],
    source: 'manuel',
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  }) as Cd

afterEach(async () => {
  await db.cds.clear()
  vi.unstubAllGlobals()
  Object.values(m).forEach((f) => f.mockReset())
})

describe('mode Brocante', () => {
  it('même œuvre : même album MusicBrainz, ou même titre et même artiste ; un jeu sur une autre console', () => {
    const all = [
      cd({ id: 'cd1', mbReleaseGroupId: 'rg1' }),
      cd({ id: 'v1', title: 'Abbey Road (Remastered)', musicFormat: 'vinyle' }),
      cd({ id: 'j1', media: 'jeu', title: 'Okami', artist: 'Capcom', platform: 'ps2' }),
    ]
    // Même album MusicBrainz ; le vinyle (sans identifiant MusicBrainz) est reconnu par son titre et son artiste.
    expect(
      findSameWork(all, { ...cd({}), mbReleaseGroupId: 'rg1', title: 'Abbey Road' } as CdDraft)
        .map((c) => c.id)
        .sort(),
    ).toEqual(['cd1', 'v1'])
    // Un autre album MusicBrainz du même nom (même artiste) n'est pas le même.
    expect(findSameWork([cd({ id: 'x', mbReleaseGroupId: 'rg2' })], { ...cd({}), mbReleaseGroupId: 'rg1' } as CdDraft)).toEqual([])
    expect(
      findSameWork(all, cd({ title: 'abbey road' }))
        .map((c) => c.id)
        .sort(),
    ).toEqual(['cd1', 'v1'])
    expect(findSameWork(all, cd({ title: 'Abbey Road', artist: 'Tribute Band' }))).toEqual([])
    expect(
      findSameWork(all, { ...cd({}), media: 'jeu', title: 'Ōkami HD', artist: 'X', platform: 'switch' } as CdDraft).map((c) => c.id),
    ).toEqual(['j1'])
    // Un autre tome de la même série n'est pas cette œuvre.
    const tome = (volume: number) => cd({ id: `t${volume}`, media: 'livre', title: 'One Piece', volume })
    expect(findSameWork([tome(1), tome(2)], tome(2)).map((c) => c.id)).toEqual(['t2'])
    expect(ownedAs(all[1])).toBe('en Vinyle 33 tours')
    expect(ownedAs(all[2])).toBe('sur PlayStation 2')
  })

  it('une série que tu ne suis plus n’est plus signalée, jusqu’à ce que tu la reprennes', async () => {
    await db.cds.add(cd({ id: 'x1', media: 'livre', title: 'Le jour du soleil noir', series: 'XIII', volume: 1 }))
    const draft = cd({ title: 'Là où va l’Indien', series: 'XIII', volume: 2 }) as CdDraft
    expect((await checkFound(draft, 'livre', 1)).gap?.completes).toBe(true)
    await unfollowSeries('livre:xiii')
    expect((await checkFound(draft, 'livre', 2)).gap).toBeUndefined()
    await followAgain('livre:xiii')
    expect((await checkFound(draft, 'livre', 3)).gap?.completes).toBe(true)
  })

  it('verdict : exact, même œuvre, nouveau, inconnu', () => {
    const draft = cd({}) as CdDraft
    expect(verdictOf({ exact: [cd({})], sameWork: [], draft })).toBe('exact')
    expect(verdictOf({ exact: [], sameWork: [cd({})], draft })).toBe('oeuvre')
    expect(verdictOf({ exact: [], sameWork: [], draft })).toBe('nouveau')
    expect(verdictOf({ exact: [], sameWork: [] })).toBe('inconnu')
  })

  it('liens de vente : eBay vendus (titre et code), Leboncoin, Vinted, Discogs pour la musique', () => {
    const item = { media: 'cd' as const, code: '0077774644020', draft: cd({ musicFormat: 'vinyle' }) as CdDraft, price: { releaseId: 42 } }
    expect(searchText(item)).toBe('The Beatles Abbey Road vinyle')
    const links = saleLinks(item)
    expect(links.map((l) => l.label)).toEqual([
      'Discogs : en vente',
      'eBay : objets vendus',
      'eBay : vendus (par code-barres)',
      'Leboncoin',
      'Vinted',
    ])
    expect(links[1].url).toContain('LH_Sold=1')
    expect(links[0].url).toBe('https://www.discogs.com/sell/release/42')
    // Objet pas encore identifié : la recherche se fait par le code, sans lien en double.
    expect(saleLinks({ media: 'video', code: '3384442032803' }).map((l) => l.label)).toEqual([
      'eBay : objets vendus',
      'Leboncoin',
      'Vinted',
    ])
    expect(searchText({ media: 'jeu', draft: { ...cd({}), title: 'Okami', platform: 'ps2' } as CdDraft })).toBe('Okami PlayStation 2')
  })

  it('sans réseau : « tu l’as déjà » grâce à ta collection, sans rien demander aux bases', async () => {
    await db.cds.add(cd({ id: 'mine', barcode: '0077774644020' }))
    vi.stubGlobal('navigator', { onLine: false })
    const steps: BrocanteItem[] = []
    const item = await checkBarcode('0077774644020', 1, (i) => steps.push(i))
    expect(item.state).toBe('hors-ligne')
    expect(verdictOf(item)).toBe('exact')
    expect(m.identifyBarcode).not.toHaveBeenCalled()
  })

  it('jeu inconnu de ta collection, mais tu l’as sur une autre console : « même œuvre »', async () => {
    await db.cds.add(cd({ id: 'okami-ps2', media: 'jeu', title: 'Okami', artist: 'Capcom', platform: 'ps2', barcode: '5055060923825' }))
    vi.stubGlobal('navigator', { onLine: true })
    m.identifyBarcode.mockResolvedValue(none)
    m.identifyFilm.mockResolvedValue(none)
    m.identifyGame.mockResolvedValue({
      state: 'trouve',
      candidates: [
        { key: 'bnf:1', enriched: true, draft: { ...cd({}), media: 'jeu', title: 'Okami HD', artist: 'Capcom', platform: 'switch' } },
      ],
    })
    const item = await checkBarcode('0045496421977', 2, () => {})
    expect(item.media).toBe('jeu')
    expect(verdictOf(item)).toBe('oeuvre')
    expect(item.sameWork.map((c) => c.id)).toEqual(['okami-ps2'])
  })

  it('disque nouveau : prix Discogs de son édition (avec le jeton)', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    dgToken.on = true
    m.priceSuggestions.mockRejectedValue(new Error('paramètres de vendeur absents'))
    m.identifyBarcode.mockResolvedValue({
      state: 'trouve',
      candidates: [{ key: 'dg:9', enriched: true, draft: { ...cd({}), discogsReleaseId: 9 } }],
    })
    m.identifyFilm.mockResolvedValue(none)
    m.identifyGame.mockResolvedValue(none)
    m.marketStats.mockResolvedValue({ num_for_sale: 12, lowest_price: { value: 8.5, currency: 'EUR' } })
    const item = await checkBarcode('0077774644020', 3, () => {})
    expect(item.media).toBe('cd')
    expect(verdictOf(item)).toBe('nouveau')
    expect(item.price).toMatchObject({ lowest: 8.5, forSale: 12, releaseId: 9 })
    // Sans jeton : pas de prix (Discogs refuse), et rien n'est demandé.
    dgToken.on = false
    m.marketStats.mockClear()
    const again = await checkBarcode('0077774644020', 4, () => {})
    expect(again.price).toBeUndefined()
    expect(m.marketStats).not.toHaveBeenCalled()
  })
})

describe('mode Brocante : « Je l’achète »', () => {
  const item = (extra: Partial<BrocanteItem>): BrocanteItem => ({ id: 1, at: 0, exact: [], sameWork: [], state: 'pret', ...extra })

  it('disque trouvé : code-barres, prix Discogs et achat (prix, date, lieu)', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const d = await purchaseDraft(
      item({
        media: 'cd',
        code: '0077774644020',
        draft: cd({}) as CdDraft,
        price: { releaseId: 7, lowest: 4, suggested: 12, currency: 'EUR', forSale: 3 },
      }),
      { price: 2, place: 'Brocante de Vincennes' },
      1000,
    )
    expect(d).toMatchObject({
      barcode: '0077774644020',
      discogsReleaseId: 7,
      market: { suggested: 12, lowest: 4, at: 1000 },
      purchase: { price: 2, date: 1000, place: 'Brocante de Vincennes' },
    })
    expect(d.noBarcode).toBeUndefined()
  })

  it('2e exemplaire : on ne recopie pas l’emplacement, la note ni l’achat du premier', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const mine = cd({
      id: 'm',
      rating: 90,
      myValue: 30,
      shelvedAt: 5,
      location: { furnitureId: 'f', slotId: 'f:1-1-1-1', position: 3 },
      purchase: { price: 9 },
    })
    const d = await purchaseDraft(item({ media: 'cd', code: '1', draft: JSON.parse(JSON.stringify(mine)), exact: [mine] }), {})
    expect(d).not.toHaveProperty('id')
    expect(d).not.toHaveProperty('location')
    expect(d).not.toHaveProperty('rating')
    expect(d.purchase).toMatchObject({ place: 'Brocante' })
    expect(d.purchase?.price).toBeUndefined()
  })

  it('jeu : 2e exemplaire avec l’état choisi sur place ; ni le prêt, ni « où j’en suis » du premier', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const mine = cd({
      id: 'z',
      media: 'jeu',
      title: 'Zelda',
      platform: 'snes',
      condition: 'loose',
      noBox: true,
      playStatus: 'termine',
      loan: { to: 'Julie', at: 1 },
      forTrade: true,
    })
    const d = await purchaseDraft(item({ media: 'jeu', code: '1', draft: JSON.parse(JSON.stringify(mine)), exact: [mine] }), {
      condition: 'cib',
    })
    expect(d.condition).toBe('cib')
    expect(d.noBox).toBeUndefined()
    expect(d).not.toHaveProperty('loan')
    expect(d).not.toHaveProperty('playStatus')
    expect(d).not.toHaveProperty('forTrade')
  })

  it('jeu : celui vu en brocante comparé au plus complet des tiens, sur la même console', () => {
    const loose = cd({ media: 'jeu', platform: 'snes', condition: 'loose' })
    const cib = cd({ media: 'jeu', platform: 'snes', condition: 'cib' })
    const otherConsole = cd({ media: 'jeu', platform: 'gba', condition: 'neuf' })
    const draft = { platform: 'snes' } as CdDraft
    expect(versusMine(item({ condition: 'cib', exact: [loose], draft }))).toEqual({ mine: 'loose', verdict: 'mieux' })
    expect(versusMine(item({ condition: 'cib', exact: [loose, cib], draft }))).toEqual({ mine: 'cib', verdict: 'pareil' })
    expect(versusMine(item({ condition: 'loose', sameWork: [cib, otherConsole], draft }))).toEqual({ mine: 'cib', verdict: 'moins' })
    // État pas indiqué, ou jeu pas possédé : pas de comparaison.
    expect(versusMine(item({ exact: [loose], draft }))).toBeUndefined()
    expect(versusMine(item({ condition: 'cib', sameWork: [otherConsole], draft }))).toBeUndefined()
    // Console inconnue : seulement l'exemplaire exact, pas le même jeu sur une autre console.
    expect(versusMine(item({ condition: 'loose', sameWork: [otherConsole] }))).toBeUndefined()
    expect(versusMine(item({ condition: 'loose', exact: [cib] }))).toEqual({ mine: 'cib', verdict: 'moins' })
  })

  it('objet non identifié : fiche « à vérifier » avec son code, dans l’univers choisi', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const d = await purchaseDraft(item({ code: '5055060923825' }), { price: 1, media: 'jeu' })
    expect(d).toMatchObject({ media: 'jeu', title: 'Code 5055060923825', status: 'a_verifier', barcode: '5055060923825' })
  })

  it('récapitulatif : dépensé et valeur Discogs des disques achetés', () => {
    const s = purchaseSummary([
      item({ bought: { id: 'a', price: 2 }, price: { suggested: 12 } }),
      item({ bought: { id: 'b', price: 5 } }),
      item({}),
    ])
    expect(s).toEqual({ count: 2, spent: 7, valued: 1, value: 12, paidForValued: 2 })
  })
})

describe('lot (plusieurs objets pour un seul prix)', () => {
  const item = (id: number, extra: Partial<BrocanteItem> = {}): BrocanteItem => ({
    id,
    at: 0,
    exact: [],
    sameWork: [],
    state: 'pret',
    ...extra,
  })

  it('répartit le prix selon la valeur de chaque objet quand on la connaît pour tous', () => {
    const split = splitLotPrice([item(1, { price: { suggested: 30 } }), item(2, { price: { lowest: 10 } })], 20)
    expect(split.get(1)).toBe(15)
    expect(split.get(2)).toBe(5)
  })

  it('sinon à parts égales, au centime près, le total tombe juste', () => {
    const split = splitLotPrice([item(1), item(2, { price: { suggested: 5 } }), item(3)], 10)
    expect([...split.values()]).toEqual([3.33, 3.33, 3.34])
    // Prix minuscule : aucune part négative.
    const tiny = splitLotPrice(
      [1, 2, 3, 4, 5].map((i) => item(i)),
      0.03,
    )
    expect([...tiny.values()].every((v) => v >= 0)).toBe(true)
    expect(Math.round([...tiny.values()].reduce((a, v) => a + v, 0) * 100)).toBe(3)
  })

  it('récapitulatif : déjà possédés, valeur connue, prix moyen', () => {
    const s = lotSummary([item(1, { price: { suggested: 12 } }), item(2, { exact: [cd({ myValue: 4 })] }), item(3)], 9)
    expect(s).toEqual({ count: 3, owned: 1, valued: 2, value: 16, perItem: 3 })
  })
})
