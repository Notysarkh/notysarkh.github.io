import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import { missingOf, summarizeMissing } from './missingInfo'

// « Infos manquantes » : ce qui manque sur chaque fiche, et le compte des fiches complètes.

function item(over: Partial<Cd> = {}): Cd {
  return {
    id: 'x',
    artist: 'Artiste',
    artistSort: 'Artiste',
    title: 'Titre',
    genres: ['Rock'],
    styles: [],
    format: 'standard',
    discCount: 1,
    thicknessMm: 10,
    coverUrls: ['https://example.test/c.jpg'],
    isCompilation: false,
    status: 'identifie',
    confidence: 90,
    confidenceReasons: [],
    source: 'manuel',
    media: 'livre',
    year: 2001,
    barcode: '9782000000000',
    ...over,
  } as Cd
}

describe('missingOf', () => {
  it('fiche de livre bien remplie : seules valeur et place manquent', () => {
    expect(missingOf(item())).toEqual(['value', 'place'])
  })

  it('pochette, genre, année et code-barres manquants', () => {
    expect(missingOf(item({ coverUrls: [], genres: [], year: undefined, barcode: undefined }))).toEqual([
      'cover',
      'genre',
      'year',
      'barcode',
      'value',
      'place',
    ])
  })

  it('« sans code-barres » assumé, photo perso, prix et place connus : rien ne manque', () => {
    const cd = item({
      coverUrls: [],
      coverPhoto: 'data:',
      barcode: undefined,
      noBarcode: true,
      myValue: 12,
      location: { furnitureId: 'f', slotId: 's', position: 1 },
    })
    expect(missingOf(cd)).toEqual([])
  })

  it('musique reconnue sans avis : avis à chercher ; livre : jamais', () => {
    expect(missingOf(item({ media: 'cd', mbReleaseGroupId: 'rg' }))).toContain('scores')
    expect(missingOf(item({ media: 'livre' }))).not.toContain('scores')
  })

  it('jeu de société : pas d’avis à chercher', () => {
    expect(missingOf(item({ media: 'societe' }))).not.toContain('scores')
  })
})

describe('summarizeMissing', () => {
  it('valeur et place ne comptent pas pour « complète »', () => {
    const s = summarizeMissing([item({ id: 'a' }), item({ id: 'b', year: undefined })])
    expect(s.total).toBe(2)
    expect(s.complete).toBe(1)
    expect(s.byKey.year.map((c) => c.id)).toEqual(['b'])
    expect(s.byKey.value).toHaveLength(2)
  })
})
