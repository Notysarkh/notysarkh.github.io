import { describe, expect, it } from 'vitest'
import { pdfTable } from '../services/pdfList'
import { readPdfList, type TextBox } from './pdfTable'

const isName = (t: string) => ['Titre', 'Console', 'État', 'Prix', 'Éditeur', 'Complet'].includes(t)
/** Une ligne : des textes posés à x, chaque lettre large de 5. */
const line = (y: number, ...cells: [x: number, text: string][]): TextBox[] =>
  cells.map(([x, text]) => ({ text, x, y, width: text.length * 5, height: 10 }))
const table = (pages: TextBox[][]) => {
  const list = readPdfList(pages, isName)
  if (list.kind !== 'tableau') throw new Error(list.kind)
  return list
}

describe('tableau d’un PDF', () => {
  it('cellules vides, cellule sur deux lignes, titre et pied de page laissés de côté', () => {
    const page = (n: number, rows: TextBox[]) => [
      ...line(10, [0, 'Mes jeux']),
      ...line(40, [0, 'Titre'], [120, 'Console'], [200, 'État']),
      ...rows,
      ...line(300, [0, `Page ${n}`]),
    ]
    const { headers, rows } = table([
      page(1, [
        ...line(65, [0, 'TEST Un'], [120, 'Switch']),
        // Console sur deux lignes, titre centré en hauteur.
        ...line(84, [120, 'Nintendo']),
        ...line(90, [0, 'TEST Deux'], [200, 'Neuf']),
        ...line(96, [120, '64']),
        ...line(121, [0, 'TEST Trois'], [120, 'Wii'], [200, 'Loose']),
      ]),
      page(2, line(65, [0, 'TEST Quatre'], [120, 'PS2'], [200, 'Neuf'])),
    ])
    expect(headers).toEqual(['Titre', 'Console', 'État'])
    expect(rows).toEqual([
      ['TEST Un', 'Switch', ''],
      ['TEST Deux', 'Nintendo 64', 'Neuf'],
      ['TEST Trois', 'Wii', 'Loose'],
      ['TEST Quatre', 'PS2', 'Neuf'],
    ])
  })
  it('feuille trop large : les colonnes imprimées sur la page suivante sont remises à côté', () => {
    const { headers, rows } = table([
      [...line(20, [0, 'Titre'], [120, 'Console']), ...line(40, [0, 'TEST Un'], [120, 'Wii']), ...line(60, [0, 'TEST Deux'], [120, 'PS2'])],
      [...line(20, [0, 'Éditeur'], [120, 'Boîte']), ...line(40, [0, 'Sega'], [120, 'A']), ...line(60, [0, 'Sony'], [120, 'B'])],
    ])
    expect(headers).toEqual(['Titre', 'Console', 'Éditeur', 'Boîte'])
    expect(rows).toEqual([
      ['TEST Un', 'Wii', 'Sega', 'A'],
      ['TEST Deux', 'PS2', 'Sony', 'B'],
    ])
  })
  it('une ligne qui ressemble à un en-tête n’est pas perdue', () => {
    const { rows } = table([
      [
        ...line(20, [0, 'Titre'], [120, 'Console'], [200, 'État']),
        ...line(40, [0, 'TEST Un'], [120, 'Wii'], [200, 'Neuf']),
        ...line(60, [0, 'Console'], [120, 'PS2'], [200, 'Complet']),
      ],
    ])
    expect(rows.map((r) => r[0])).toEqual(['TEST Un', 'Console'])
  })
  it('sans noms de colonnes, toutes les lignes sont gardées', () => {
    const { headers, rows } = table([[1, 2, 3].flatMap((n) => line(n * 20, [0, `TEST ${n}`], [120, 'Wii'], [200, 'Neuf']))])
    expect(headers).toEqual(['', '', ''])
    expect(rows).toHaveLength(3)
  })
})

describe('liste d’un PDF', () => {
  it('disques : artiste, titre, année ; le titre du document n’est pas une rubrique', () => {
    const heading = { text: 'Mes CD', x: 0, y: 10, width: 60, height: 20 }
    const page = [
      heading,
      ...line(40, [0, '• Björk – TEST Un (1997)']),
      ...line(55, [0, '• Epica – TEST Deux']),
      ...line(70, [0, '• TEST Trois']),
    ]
    expect(pdfTable([page], 'cd')).toEqual({
      pdfPages: 1,
      headers: ['Artiste', 'Titre', 'Année'],
      rows: [
        ['Björk', 'TEST Un', '1997'],
        ['Epica', 'TEST Deux', ''],
        ['', 'TEST Trois', ''],
      ],
    })
  })
  it('liste numérotée : un titre sur deux lignes reste entier', () => {
    const page = [
      ...line(20, [0, '1.'], [15, 'TEST Un très long']),
      ...line(34, [15, 'titre - Auteur']),
      ...line(48, [0, '2.'], [15, 'TEST Deux']),
    ]
    expect(pdfTable([page], 'livre').rows).toEqual([
      ['TEST Un très long titre', 'Auteur'],
      ['TEST Deux', ''],
    ])
  })
  it('jeux rangés sous le nom de la console, et page en image signalée', () => {
    const big = (y: number, text: string) => ({ text, x: 0, y, width: 80, height: 16 })
    const page = [
      big(20, 'Wii'),
      ...line(40, [0, 'TEST Un']),
      ...line(55, [0, 'TEST Deux']),
      big(80, 'PlayStation 2'),
      ...line(100, [0, 'TEST Trois']),
    ]
    expect(pdfTable([page, []], 'jeu')).toEqual({
      headers: ['Titre', 'Console'],
      rows: [
        ['TEST Un', 'Wii'],
        ['TEST Deux', 'Wii'],
        ['TEST Trois', 'PlayStation 2'],
      ],
      pdfPages: 2,
      unreadPages: 1,
    })
  })
})
