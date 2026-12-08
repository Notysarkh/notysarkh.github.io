import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import { cdsToSend, discogsRating, discogsSearchUrl, notesForDiscogs } from './discogsSend'

const cd = (id: string, extra: Partial<Cd> = {}) =>
  ({ id, artist: 'Artiste ' + id, title: 'Album ' + id, status: 'identifie', genres: [], styles: [], ...extra }) as Cd

describe('envoyer vers Discogs', () => {
  it('ne propose que ce qui manque sur Discogs, et trie selon ce qu’on sait de l’édition', () => {
    const cds = [
      cd('a', { discogsReleaseId: 1 }), // déjà là (même édition)
      cd('b', { discogsReleaseId: 2, artist: 'Nirvana', title: 'Nevermind' }), // autre édition du même album : déjà là
      cd('c', { discogsReleaseId: 3 }), // à envoyer
      cd('d', { barcode: '5012345678900' }), // à retrouver par le code-barres
      cd('e'), // ni édition ni code-barres
      cd('f', { discogsReleaseId: 4, status: 'a_verifier' }), // à vérifier d'abord
      cd('g', { media: 'livre', discogsReleaseId: 5 }), // pas de la musique
      cd('h', { personalCompilation: true }), // compilation perso : n'existe pas sur Discogs
      cd('i', { barcode: '111', discogsUnknownBarcode: '111' }), // code-barres déjà cherché en vain
      cd('j', { barcode: '222', discogsUnknownBarcode: '111' }), // code-barres corrigé depuis : on recherche
    ]
    const onDiscogs = [
      { releaseId: 1, artist: 'Artiste a', title: 'Album a' },
      { releaseId: 99, artist: 'Nirvana (2)', title: 'Nevermind' },
    ]
    const plan = cdsToSend(cds, onDiscogs)
    expect(plan.already).toBe(2)
    expect(plan.send.map((c) => c.id)).toEqual(['c'])
    expect(plan.lookup.map((c) => c.id)).toEqual(['d', 'j'])
    expect(plan.noEdition.map((c) => c.id)).toEqual(['e', 'i'])
    expect(plan.toCheck).toBe(1)
  })

  it('compte les exemplaires : deux ici pour un sur Discogs, le second part', () => {
    const plan = cdsToSend(
      [cd('a', { discogsReleaseId: 1 }), cd('b', { discogsReleaseId: 1 })],
      [{ releaseId: 1, artist: 'x', title: 'y' }],
    )
    expect(plan.already).toBe(1)
    expect(plan.send).toHaveLength(1)
  })

  it('le même numéro d’édition passe avant le même titre', () => {
    // Discogs a l'édition 7 de « Album a » ; ici deux fiches « Album a » dont une avec le n° 7 : c'est elle qui est couverte.
    const plan = cdsToSend(
      [cd('x', { artist: 'Artiste a', title: 'Album a', discogsReleaseId: 8 }), cd('a', { discogsReleaseId: 7 })],
      [{ releaseId: 7, artist: 'Artiste a', title: 'Album a' }],
    )
    expect(plan.send.map((c) => c.id)).toEqual(['x'])
  })

  it('note, notes et lien de recherche', () => {
    expect(discogsRating(undefined)).toBe(0)
    expect(discogsRating(80)).toBe(4)
    expect(discogsRating(5)).toBe(1)
    expect(notesForDiscogs('Signé\nÉtat Discogs : disque VG+, pochette G')).toBe('Signé')
    expect(notesForDiscogs('Discogs condition: media G')).toBe('')
    expect(discogsSearchUrl({ artist: 'Daft Punk', title: 'Discovery' })).toBe(
      'https://www.discogs.com/search/?q=Daft+Punk+Discovery&type=release',
    )
  })
})
