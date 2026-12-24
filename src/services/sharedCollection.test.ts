import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import type { Wish } from './wishlist'
import {
  buildShare,
  checkBarcode,
  listReceived,
  parseShare,
  removeReceived,
  saveReceived,
  searchText,
  shareFile,
  shareFileName,
  shareLink,
  SHARE_APP,
} from './sharedCollection'

// Données de test fictives (marquées « TEST »).
const cd = (o: Partial<Cd>): Cd =>
  ({
    id: Math.random().toString(36),
    artist: 'Artiste TEST',
    artistSort: 'TEST',
    title: 'Titre TEST',
    genres: [],
    styles: [],
    format: 'standard',
    discCount: 1,
    thicknessMm: 10,
    coverUrls: [],
    isCompilation: false,
    status: 'identifie',
    confidence: 100,
    confidenceReasons: [],
    source: 'manuel',
    createdAt: 0,
    updatedAt: 0,
    ...o,
  }) as Cd

const wish = (o: Partial<Wish>): Wish => ({ id: 'w', media: 'livre', title: 'Envie TEST', addedAt: 0, updatedAt: 0, ...o })

describe('Partager ma collection', () => {
  const all = [
    cd({ title: 'Abbey Road TEST', artist: 'The Beatles', barcode: '077774644129', purchase: { price: 12 }, notes: 'secret' }),
    cd({ media: 'livre', title: 'Astérix TEST', artist: 'Goscinny', series: 'Astérix', volume: 3, barcode: '9782012101333' }),
    cd({ media: 'jeu', title: 'Zelda TEST', artist: 'Nintendo', platform: 'n64', barcode: '' }),
    cd({
      media: 'video',
      title: 'Coffret TEST',
      artist: 'Lucas',
      contents: ['Un nouvel espoir', 'L’Empire contre-attaque'],
      noBarcode: true,
      barcode: '123',
    }),
  ]
  const wishes = [
    wish({ title: 'Tintin TEST', creator: 'Hergé', maxPrice: 20, barcode: '9782203001190' }),
    wish({ title: 'Retirée', removedAt: 1 }),
  ]

  it('ne garde que de quoi reconnaître un objet (ni prix, ni notes)', () => {
    const s = buildShare(all, wishes, ' Flo ', 'id-test', 1)
    expect(s.app).toBe(SHARE_APP)
    expect(s.from).toBe('Flo')
    expect(s.items).toHaveLength(4)
    const json = JSON.stringify(s)
    expect(json).not.toContain('secret')
    expect(json).not.toContain('price')
    // UPC-A ramené à l'EAN-13.
    expect(s.items[0]).toEqual({ m: 'cd', t: 'Abbey Road TEST', c: 'The Beatles', b: '0077774644129' })
    expect(s.items[1]).toMatchObject({ m: 'livre', s: 'Astérix', v: 3 })
    // Jeux : l'« artiste » est l'éditeur, pas utile.
    expect(s.items[2]).toEqual({ m: 'jeu', t: 'Zelda TEST', p: 'n64' })
    // « Sans code-barres » : on n'envoie pas le code.
    expect(s.items[3].b).toBeUndefined()
    // Idées cadeaux : envies en cours, sans prix max.
    expect(s.wishes).toEqual([{ m: 'livre', t: 'Tintin TEST', c: 'Hergé', b: '9782203001190' }])
  })

  it('relit le fichier et vérifie un scan', () => {
    const s = parseShare(JSON.stringify(buildShare(all, wishes, 'Flo', 'id-test', 1)))
    expect(s.items).toHaveLength(4)
    expect(checkBarcode(s, '077774644129').owned.map((i) => i.t)).toEqual(['Abbey Road TEST'])
    expect(checkBarcode(s, '0077774644129').owned).toHaveLength(1)
    expect(checkBarcode(s, '9782203001190')).toEqual({ owned: [], wished: [s.wishes[0]] })
    expect(checkBarcode(s, '9780000000002')).toEqual({ owned: [], wished: [] })
    expect(searchText(s.items[3])).toContain('Empire')
  })

  it('refuse un fichier qui n’est pas une collection partagée', () => {
    expect(() => parseShare('pas du json')).toThrow(/collection partagée/)
    expect(() => parseShare(JSON.stringify({ app: 'autre', items: [] }))).toThrow(/collection partagée/)
    expect(() => parseShare(JSON.stringify({ app: SHARE_APP, v: 99, items: [] }))).toThrow(/plus récente/)
  })

  it('écarte les lignes abîmées', () => {
    const s = parseShare(
      JSON.stringify({
        app: SHARE_APP,
        v: 1,
        id: 'x',
        items: [{ m: 'cd', t: 'Ok TEST', b: '0-77774-64412-9' }, { m: 'inconnu', t: 'Non' }, { m: 'cd' }, null],
        wishes: 'pas une liste',
      }),
    )
    expect(s.items).toEqual([{ m: 'cd', t: 'Ok TEST', b: '0077774644129' }])
    expect(s.wishes).toEqual([])
  })

  it('garde les collections reçues, une par envoyeur', async () => {
    const a = buildShare(all, [], 'A', 'test-a', 1)
    await saveReceived(a, 10)
    await saveReceived(buildShare(all.slice(0, 1), [], 'A', 'test-a', 2), 20)
    await saveReceived(buildShare([], [], 'B', 'test-b', 3), 30)
    const list = await listReceived()
    expect(list.map((c) => c.id)).toEqual(['test-b', 'test-a'])
    expect(list[1].items).toHaveLength(1)
    await removeReceived('test-a')
    await removeReceived('test-b')
    expect(await listReceived()).toEqual([])
  })

  it('fait un fichier texte, que le menu de partage d’Android accepte', () => {
    const f = shareFile(buildShare([], [], 'A', 'test-f', 1))
    expect(f.type).toBe('text/plain')
    expect(f.name.endsWith('.txt')).toBe(true)
  })

  it('nomme le fichier et le lien', () => {
    expect(shareFileName(Date.UTC(2026, 11, 13))).toBe('collection-mediamwa-2026-12-13.txt')
    expect(shareLink({ origin: 'https://exemple.test', pathname: '/' })).toBe('https://exemple.test/#/partage')
    // Appli iPhone : l'adresse interne de l'appli n'est pas partageable.
    expect(shareLink({ origin: 'capacitor://notysarkh.github.io', pathname: '/' })).toBe('https://notysarkh.github.io/#/partage')
  })
})
