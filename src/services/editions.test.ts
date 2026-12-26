import { describe, expect, it } from 'vitest'
import type { CdDraft } from '../db/types'
import { editionOfDraft, editionOfRelease } from './editions'

const cand = (draft: Partial<CdDraft>) => ({ title: 'TEST', artist: 'A', ...draft }) as CdDraft

describe('éditions d’une envie', () => {
  it('édition MusicBrainz : support, label, pays, année ; vinyle ou non', () => {
    const release = {
      id: 'r',
      title: 'TEST',
      barcode: '4006381333931',
      date: '2017-05-01',
      country: 'FR',
      'label-info': [{ label: { name: 'Lab' } }],
    }
    expect(editionOfRelease({ ...release, media: [{ format: '12" Vinyl' }] })).toMatchObject({
      code: '4006381333931',
      label: 'Vinyle 33 tours',
      detail: 'Lab · FR · 2017',
      notVinyl: false,
    })
    expect(editionOfRelease({ ...release, media: [{ format: 'CD' }] })).toMatchObject({ label: 'CD', notVinyl: true })
    expect(editionOfRelease({ ...release, country: 'XE', media: [{ format: 'CD' }] })?.detail).toBe('Lab · Europe · 2017')
  })

  it('écartées : sans code, code faux, album à télécharger', () => {
    expect(editionOfRelease({ id: 'r', title: 'T', barcode: '' })).toBeUndefined()
    expect(editionOfRelease({ id: 'r', title: 'T', barcode: '4006381333932' })).toBeUndefined()
    expect(editionOfRelease({ id: 'r', title: 'T', barcode: '4006381333931', media: [{ format: 'Digital Media' }] })).toBeUndefined()
    expect(editionOfDraft(cand({ media: 'livre' }))).toBeUndefined()
  })

  it('livre : éditeur puis titre et année ; film : support', () => {
    expect(editionOfDraft(cand({ media: 'livre', barcode: '9782253140870', label: 'Le Livre de poche', year: 1997 }))).toMatchObject({
      label: 'Le Livre de poche',
      detail: 'TEST · 1997',
    })
    expect(editionOfDraft(cand({ media: 'video', barcode: '4006381333931', videoFormat: 'dvd' }))?.label).toBe('DVD')
  })
})
