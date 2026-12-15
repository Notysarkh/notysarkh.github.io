import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { CdDraft } from '../db/types'
import { isOwnExport } from './csvExport'
import {
  boardConditionCell,
  catalogCell,
  conditionCell,
  dateCell,
  dimensionsCell,
  expansionCell,
  looksLikeBoardGameExport,
  looksLikeMusicList,
  editionLine,
  guessMapping,
  photoUrlCell,
  mergeFound,
  moneyCell,
  platformCell,
  playCell,
  playersCell,
  readTable,
  regionCell,
  rowsToDrafts,
  sameKey,
} from './listImport'

// Import d'une liste tenue dans Excel ou exportée de PriceCharting.

describe('import de liste : colonnes', () => {
  it('devine les colonnes d’un export PriceCharting', () => {
    const { headers } = readTable(
      'id,product-name,console-name,condition-string,price-paid,loose-price,date-entered\n1,Zelda,PAL Super Nintendo,CIB,$12.50,30,2026-01-02',
    )
    const map = guessMapping(headers, 'jeu')
    expect(map.title).toBe(1)
    expect(map.platform).toBe(2)
    expect(map.condition).toBe(3)
    expect(map.paid).toBe(4)
    expect(map.value).toBe(5)
  })

  it('devine les colonnes d’un tableur en français (cellules collées, tabulations)', () => {
    const { headers, rows } = readTable('Titre\tConsole\tÉtat\tPrix payé (€)\tTerminé ?\nMario 64\tN64\tloose\t15\toui')
    const map = guessMapping(headers, 'jeu')
    expect(map).toMatchObject({ title: 0, platform: 1, condition: 2, paid: 3 })
    expect(rows).toHaveLength(1)
  })

  it('sans colonne « titre » reconnue : la première colonne libre', () => {
    expect(guessMapping(['Machin', 'Prix'], 'cd').title).toBe(0)
  })

  it('les champs propres aux jeux ne sont pas proposés pour les autres univers', () => {
    const map = guessMapping(['Titre', 'Console', 'État'], 'livre')
    expect(map.platform).toBeUndefined()
    expect(map.condition).toBeUndefined()
  })
})

describe('import de liste : cellules', () => {
  it('console et région', () => {
    expect(platformCell('PAL Super Nintendo')).toEqual({ platform: 'snes', region: 'pal' })
    expect(platformCell('JP Nintendo 64')).toEqual({ platform: 'n64', region: 'ntscj' })
    expect(platformCell('PS2').platform).toBe('ps2')
    expect(platformCell('')).toEqual({})
  })

  it('état', () => {
    expect(conditionCell('CIB')).toBe('cib')
    expect(conditionCell('Complet')).toBe('cib')
    expect(conditionCell('Loose')).toBe('loose')
    expect(conditionCell('boîte sans notice')).toBe('boite')
    expect(conditionCell('Neuf sous blister')).toBe('neuf')
    expect(conditionCell('???')).toBeUndefined()
  })

  it('région, où j’en suis', () => {
    expect(regionCell('Europe')).toBe('pal')
    expect(regionCell('NTSC-J')).toBe('ntscj')
    expect(regionCell('USA')).toBe('ntscu')
    expect(playCell('oui')).toBe('termine')
    expect(playCell('100 %')).toBe('cent')
    expect(playCell('en cours')).toBe('en_cours')
    expect(playCell('jamais')).toBe('jamais')
    // Une négation ne devient pas « terminé ».
    expect(playCell('pas fini')).toBeUndefined()
    expect(playCell('non terminé')).toBeUndefined()
    expect(playCell('unfinished')).toBeUndefined()
  })

  it('prix et dates', () => {
    expect(moneyCell('12,50 €')).toBe(12.5)
    expect(moneyCell('$1,234.50')).toBe(1234.5)
    expect(moneyCell('1.234,5')).toBe(1234.5)
    expect(moneyCell('')).toBeUndefined()
    // Séparateur de milliers seul.
    expect(moneyCell('$1,234')).toBe(1234)
    expect(moneyCell('1.234 €')).toBe(1234)
    expect(moneyCell('12,5')).toBe(12.5)
    expect(new Date(dateCell('05/12/2026')!).getMonth()).toBe(11)
    expect(new Date(dateCell('2026-12-05')!).getDate()).toBe(5)
    // Format américain reconnu quand le « mois » dépasse 12.
    expect(new Date(dateCell('12/25/2026')!).getDate()).toBe(25)
    expect(dateCell('n’importe quoi')).toBeUndefined()
  })
})

describe('import de liste : lignes → fiches', () => {
  const map = { title: 0, platform: 1, condition: 2, paid: 3, quantity: 4 }

  it('un jeu complet, avec prix et quantité', () => {
    const [r] = rowsToDrafts([['Zelda', 'PAL SNES', 'loose', '12,5', '2']], map, 'jeu')
    expect(r.quantity).toBe(2)
    expect(r.draft).toMatchObject({ media: 'jeu', title: 'Zelda', platform: 'snes', region: 'pal', condition: 'loose', noBox: true })
    expect(r.draft.purchase?.price).toBe(12.5)
    expect(r.draft.status).toBe('a_verifier')
  })

  it('les lignes sans titre sont ignorées ; console inconnue signalée ; quantité absurde ramenée à 1', () => {
    const rows = rowsToDrafts(
      [
        ['', 'SNES'],
        ['Jeu mystère', 'Console imaginaire', '', '', '5000'],
      ],
      map,
      'jeu',
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].line).toBe(2)
    expect(rows[0].quantity).toBe(1)
    expect(rows[0].draft.platform).toBeUndefined()
    expect(rows[0].draft.confidenceReasons).toContain('Console à choisir')
  })

  it('un livre : auteur inconnu, pas de console', () => {
    const [r] = rowsToDrafts([['Dune']], { title: 0 }, 'livre')
    expect(r.draft).toMatchObject({ media: 'livre', title: 'Dune', artist: 'Auteur inconnu' })
    expect(r.draft.platform).toBeUndefined()
  })

  it('« déjà dans ma collection » : même titre (sans mention d’édition) et même console', () => {
    expect(sameKey({ media: 'jeu', title: 'Zelda', platform: 'snes' })).toBe(sameKey({ media: 'jeu', title: 'zelda', platform: 'snes' }))
    expect(sameKey({ media: 'jeu', title: 'Zelda', platform: 'snes' })).not.toBe(sameKey({ media: 'jeu', title: 'Zelda', platform: 'nes' }))
  })

  it('complétée en ligne : garde ce qui vient de ma liste', () => {
    const [mine] = rowsToDrafts([['Zelda', 'SNES', 'CIB', '20']], map, 'jeu')
    const found = {
      ...mine.draft,
      title: 'The Legend of Zelda: A Link to the Past',
      artist: 'Nintendo',
      year: 1992,
      coverUrls: ['x.jpg'],
      purchase: undefined,
    } as CdDraft
    const merged = mergeFound(mine.draft, found)
    expect(merged).toMatchObject({
      title: 'Zelda',
      artist: 'Nintendo',
      year: 1992,
      condition: 'cib',
      platform: 'snes',
      status: 'identifie',
    })
    expect(merged.coverUrls).toEqual(['x.jpg'])
    expect(merged.purchase?.price).toBe(20)
    expect(mergeFound(mine.draft, undefined)).toBe(mine.draft)

    // Pas de console dans ma liste : celle trouvée par la recherche est reprise, mais la fiche reste à vérifier.
    const [noConsole] = rowsToDrafts([['Zelda', '', '', '']], map, 'jeu')
    const guessed = mergeFound(noConsole.draft, { ...found, platform: 'switch' })
    expect(guessed.platform).toBe('switch')
    expect(guessed.status).toBe('a_verifier')
    expect(guessed.confidenceReasons).toContain('Console trouvée par la recherche : à vérifier')
  })
})

describe('import de liste : export MyLudo (jeux de société)', () => {
  // En-têtes réels de l'export MyLudo (13/12/2026) ; ligne d'exemple inventée, sans données personnelles.
  const MYLUDO =
    '﻿\'ID;Titre;Sous-titre;Édition;Type;EAN;"Prix indicatif";Dimensions;Poids;Joueur(s);Durée;Age(s);Langues;Univers;Gamme(s);Catégorie(s);Thème(s);Mécanisme(s);Éditeur(s);Auteur(s);Illustrateur(s);"Date d\'acquisition";Propriétaire;Cadeaux;Emplacement;"Prix d\'achat";Gratuit;État;Privé;Protégé;Organisé;Personnalisé;"Figurines peintes";Commentaire;Référence;Référent;"Dernière partie";"Note moyenne";"Note ajustée";"Note personnelle"\n' +
    '1;"Jeu Exemple";;2015;basegame;0634065276966;28;10x21x6;900g;"3 — 20";20;18+;français;;"Gamme";"Jeu d\'Ambiance";Humour,Abstrait;Vote;"Éditeur Exemple";"Auteur Un,Auteur Deux";"Illustratrice";2016-12-15;Moi;;Étagère;25;0;;non;non;non;non;non;"Super";;;;5,1;5,2;0\n' +
    '2;"Jeu Exemple : Extension";;2018;expansion;;;;;"2-4";30;10+;;;;"Jeu de cartes";;;"Éditeur Exemple";;;;;;;;;Incomplet;;;;;;;;;;;;'

  it('reconnaît l’export et devine les colonnes', () => {
    const { headers, rows } = readTable(MYLUDO)
    expect(looksLikeBoardGameExport(headers)).toBe(true)
    // « ID » et « Univers » ne doivent pas le faire passer pour une sauvegarde Mediamwa.
    expect(isOwnExport(MYLUDO)).toBe(false)
    const map = guessMapping(headers, 'societe')
    expect(headers[map.title!]).toBe('Titre')
    expect(headers[map.creator!]).toBe('Éditeur(s)')
    expect(headers[map.designer!]).toBe('Auteur(s)')
    expect(headers[map.paid!]).toBe("Prix d'achat")
    expect(headers[map.value!]).toBe('Prix indicatif')
    expect(headers[map.date!]).toBe("Date d'acquisition")
    expect(headers[map.minAge!]).toBe('Age(s)')

    const [base, ext] = rowsToDrafts(rows, map, 'societe').map((r) => r.draft)
    expect(base).toMatchObject({
      media: 'societe',
      title: 'Jeu Exemple',
      artist: 'Éditeur Exemple',
      year: 2015,
      barcode: '0634065276966',
      playersMin: 3,
      playersMax: 20,
      durationMin: 20,
      minAge: 18,
      widthCm: 21,
      heightCm: 10,
      thicknessMm: 60,
      myValue: 28,
      genres: ["Jeu d'Ambiance", 'Humour', 'Abstrait', 'Vote'],
      scores: { myludo: 5.1 },
    })
    expect(base.isExpansion).toBeUndefined()
    expect(base.purchase?.price).toBe(25)
    expect(base.notes).toBe('Auteur : Auteur Un,Auteur Deux\nSuper')
    expect(ext.scores).toBeUndefined()
    // Note personnelle à 0 : pas de « Ma note ».
    expect(base.rating).toBeUndefined()
    expect(ext).toMatchObject({ isExpansion: true, playersMin: 2, playersMax: 4, minAge: 10, boardCondition: 'incomplet' })
  })

  it('note personnelle sur 10 → ma note sur 100, gardée après la recherche en ligne', () => {
    const { headers, rows } = readTable(MYLUDO.replace(';5,1;5,2;0', ';5,1;5,2;7,5'))
    const draft = rowsToDrafts(rows, guessMapping(headers, 'societe'), 'societe')[0].draft
    expect(draft.rating).toBe(75)
    expect(mergeFound(draft, { ...draft, rating: undefined }).rating).toBe(75)
  })

  it('lit les cellules jeux de société', () => {
    expect(playersCell('2')).toEqual({ playersMin: 2, playersMax: 2 })
    expect(playersCell('1+')).toEqual({ playersMin: 1 })
    expect(playersCell('2 à 5')).toEqual({ playersMin: 2, playersMax: 5 })
    expect(expansionCell('basegame')).toBe(false)
    expect(expansionCell('Extension')).toBe(true)
    expect(boardConditionCell('Neuf sous blister')).toBe('neuf')
    expect(dimensionsCell('30 x 30 x 7,5')).toEqual({ widthCm: 30, heightCm: 30, thicknessMm: 75 })
    expect(dimensionsCell('900g')).toBeUndefined()
  })

  it('la recherche en ligne ne remplace pas ce que dit la liste', () => {
    const { rows, headers } = readTable(MYLUDO)
    const mine = rowsToDrafts(rows, guessMapping(headers, 'societe'), 'societe')[0].draft
    const found = { ...mine, playersMin: 2, playersMax: 6, genres: ['Party'], widthCm: 30 } as CdDraft
    const merged = mergeFound(mine, found)
    expect(merged).toMatchObject({ playersMin: 3, playersMax: 20, widthCm: 21, genres: mine.genres, scores: { myludo: 5.1 } })
  })
})

// Liste de disques d'un collectionneur (colonnes et valeurs inventées, sur le modèle d'une vraie liste de vente).
describe('liste de disques (Catalog#, Format, Photo)', () => {
  const headers = ['Catalog#', 'Photo', 'Artist', 'Title', 'Format', 'Price', 'Description', 'Perfect for..', 'Status']
  const row = (catno: string, format: string) => [
    catno,
    '',
    'Groupe Test',
    'Album Test',
    format,
    '5',
    'Un texte.',
    'Le dimanche',
    'Available',
  ]

  it('reconnaît une liste de disques et devine les colonnes', () => {
    expect(looksLikeMusicList(headers)).toBe(true)
    expect(looksLikeMusicList(['Titre', 'Console'])).toBe(false)
    const map = guessMapping(headers, 'cd')
    expect(map).toMatchObject({ catalogNumber: 0, photo: 1, creator: 2, title: 3, format: 4, value: 5, description: 6, perfectFor: 7 })
    // « Status » (disponible / réservé) : ignoré, choix de l'utilisateur.
    expect(Object.values(map)).not.toContain(8)
    // Numéro de catalogue et format : musique seulement.
    expect(guessMapping(headers, 'livre').catalogNumber).toBeUndefined()
  })

  it('sépare les numéros de catalogue et met de côté un vrai code-barres', () => {
    expect(catalogCell('548 895-2')).toEqual({ catalogNumbers: ['548 895-2'] })
    expect(catalogCell('BUN093CD, BUNO93CD, 5055052813028')).toEqual({ catalogNumbers: ['BUN093CD', 'BUNO93CD'], barcode: '5055052813028' })
    // 12 chiffres avec espaces (UPC) : code-barres seulement s'il est valide.
    expect(catalogCell('7243 8 10045 2 4, CDVUS207').barcode).toBe('724381004524')
    expect(catalogCell('1234 5678 9013').barcode).toBeUndefined()
    expect(catalogCell('none')).toEqual({ catalogNumbers: [] })
  })

  it('lit le format à la Discogs : boîtier, nombre de disques', () => {
    const map = guessMapping(headers, 'cd')
    const [a, b, c, d] = rowsToDrafts(
      [row('WIG1', 'CD, Album, Dig'), row('X2', '2xCD, Comp'), row('Y3', 'CD, Album, Dlx + DVD-V'), row('Z4', 'CD, Album')],
      map,
      'cd',
    )
    expect(a.draft).toMatchObject({ catalogNumber: 'WIG1', format: 'digipak', discCount: 1, myValue: 5, artist: 'Groupe Test' })
    expect(a.listFormat).toBe(true)
    expect(a.catalogNumbers).toEqual(['WIG1'])
    expect(b.draft).toMatchObject({ format: 'double', discCount: 2 })
    expect(c.draft).toMatchObject({ format: 'double', discCount: 2 })
    expect(c.draft.musicFormat).toBeUndefined()
    expect(d.draft).toMatchObject({ format: 'standard', discCount: 1 })
  })

  it('notes : mentions d’édition, puis description, puis « idéal pour »', () => {
    const [r, plain] = rowsToDrafts([row('A1', 'CD, Album, RE, RM + DVD, Ltd'), row('A2', 'CD, Album')], guessMapping(headers, 'cd'), 'cd')
    expect(r.draft.notes?.replace(/[\u00a0\u202f]/g, ' ')).toBe(
      'Édition : réédition, remaster, édition limitée\nUn texte.\nIdéal pour : Le dimanche',
    )
    expect(plain.draft.notes?.replace(/[\u00a0\u202f]/g, ' ')).toBe('Un texte.\nIdéal pour : Le dimanche')
    expect(editionLine('2xCD, Comp, Dig')).toBeUndefined()
  })

  it('garde la photo du classeur, ou une adresse d’image publique', () => {
    const map = guessMapping(headers, 'cd')
    const img = { bytes: new Uint8Array([1]), type: 'image/jpeg' }
    const rows = [row('A1', 'CD'), row('A2', 'CD'), row('A3', 'CD')]
    rows[1][1] = 'https://exemple.invalid/a.jpg'
    rows[2][1] = 'https://societe-my.sharepoint.com/personal/x/photo.jpg'
    const out = rowsToDrafts(rows, map, 'cd', [img])
    expect(out[0].photo).toBe(img)
    expect(out[1].photo).toBe('https://exemple.invalid/a.jpg')
    expect(out[2].photo).toBeUndefined()
    expect(photoUrlCell('pas une adresse')).toBeUndefined()
  })

  it('complété en ligne : le format et le n° de catalogue de la liste restent', () => {
    const [r] = rowsToDrafts([row('WIG1', '2xCD, Dig')], guessMapping(headers, 'cd'), 'cd')
    const found = { ...r.draft, catalogNumber: 'AUTRE', format: 'standard', discCount: 1, thicknessMm: 10.4, coverUrls: ['u'] } as CdDraft
    expect(mergeFound(r.draft, found, true)).toMatchObject({ catalogNumber: 'WIG1', format: 'digipak', discCount: 2, coverUrls: ['u'] })
    expect(mergeFound(r.draft, found, false)).toMatchObject({ catalogNumber: 'WIG1', format: 'standard', discCount: 1 })
  })
})
