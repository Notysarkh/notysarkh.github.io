import { describe, expect, it } from 'vitest'
import type { Candidate, Cd, CdDraft } from '../db/types'
import { alreadyOwnedItem, bestCandidate, draftForPhotoItem, sameItem } from './photoItems'

// Objets lus sur une photo (livres, musique, films) → recherche → fiches.

const cand = (key: string, d: Partial<CdDraft>): Candidate => ({
  key,
  enriched: true,
  draft: {
    artist: 'X',
    artistSort: 'X',
    title: 'T',
    genres: [],
    styles: [],
    format: 'standard',
    discCount: 1,
    thicknessMm: 10.4,
    coverUrls: [],
    isCompilation: false,
    status: 'identifie',
    confidence: 90,
    confidenceReasons: [],
    source: 'musicbrainz',
    ...d,
  },
})

describe('photo : musique, livres, films', () => {
  it('musique : même titre, l’artiste départage', () => {
    const cands = [cand('a', { title: 'Greatest Hits', artist: 'Queen' }), cand('b', { title: 'Greatest Hits', artist: 'ABBA' })]
    expect(bestCandidate(cands, { title: 'Greatest Hits', creator: 'Queen' })?.key).toBe('a')
    expect(bestCandidate(cands, { title: 'Greatest Hits', creator: 'Abba' })?.key).toBe('b')
  })

  it('déjà dans la collection : même titre et même auteur / artiste', () => {
    const all = [
      { title: 'Nevermind', artist: 'Nirvana' },
      { media: 'livre', title: 'Le Horla', artist: 'Maupassant, Guy de' },
    ] as Cd[]
    expect(alreadyOwnedItem(all, 'cd', { title: 'NEVERMIND', creator: 'Nirvana' })).toBeTruthy()
    expect(alreadyOwnedItem(all, 'cd', { title: 'Nevermind', creator: 'Tribute Band' })).toBeUndefined()
    expect(alreadyOwnedItem(all, 'video', { title: 'Nevermind' })).toBeUndefined()
    expect(sameItem({ title: 'Abbey Road', creator: 'The Beatles' }, { title: 'abbey road', creator: 'Beatles' })).toBe(true)
  })

  it('le support lu (vinyle, Blu-ray) donne les dimensions de la fiche', () => {
    const vinyl = draftForPhotoItem(
      {
        seen: { title: 'Abbey Road', creator: 'The Beatles', support: 'vinyle', confidence: 'haute' },
        candidates: [],
        chosen: cand('a', { title: 'Abbey Road' }),
      },
      'cd',
    )
    expect(vinyl).toMatchObject({ musicFormat: 'vinyle', heightCm: 31.5, status: 'identifie', noBarcode: true })
    const film = draftForPhotoItem(
      {
        seen: { title: 'Alien', confidence: 'haute' },
        candidates: [],
        chosen: cand('t', { media: 'video', title: 'Alien', videoFormat: 'dvd' }),
      },
      'video',
      { support: 'bluray' },
    )
    expect(film).toMatchObject({ videoFormat: 'bluray', heightCm: 17 })
  })

  it('livre introuvable : fiche « à vérifier » avec le titre, l’auteur et le tome lus', () => {
    const d = draftForPhotoItem(
      { seen: { title: 'Les Vieux Fourneaux', creator: 'Lupano', volume: 4, confidence: 'moyenne' }, candidates: [] },
      'livre',
    )
    expect(d).toMatchObject({ media: 'livre', title: 'Les Vieux Fourneaux', artist: 'Lupano', volume: 4, status: 'a_verifier' })
  })
})
