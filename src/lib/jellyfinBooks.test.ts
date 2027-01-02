import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import type { JellyfinItem } from './jellyfin'
import { bookFileName, bookTypes, compareBooks, homeBook, readName } from './jellyfinBooks'

// Réponses copiées d'un vrai serveur Jellyfin 12.4, avec des fichiers inventés.
const B = '/media/bd/'
const file = (Path: string, Name: string, more: Partial<JellyfinItem> = {}): JellyfinItem => ({
  Id: Path,
  Type: 'Book',
  Name,
  Path,
  ...more,
})
const marked = file(`${B}Halte Neuf/Halte Neuf - T01 - Le quai vide.cbz`, 'Halte Neuf - T01 - Le quai vide', { SeriesName: 'Halte Neuf' })
const leading = file(`${B}Les Marees/01 - La digue.cbz`, 'La digue', { SeriesName: 'Les Marees', IndexNumber: 1 })
const bare = file(`${B}Brume 05.cbr`, 'Brume 05', { SeriesName: 'bd' })
const inFolder = file(`${B}Archipel/Tome 1/Archipel - Tome 1.cbz`, 'Tome 1', { SeriesName: '' })
const folderName = file(`${B}Nuages/Nuages, tome 2 - Gris.pdf`, 'Nuages', { SeriesName: '' })
const between = file(`${B}Halte 9 - 12 - Le dernier.cbz`, 'Halte 9 - 12 - Le dernier', { SeriesName: 'bd' })
const noInfo = file('/media/livres/Ida Test - Sans Info.epub', 'Ida Test - Sans Info', { SeriesName: 'livres' })
const epub = file('/media/livres/Hugo Test/La Dune 2/x.epub', 'La Dune, tome 2', {
  SeriesName: 'La Dune',
  IndexNumber: 2,
  ProviderIds: { ISBN: '9782070000026' },
  People: [{ Name: 'Hugo Test', Type: 'Author' }],
})

const book = (id: string, title: string, more: Partial<Cd> = {}) =>
  ({ id, media: 'livre', title, artist: 'Auteur inconnu', genres: [], ...more }) as unknown as Cd

describe('nom de fichier', () => {
  it.each([
    ['[Team] Koro 08 [FR].cbz', { series: 'Koro', number: 8, title: '' }],
    ['Koro v07 (2019) (Digital).cbz', { series: 'Koro', number: 7, title: '' }],
    ['Koro.T08.La.digue.cbz', { series: 'Koro', number: 8, title: 'La digue' }],
    ['Sel #6 (of 8) (2015).cbz', { series: 'Sel', number: 6, title: '' }],
    ['Nuages, tome 2 - Gris.pdf', { series: 'Nuages', number: 2, title: 'Gris' }],
    ['01 - La digue.cbz', { number: 1, title: 'La digue' }],
    ['Fahrenheit 451.epub', { series: 'Fahrenheit', number: 451, title: '', unsure: true }],
    ['20 000 lieues sous les mers.epub', { title: '20 000 lieues sous les mers' }],
    ['1984.epub', { title: '1984' }],
    ['Album Seul (2003).cbz', { title: 'Album Seul' }],
  ])('%s', (name, parts) => expect(readName(name)).toEqual(parts))
})

it('un livre du serveur : série, tome et titre à montrer', () => {
  const shown = (i: JellyfinItem) => [homeBook(i).series, homeBook(i).volume, homeBook(i).title]
  expect(shown(marked)).toEqual(['Halte Neuf', 1, 'Le quai vide'])
  expect(shown(leading)).toEqual(['Les Marees', 1, 'La digue'])
  expect(shown(bare)).toEqual(['Brume', 5, ''])
  expect(shown(inFolder)).toEqual(['Archipel', 1, ''])
  expect(shown(folderName)).toEqual(['Nuages', 2, 'Gris'])
  expect(shown(between)).toEqual(['Halte 9', 12, 'Le dernier'])
  expect(shown(noInfo)).toEqual([undefined, undefined, 'Ida Test - Sans Info'])
})

describe('ma collection et les livres du serveur', () => {
  const items = [marked, leading, bare, inFolder, folderName, between, noInfo, epub]
  const both = (cd: Cd) => compareBooks([cd], items).links.map((l) => l.item.Id)

  it('reconnaît un tome par sa série et son numéro, et jamais le tome d’à côté', () => {
    expect(both(book('a', 'La digue', { series: 'Les Marées', volume: 1 }))).toEqual([leading.Id])
    expect(both(book('a', 'Brume, tome 5'))).toEqual([bare.Id])
    expect(both(book('a', 'Archipel', { series: 'Archipel', volume: 1 }))).toEqual([inFolder.Id])
    expect(both(book('a', 'Le phare', { series: 'Les Marées', volume: 2 }))).toEqual([])
    expect(both(book('a', 'Brume', { series: 'Brume', volume: 4 }))).toEqual([])
  })
  it('une série rangée dans le dossier d’une autre : la question, pas une erreur', () => {
    const spin = file(`${B}Brume/Brume Noire T01.cbz`, 'Brume Noire T01', { SeriesName: 'Brume' })
    const r = compareBooks([book('a', 'Le départ', { series: 'Brume', volume: 1 })], [spin])
    expect([r.both.length, r.doubt.length]).toEqual([0, 1])
  })
  it('sans numéro : un titre, mais ni la série ni un tome du même nom', () => {
    expect(both(book('a', 'Nuages'))).toEqual([])
    expect(both(book('a', 'Halte 9'))).toEqual([])
    expect(both(book('a', 'Sans info', { artist: 'Ida Test' }))).toEqual([noInfo.Id])
  })
  it('par son ISBN, même quand le titre ne dit rien ; un autre auteur est un autre livre', () => {
    expect(both(book('a', 'Autre titre', { barcode: '9782070000026' }))).toEqual([epub.Id])
    const other = file('/x/Claire.epub', 'Le Grand Large', { People: [{ Name: 'Claire Test', Type: 'Author' }] })
    expect(compareBooks([book('a', 'Le Grand Large', { artist: 'Hugo Blanc' })], [other]).both).toEqual([])
  })
  it('demande quand le nom est seulement proche, et retient la réponse', () => {
    const cd = book('a', 'Une aventure de Brume 5', { series: 'Une aventure de Brume', volume: 5 })
    const r = compareBooks([cd], items)
    expect(r.doubt.map((d) => d.candidates.map((i) => i.Id))).toEqual([[bare.Id]])
    expect(compareBooks([cd], items, { a: bare.Id }).serverOnly.map((x) => x.item.Id)).not.toContain(bare.Id)
  })
  it('une intégrale à moitié sur le serveur n’est pas marquée', () => {
    const cd = book('a', 'Les Marées, intégrale', {
      series: 'Les Marées',
      boxSet: true,
      contents: ['La digue, volume 1', 'Le phare, volume 2'],
    })
    expect(compareBooks([cd], items).mineOnly).toEqual([{ cd, part: { found: 1, total: 2, what: 'tomes' } }])
  })
})

describe('ouvrir un livre dans une liseuse', () => {
  const named = (Path: string) => bookFileName({ Id: 'x', Path })
  it('garde l’extension et un nom accepté par Android', () => {
    expect(named('/bd/Koro/Koro T07.CBZ')).toBe('Koro T07.cbz')
    expect(named('C:\\BD\\Où ça ? : tome 1.epub')).toBe('Où ça     tome 1.epub')
    expect(named('/bd/.epub')).toBe('livre.epub')
    expect(named(`/bd/${'a'.repeat(300)}.pdf`)).toHaveLength(84)
  })
  it('essaie le type exact, puis le plus large', () => {
    expect(bookTypes('a.epub')).toEqual(['application/epub+zip', 'application/octet-stream'])
    expect(bookTypes('a.cbz')[0]).toBe('application/vnd.comicbook+zip')
    expect(bookTypes('sans')).toEqual(['application/octet-stream'])
  })
})
