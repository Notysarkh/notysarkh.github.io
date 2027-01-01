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
    expect(vinyl).toMatchObject({ musicFormat: 'vinyle', heightCm: 31.5, status: 'identifie' })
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

  it('série : le tome lu, jamais un autre', () => {
    const op = (volume: number | undefined, d: Partial<CdDraft> = {}) =>
      cand(`v${volume}`, { media: 'livre', title: 'One piece', artist: 'Eiichiro Oda', volume, barcode: `97800000000${volume ?? 0}`, ...d })
    const seen = { title: 'One Piece', creator: 'Eiichiro Oda', volume: 12, confidence: 'haute' as const }
    // Le tome a son propre titre au catalogue, la série est à part.
    const right = op(12, { title: 'La légende est en marche', series: 'One piece' })
    expect(bestCandidate([op(undefined), op(2), right], seen)).toBe(right)
    expect(bestCandidate([op(2), op(3)], seen)).toBeUndefined()
    // Notice sans numéro : le tome lu est gardé, pas le code-barres d'on ne sait quel tome.
    const d = draftForPhotoItem({ seen, candidates: [], chosen: op(undefined, { coverUrls: ['x'] }) }, 'livre')
    expect(d).toMatchObject({ series: 'One Piece', volume: 12, coverUrls: [], status: 'a_verifier' })
    expect(d.barcode).toBeUndefined()
    expect(sameItem(seen, { ...seen, volume: 13 })).toBe(false)
    const mine = [{ media: 'livre', title: 'One Piece', artist: 'Eiichiro Oda', volume: 1 }] as Cd[]
    expect(alreadyOwnedItem(mine, 'livre', seen)).toBeUndefined()
    expect(alreadyOwnedItem(mine, 'livre', { ...seen, volume: 1 })).toBeTruthy()
  })
  it('tome déjà possédé sous un autre titre : reconnu par sa série et son numéro, chez le même auteur', () => {
    const mine = [{ media: 'livre', title: 'TEST Saga T03', artist: 'Ana Ruiz', series: 'TEST Saga', volume: 3 }] as Cd[]
    const tome = { title: 'Une vérité', creator: 'Ana Ruiz', series: 'TEST Saga', volume: 3 }
    expect(alreadyOwnedItem(mine, 'livre', tome)).toBeTruthy()
    expect(alreadyOwnedItem(mine, 'livre', { ...tome, volume: 4 })).toBeUndefined()
    expect(alreadyOwnedItem(mine, 'livre', { ...tome, creator: 'Paul Tobin' })).toBeUndefined()
  })
  const emptyVideo = {
    ...draftForPhotoItem({ seen: { title: 'x', confidence: 'haute' }, candidates: [] }, 'video'),
    status: 'identifie' as const,
  }
  it('saison lue sur une photo : son numéro est dans le titre, comme par code-barres', () => {
    const chosen = {
      key: 'tmdb:tv:1',
      enriched: true,
      draft: { ...emptyVideo, media: 'video' as const, title: 'TEST Série', series: 'TEST Série', genres: ['Série TV'] },
    }
    const seen = { title: 'TEST Série', volume: 2, confidence: 'haute' as const }
    expect(draftForPhotoItem({ seen, candidates: [], chosen }, 'video')).toMatchObject({ title: 'TEST Série, saison 2', volume: 2 })
  })
})
