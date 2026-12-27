import { describe, expect, it } from 'vitest'
import {
  editionDoubt,
  modernSpelling,
  parseEdition,
  plainLetters,
  publisherMatch,
  publisherRank,
  romanYear,
  sameOpening,
  shortTitle,
} from './oldBooks'

describe('livres anciens : édition lue sur la page de titre', () => {
  it('dates en chiffres romains, avec points et formes anciennes', () => {
    expect(romanYear('M. DCC. LXIX.')).toBe(1769)
    expect(romanYear('M.DC.XI')).toBe(1611)
    expect(romanYear('M. DCC. XLI.')).toBe(1741)
    expect(romanYear('MDCCCCXXXIX')).toBe(1939)
    expect(romanYear('MIX')).toBeUndefined()
    expect(romanYear('Durand')).toBeUndefined()
  })

  it('réponse de Claude : année et éditeur, sans les champs vides', () => {
    expect(parseEdition('annee=1769 ; editeur=Durand')).toEqual({ year: 1769, publisher: 'Durand' })
    expect(parseEdition('année = M. DC. XI.')).toEqual({ year: 1611 })
    expect(parseEdition('annee=1938-1939 ; editeur=Imprimerie nationale')).toEqual({ publisher: 'Imprimerie nationale' })
    expect(parseEdition('')).toEqual({})
  })

  it('lettres d’autrefois', () => {
    expect(plainLetters('Concordantiæ de conſcience')).toBe('Concordantiae de conscience')
    expect(modernSpelling('Concordantiæ BIBLIORVM VTRIVSQVE')).toBe('Concordantiae BIBLIORUM UTRIUSQUE')
    expect(modernSpelling('OPVS DIVINVM')).toBe('OPUS DIVINUM')
    expect(modernSpelling('cas de confcience')).toBe('cas de conscience')
    // Un titre français courant ne bouge pas.
    expect(modernSpelling("Dans l'Asie des hommes bruns, voyage enfantin")).toBe("Dans l'Asie des hommes bruns, voyage enfantin")
  })

  it('éditeur : le nom compte, pas les mots du métier', () => {
    expect(publisherMatch('Chez Durand, Libraire', 'Durand')).toBe(1)
    expect(publisherMatch('Imprimerie nationale', 'Impr. nationale')).toBe(1)
    expect(publisherMatch('Nicolaum du Fossé', 'apud N. Du Fossé, excudebat P. Chevalier')).toBe(0.5)
    expect(publisherMatch('Simon Langlois', 'Saugrain')).toBe(0)
    expect(publisherMatch('Durand', undefined)).toBeUndefined()
  })

  it('éditeur, à année égale : le bon, puis la notice muette, puis un autre', () => {
    const rank = (found?: string) => publisherRank('Simon Langlois', found)
    expect([rank('chez S. Langlois'), rank(undefined), rank('Saugrain')].map(Math.sign)).toEqual([1, 0, -1])
    expect(publisherRank(undefined, 'Saugrain')).toBe(0)
  })

  it('même début de titre, aux mots de liaison et à l’orthographe près', () => {
    const read = 'Dictionnaire de cas de conscience, ou Décisions des plus considérables difficultés'
    expect(sameOpening(read, 'Dictionnaire des cas de conscience ou decisions des plus considerables difficultez touchant la morale')).toBe(
      true,
    )
    expect(sameOpening(read, 'Dictionnaire des cas de conscience')).toBe(true)
    expect(sameOpening(read, 'Abrégé du Dictionnaire des cas de conscience de M. Pontas, ou Décisions des plus considérables')).toBe(false)
    // Trop court pour conclure.
    expect(sameOpening("De l'esprit", 'Esprit de Marivaux')).toBe(false)
  })

  it('titre sans son sous-titre, s’il reste assez long', () => {
    expect(shortTitle('Dictionnaire de cas de conscience, ou Décisions des plus')).toBe('Dictionnaire de cas de conscience')
    expect(shortTitle("Candide, ou l'Optimisme")).toBe("Candide, ou l'Optimisme")
  })

  it('édition incertaine : autre année, ou autre libraire avant 1900', () => {
    expect(editionDoubt({ year: 1769, publisher: 'Durand' }, { year: 1769, label: 'Durand' })).toBe(false)
    expect(editionDoubt({ year: 1769, publisher: 'Durand' }, { year: 1772, label: 'Durand' })).toBe(true)
    expect(editionDoubt({ year: 1741, publisher: 'Simon Langlois' }, { year: 1741, label: 'Saugrain' })).toBe(true)
    expect(editionDoubt({ year: 1741, publisher: 'Simon Langlois' }, { year: 1741 })).toBe(true)
    // Livre récent : la marque lue (« Le Livre de Poche ») n'est pas toujours l'éditeur du catalogue.
    expect(editionDoubt({ year: 2008, publisher: 'Le Livre de Poche' }, { year: 2008, label: 'Librairie générale française' })).toBe(false)
    expect(editionDoubt({ publisher: 'Durand' }, { year: 1772 })).toBe(false)
  })
})
