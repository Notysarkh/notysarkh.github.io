import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bookDraftFromBnf, parseSru, withoutAuthorNote } from './books'
import { draftForPhotoItem, otherEdition, resolveSeenItem } from './photoItems'
import { useFastClock } from '../test-clock'

useFastClock()

// Livres anciens lus sur une photo : la bonne édition parmi celles de la BnF (réponses simulées, d'après de vraies notices).

const sub = (code: string, text: string) => `<mxc:subfield code="${code}">${text}</mxc:subfield>`
const field = (tag: string, ...subs: string[]) => `<mxc:datafield tag="${tag}" ind1=" " ind2=" ">${subs.join('')}</mxc:datafield>`
const notice = (ark: string, title: string, dates: string, publisher: string, author: string) =>
  `<srw:record>ark:/12148/${ark}<mxc:leader>00000nam a2200000   450 </mxc:leader>${field('100', sub('a', `19800101${dates}m  y0frey50      ba`))}${field('200', sub('a', title))}${publisher && field('210', sub('c', publisher))}${author}</srw:record>`
const person = (last: string, firstName: string) => field('700', sub('a', last), sub('b', firstName), sub('4', '070'))

/** BnF simulée : `dated` répond à la recherche avec l'année, `plain` à la recherche sans. Les autres bases sont vides. */
function bases(plain: string[], dated: string[], accept: (query: string) => boolean = () => true) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    if (url.hostname !== 'catalogue.bnf.fr') return new Response('{}')
    const query = url.searchParams.get('query')!
    asked.push(query)
    const found = !accept(query) ? [] : query.includes('bib.publicationdate') ? dated : plain
    return new Response(`<srw:numberOfRecords>${found.length}</srw:numberOfRecords>${found.join('')}`)
  })
  return asked
}

afterEach(() => vi.unstubAllGlobals())

const helvetius = person('Helvétius', 'Claude-Adrien')
const E1772 = notice('cb1772', "De l'esprit", 'd1772    ', 'Arkstée et Merkus', helvetius)
const E1769 = notice('cb1769', "De l'Esprit. [Par C.-A. Helvétius.]", 'd1769    ', 'Durand', helvetius)

describe('livres anciens sur photo : bonne édition', () => {
  it('l’année lue passe avant le titre identique d’une autre édition', async () => {
    bases([E1772, E1769], [E1769])
    const item = await resolveSeenItem({ title: "De l'esprit", year: 1769, publisher: 'Durand', confidence: 'haute' }, 'livre')
    expect(item.chosen?.draft).toMatchObject({ title: "De l'Esprit", year: 1769, label: 'Durand', artist: 'Claude-Adrien Helvétius' })
    expect(item.candidates).toHaveLength(2)
    expect(draftForPhotoItem(item, 'livre').status).toBe('identifie')
  })

  it('même année chez deux libraires : celui de la page de titre, avec l’année lue', async () => {
    const besse = person('Besse', 'Pierre de')
    const title = 'Concordantiae bibliorum utriusque Testamenti generales. Opus'
    const both = [
      notice('cbchev', title, 'd1611    ', 'e typogr. P. Chevalier', besse),
      notice('cbfosse', title, 'g16101611', 'apud N. Du Fossé, excudebat P. Chevalier', besse),
    ]
    // Titre recopié lettre à lettre : rien au 1er essai, trouvé avec l'écriture d'aujourd'hui.
    bases(both, both, (q) => q.includes('UTRIUSQUE'))
    const item = await resolveSeenItem(
      { title: 'Concordantiæ BIBLIORVM VTRIVSQVE Testamenti generales', year: 1611, publisher: 'Nicolaum du Fossé', confidence: 'haute' },
      'livre',
    )
    expect(item.chosen?.key).toContain('cbfosse')
    expect(item.chosen?.draft).toMatchObject({ year: 1611, artist: 'Pierre de Besse' })
    expect(otherEdition(item)).toBe(false)
  })

  it('libraire inconnu de la BnF, ou autre année : fiche « à vérifier », tome gardé', async () => {
    const pontas = person('Pontas', 'Jean')
    const y1741 = notice('cbsaug', 'Dictionnaire de cas de conscience, ou Décisions', 'd1741    ', 'Saugrain', pontas)
    const y1847 = notice('cb1847', 'Dictionnaire des cas de conscience', 'd1847    ', '', pontas)
    const seen = {
      title: 'Dictionnaire de cas de conscience',
      creator: 'Jean Pontas',
      year: 1741,
      publisher: 'Simon Langlois',
      volume: 2,
      confidence: 'haute' as const,
    }
    bases([y1847, y1741], [y1741])
    const item = await resolveSeenItem(seen, 'livre')
    expect(item.chosen?.draft.year).toBe(1741)
    const draft = draftForPhotoItem(item, 'livre')
    expect(draft).toMatchObject({ status: 'a_verifier', volume: 2 })
    expect(draft.confidenceReasons).toContain('Édition à vérifier')
    bases([y1847], [])
    expect(otherEdition(await resolveSeenItem(seen, 'livre'))).toBe(true)
  })

  it('titre lu en entier : l’édition de l’année, même écrite autrement, avant celle de 1847', async () => {
    const pontas = person('Pontas', 'Jean')
    const end = 'des plus considérables difficultés touchant la morale'
    const y1847 = notice(
      'cb1847',
      `Dictionnaire de cas de conscience, ou Décisions, par ordre alphabétique, ${end} et la discipline ecclésiastique`,
      'd1847    ',
      'Migne',
      pontas,
    )
    const y1741 = notice(
      'cb1741',
      `Dictionnaire des cas de conscience ou décisions ${end} & la discipline ecclésiastique : tirées de l'Ecriture, des conciles, des Peres`,
      'd1741    ',
      '',
      pontas,
    )
    const saugrain = notice('cbsaug', 'Dictionnaire de cas de conscience, ou Décisions', 'd1741    ', 'Saugrain', pontas)
    const abrege = notice('cbabr', 'Abrégé du Dictionnaire des cas de conscience de M. Pontas', 'd1741    ', 'Boubers', pontas)
    const asked = bases([y1847, y1741], [abrege, saugrain, y1741])
    const item = await resolveSeenItem(
      {
        title: `Dictionnaire de cas de conscience, ou Décisions ${end} et la discipline ecclésiastique`,
        creator: 'Jean Pontas',
        year: 1741,
        publisher: 'Simon Langlois',
        confidence: 'haute',
      },
      'livre',
    )
    // Notice sans libraire : possible ; Saugrain : sûrement une autre édition.
    expect(item.candidates.map((c) => c.key.slice(-6))).toEqual(['cb1741', 'cbsaug', 'cb1847', '/cbabr'])
    expect(item.chosen?.draft.year).toBe(1741)
    expect(item.chosen?.key).toContain('cb1741')
    expect(otherEdition(item)).toBe(true)
    // L'année est cherchée avec le titre court.
    expect(asked.find((q) => q.includes('publicationdate'))).toContain('"Dictionnaire de cas de conscience"')
  })

  it('sans année lue : une seule question à la BnF, comme avant', async () => {
    const asked = bases([E1772], [])
    const item = await resolveSeenItem({ title: "De l'esprit", publisher: 'Durand', confidence: 'haute' }, 'livre')
    expect(asked).toHaveLength(1)
    expect(otherEdition(item)).toBe(false)
  })

  it('titre seulement ressemblant et autre éditeur : « à vérifier »', async () => {
    bases([notice('cbobre', 'Hérédité et évolution des êtres vivants', 'd1952    ', 'Hachette', person('Obré', 'Albert'))], [])
    const item = await resolveSeenItem(
      { title: 'Évolution des êtres vivants', publisher: 'Schleicher Frères', confidence: 'haute' },
      'livre',
    )
    expect(draftForPhotoItem(item, 'livre').status).toBe('a_verifier')
  })

  it('note du catalogue sur l’auteur : retirée du titre seulement si l’auteur est connu', () => {
    expect(withoutAuthorNote("De l'Esprit. [Par C.-A. Helvétius.]")).toBe("De l'Esprit")
    expect(withoutAuthorNote('Esprit de Marivaux... [Par L. Lesbros.] ')).toBe('Esprit de Marivaux')
    // Un autre crochet fait partie du titre.
    expect(withoutAuthorNote('Dictionnaire. Tome premier [-troisième]')).toBe('Dictionnaire. Tome premier [-troisième]')
    expect(withoutAuthorNote('[Rec]')).toBe('[Rec]')
    const [record] = parseSru(notice('cbanon', 'Essai. [Par un inconnu.]', 'd1769    ', 'Durand', '')).records
    expect(bookDraftFromBnf(record).title).toBe('Essai. [Par un inconnu.]')
  })

  it('auteur qui est une institution', async () => {
    const ministry = field('710', sub('a', 'France'), sub('b', 'Ministère des affaires étrangères'), sub('4', '070'))
    bases([notice('cbjaune', 'Le Livre jaune français', 'd1939    ', 'Impr. nationale', ministry)], [])
    const item = await resolveSeenItem({ title: 'Le Livre jaune français', confidence: 'haute' }, 'livre')
    expect(item.chosen?.draft.artist).toBe('Ministère des affaires étrangères')
  })
})
