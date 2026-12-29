import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { CdDraft } from '../db/types'
import { barcodeCell } from '../lib/barcode'
import { parseCsv } from '../lib/csv'
import { isOwnExport } from './csvExport'
import { settings } from './settings'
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
  ownedIn,
  decodeText,
  knownExport,
  letterboxdTable,
  shelfLabel,
  wishShelf,
  zipCsvFiles,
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
    // « ID » et « Univers » ne doivent pas le faire passer pour une sauvegarde MediaMwa.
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

// Exports d'applis de suivi (lot H). Fichiers inventés, aux colonnes des vrais exports (aucune donnée réelle).
describe('exports Goodreads, Babelio, Letterboxd, CLZ', () => {
  const goodreads = [
    'Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies',
    '1,"Le Livre Inventé (Série, #1)",Jeanne Exemple,"Exemple, Jeanne",,"=""207036822X""","=""9782070368228""",4,3.9,Gallimard,Poche,320,2001,1950,2024/03/02,2023/01/15,,,read,,,Prêté une fois,1,0',
    '2,Un Autre Titre,Paul Modèle,"Modèle, Paul",,"=""""","=""9791234567896""",0,4.1,Folio,Broché,,2019,2019,,2023/02/01,to-read,to-read (#1),to-read,,,,0,0',
  ].join('\n')

  it('reconnaît Goodreads : livres, ISBN13, pages, note sur 5, étagère, pas de date d’achat', () => {
    const tbl = readTable(goodreads)
    expect(knownExport(tbl.headers)).toEqual({ app: 'goodreads', media: 'livre' })
    const map = guessMapping(tbl.headers, 'livre')
    expect(map.barcode).toBe(tbl.headers.indexOf('ISBN13'))
    expect(map.year).toBe(tbl.headers.indexOf('Year Published'))
    expect(map.shelf).toBe(tbl.headers.indexOf('Exclusive Shelf'))
    expect(map.date).toBeUndefined()
    const rows = rowsToDrafts(tbl.rows, map, 'livre')
    expect(rows[0].draft).toMatchObject({ title: 'Le Livre Inventé (Série, #1)', artist: 'Jeanne Exemple', barcode: '9782070368228' })
    expect(rows[0].draft).toMatchObject({ year: 2001, pages: 320, rating: 80, notes: 'Prêté une fois' })
    expect(rows[0].draft.purchase).toBeUndefined()
    expect(rows.map((r) => r.shelf)).toEqual(['read', 'to-read'])
    // 0 étoile = pas noté.
    expect(rows[1].draft.rating).toBeUndefined()
  })

  it('ISBN-10 → EAN-13 (le code imprimé sur le livre)', () => {
    expect(barcodeCell('207036822X')).toBe('9782070368228')
    expect(barcodeCell('0-439-02348-3')).toBe('9780439023481')
    expect(barcodeCell('978 2 07 036822 8')).toBe('9782070368228')
  })

  it('reconnaît Babelio (« Note » = ma note sur 5, « Statut » = étagère)', () => {
    const text = [
      "ISBN;Titre;Auteur;Editeur;Date de publication;Date d'entrée;Statut;Note",
      '9782070368228;Le Livre Inventé;Jeanne Exemple;Gallimard;01/01/2001;12/05/2023;Lu;4,5',
      '9791234567896;Un Autre Titre;Paul Modèle;Folio;2019;13/05/2023;Pense-bête;',
    ].join('\n')
    const tbl = readTable(text)
    expect(knownExport(tbl.headers)?.app).toBe('babelio')
    const map = guessMapping(tbl.headers, 'livre')
    expect(map.myRating).toBe(7)
    expect(map.notes).toBeUndefined()
    expect(map.date).toBeUndefined()
    const rows = rowsToDrafts(tbl.rows, map, 'livre')
    expect(rows[0].draft).toMatchObject({ year: 2001, rating: 90, barcode: '9782070368228' })
    expect(rows.map((r) => r.shelf)).toEqual(['Lu', 'Pense-bête'])
  })

  it('lit un fichier en Windows-1252 (accents) comme en UTF-8', () => {
    const latin1 = new Uint8Array([0x54, 0x69, 0x74, 0x72, 0x65, 0x0a, 0xc9, 0x74, 0xe9]) // « Titre\nÉté »
    expect(decodeText(latin1)).toBe('Titre\nÉté')
    expect(decodeText(new TextEncoder().encode('Été'))).toBe('Été')
  })

  it('étagères : envies par défaut pour to-read, pense-bête, watchlist ; noms traduits', () => {
    expect(['to-read', 'Pense-bête', 'watchlist', 'Want to Read'].every(wishShelf)).toBe(true)
    expect(['read', 'Lu', 'À lire', 'currently-reading', 'watched'].some(wishShelf)).toBe(false)
    expect(shelfLabel('to-read')).toBe('À lire')
    expect(shelfLabel('Abandonné')).toBe('Abandonné')
  })

  it('Ma pile : étagères Goodreads et statuts Babelio → à lire, en cours, lu', () => {
    const gr = readTable(
      'Book Id,Title,Author,Exclusive Shelf\n1,Livre A,X,read\n2,Livre B,X,currently-reading\n3,Livre C,X,to-read\n4,Livre D,X,abandonnes',
    )
    const grRows = rowsToDrafts(gr.rows, guessMapping(gr.headers, 'livre'), 'livre')
    expect(grRows.map((r) => r.draft.pileStatus)).toEqual(['fini', 'en_cours', 'a_faire', undefined])
    const ba = readTable(
      'ISBN,Titre,Auteur,Statut\n9782070612758,Livre A,X,Lu\n,Livre B,X,En cours\n,Livre C,X,À lire\n,Livre D,X,Pense-bête',
    )
    const baRows = rowsToDrafts(ba.rows, guessMapping(ba.headers, 'livre'), 'livre')
    expect(baRows.map((r) => r.draft.pileStatus)).toEqual(['fini', 'en_cours', 'a_faire', undefined])
    // Gardé après la recherche en ligne.
    expect(mergeFound(baRows[1].draft, { ...baRows[1].draft, title: 'Autre' }).pileStatus).toBe('en_cours')
  })

  it('Letterboxd : films vus avec leurs notes, watchlist marquée, liste avec en-tête', () => {
    const watched = readTable(
      'Date,Name,Year,Letterboxd URI\n2024-01-02,Film Inventé,1999,https://boxd.it/aaa\n2024-01-03,Autre Film,2010,https://boxd.it/bbb',
    )
    const ratings = readTable('Date,Name,Year,Letterboxd URI,Rating\n2024-01-02,Film Inventé,1999,https://boxd.it/aaa,3.5')
    expect(knownExport(watched.headers)).toEqual({ app: 'letterboxd', media: 'video' })
    const tbl = letterboxdTable('watched.csv', watched, ratings)
    const map = guessMapping(tbl.headers, 'video')
    expect(map.date).toBeUndefined()
    const rows = rowsToDrafts(tbl.rows, map, 'video')
    expect(rows[0].draft).toMatchObject({ title: 'Film Inventé', year: 1999, rating: 70 })
    expect(rows[1].draft.rating).toBeUndefined()
    expect(rows[0].shelf).toBe('watched')
    expect(rows.every((r) => r.draft.pileStatus === 'fini')).toBe(true)

    const wl = letterboxdTable('watchlist.csv', watched)
    const wlRows = rowsToDrafts(wl.rows, guessMapping(wl.headers, 'video'), 'video')
    expect(wlRows.every((r) => r.shelf === 'watchlist')).toBe(true)
    expect(wlRows.every((r) => r.draft.pileStatus === 'a_faire')).toBe(true)

    const list = readTable(
      'Letterboxd list export v7\nDate,Name,Tags,URL,Description\n2024-01-01,Mes DVD,,https://boxd.it/x,\n\nPosition,Name,Year,URL,Description\n1,Film Inventé,1999,https://boxd.it/aaa,\n2,Autre Film,2010,https://boxd.it/bbb,',
    )
    expect(list.headers).toEqual(['Position', 'Name', 'Year', 'URL', 'Description'])
    expect(knownExport(list.headers)?.app).toBe('letterboxd')
    const listRows = rowsToDrafts(list.rows, guessMapping(list.headers, 'video'), 'video')
    expect(listRows.map((r) => r.draft.title)).toEqual(['Film Inventé', 'Autre Film'])
  })

  it('archive Letterboxd : fichiers utiles d’abord, avec un nom parlant', () => {
    const files = zipCsvFiles(['profile.csv', 'ratings.csv', 'lists/mes-dvd.csv', 'watchlist.csv', 'watched.csv', 'likes/films.csv'])
    expect(files.map((f) => f.name)).toEqual(['watched.csv', 'watchlist.csv', 'lists/mes-dvd.csv', 'ratings.csv'])
    expect(files[2].label).toMatch(/mes dvd$/)
  })

  it('CLZ : colonnes anglaises (Director, Cat. No., Completeness, My Rating sur 10)', () => {
    const movies = readTable(
      'Title,Director,Format,Release Date,Barcode,Purchase Price,Purchase Store,My Rating\nFilm Inventé,Jeanne Exemple,DVD,2005,3333297205515,"9,99",Brocante,8',
    )
    const map = guessMapping(movies.headers, 'video')
    expect(knownExport(movies.headers)).toBeUndefined()
    const d = rowsToDrafts(movies.rows, map, 'video')[0].draft
    expect(d).toMatchObject({ artist: 'Jeanne Exemple', year: 2005, barcode: '3333297205515', rating: 80 })
    expect(d.purchase).toMatchObject({ price: 9.99, place: 'Brocante' })
    const games = readTable('Title,Platform,Completeness,Barcode\nJeu Inventé,PlayStation 2,Complete,')
    expect(rowsToDrafts(games.rows, guessMapping(games.headers, 'jeu'), 'jeu')[0].draft).toMatchObject({
      platform: 'ps2',
      condition: 'cib',
    })
    const music = readTable('Artist,Title,Format,Label,Cat. No.,Barcode\nGroupe Inventé,Album,CD,Label,ABC 123,')
    expect(guessMapping(music.headers, 'cd').catalogNumber).toBe(4)
  })

  it('notes sur 20 ou sur 100 : ramenées sur 100, plus ignorées', () => {
    const ratings = (list: number[]) => {
      const tbl = readTable('Titre;Ma note\n' + list.map((n, i) => `Film Inventé ${i};${n}`).join('\n'))
      return rowsToDrafts(tbl.rows, guessMapping(tbl.headers, 'video'), 'video').map((r) => r.draft.rating)
    }
    expect(ratings([4, 3])).toEqual([80, 60])
    expect(ratings([8, 4])).toEqual([80, 40])
    expect(ratings([15, 8])).toEqual([75, 40])
    expect(ratings([85, 40, 0])).toEqual([85, 40, undefined])
  })

  it('MyLudo garde sa note sur 10, même si toutes les notes sont basses', () => {
    const tbl = readTable('Titre;Note personnelle\nJeu Inventé;4')
    expect(rowsToDrafts(tbl.rows, guessMapping(tbl.headers, 'societe'), 'societe')[0].draft.rating).toBe(40)
  })
})

describe('cellules abîmées par un tableur', () => {
  it('code-barres : zéro du début remis, écriture scientifique refusée', () => {
    expect(barcodeCell('45496420246')).toBe('045496420246')
    expect(barcodeCell('439023483')).toBe(barcodeCell('0439023483'))
    expect(barcodeCell('3,76012E+12')).toBe('')
    expect(barcodeCell('12345678901')).toBe('12345678901')
  })
  it('dates : une date sans ambiguïté donne le sens de toute la colonne, sinon le pays', () => {
    const read = (...dates: string[]) =>
      rowsToDrafts(
        dates.map((d) => ['TEST', d]),
        { title: 0, date: 1 },
        'jeu',
      ).map((r) => new Date(r.draft.purchase!.date!).getMonth() + 1)
    expect(read('05/12/2026')).toEqual([12])
    expect(read('05/12/2026', '12/25/2026')).toEqual([5, 12])
    settings.country = 'US'
    expect(read('05/12/2026')).toEqual([5])
    expect(read('05/12/2026', '25/12/2026')).toEqual([12, 12])
    settings.country = 'FR'
  })
})

describe('déjà dans la collection', () => {
  const cd = (title: string, artist: string, o: object = {}) => ({ title, artist, ...o }) as CdDraft
  it('le même titre d’un autre artiste n’est pas un doublon', () => {
    const owned = ownedIn([cd('Greatest Hits', 'ABBA'), cd('Harry Potter', 'J.K. Rowling', { media: 'livre' })])
    expect(owned(cd('Greatest Hits', 'ABBA'))).toBe(true)
    expect(owned(cd('Greatest Hits', 'Queen'))).toBe(false)
    expect(owned(cd('Best of', 'ABBA'))).toBe(false)
    expect(owned(cd('Harry Potter', 'Rowling, J. K.', { media: 'livre' }))).toBe(true)
    expect(owned(cd('Harry Potter', 'Auteur inconnu', { media: 'livre' }))).toBe(true)
  })
  it('un autre tome de la série n’est pas déjà là', () => {
    const tome = (volume?: number) => cd('One Piece', 'Eiichiro Oda', { media: 'livre', series: 'One Piece', volume })
    const owned = ownedIn([tome(1)])
    expect([owned(tome(1)), owned(tome(2)), owned(tome())]).toEqual([true, false, true])
  })
  it('« 12" » (vinyle) dans une cellule collée n’avale pas les lignes suivantes', () => {
    const rows = parseCsv('Artiste\tTitre\tFormat\nA\tUn\t12" LP\nB\tDeux\t"CD, ""Ltd""\tpromo"\nC\tTrois\tCD')
    expect(rows.slice(1)).toEqual([
      ['A', 'Un', '12" LP'],
      ['B', 'Deux', 'CD, "Ltd"\tpromo'],
      ['C', 'Trois', 'CD'],
    ])
  })
  it('jeux : même console, quel que soit l’éditeur', () => {
    const owned = ownedIn([cd('Okami', 'Capcom', { media: 'jeu', platform: 'ps2' })])
    expect(owned(cd('Okami', 'Activision', { media: 'jeu', platform: 'ps2' }))).toBe(true)
    expect(owned(cd('Okami', 'Capcom', { media: 'jeu', platform: 'wii' }))).toBe(false)
  })
})
