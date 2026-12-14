import { describe, expect, it } from 'vitest'
import { cleanOcrTitle, platformFromSerial, spinePlatforms, spineTitles, titleFromCover, titlesFromSpines } from './ocrItems'

// Lecture sans clé : lignes lues par ML Kit sur de vraies photos (rangée de jeux Switch, couverture), 13/12/2026.

describe('titlesFromSpines', () => {
  it('écarte les éditeurs mal lus et recolle les titres coupés', () => {
    const lines = [
      { text: 'Nintendo)', block: 0 },
      { text: 'The Legend of Zelda": Breath of', block: 1 },
      { text: 'the Wild', block: 1 },
      { text: 'ARMS', block: 2 },
      { text: 'intendo)', block: 3 },
      { text: 'Super Mario Odyssey', block: 4 },
      { text: 'Ninterndo)', block: 5 },
      { text: 'Ring Fit Adventure"', block: 6 },
      { text: 'Gintendo)', block: 7 },
      { text: '0CTOPATH TRAVELER"™', block: 8 },
      { text: 'Mario + The Lapins Crétins Kingdom Battle', block: 9 },
      { text: 'Mario Kart" 8 Deluxe', block: 10 },
      { text: 'STAR 0CEAN THE SECOND STORY R', block: 11 },
      { text: 'Outer Wilds: Archaeologist Edition', block: 12 },
      { text: 'SQUARE ENIX', block: 13 },
      { text: 'Pokémon" Let\'s Go, Eevee!', block: 14 },
      { text: 'The Polkémon Company Cinternd)', block: 15 },
      { text: 'CRASH BANDICOOTN.SANE TRILOGY', block: 16 },
      { text: 'JUST DANCE 2019', block: 17 },
      { text: 'The Pokémon Company aintendo )', block: 18 },
      { text: 'SQUARG ENIX', block: 19 },
      { text: 'lintendo)', block: 20 },
      // Même titre relu dans l'autre sens.
      { text: 'The Legend of Zelda": Breath of the Wild', block: 21 },
    ]
    expect(titlesFromSpines(lines)).toEqual([
      'The Legend of Zelda: Breath of the Wild',
      'ARMS',
      'Super Mario Odyssey',
      'Ring Fit Adventure',
      'OCTOPATH TRAVELER',
      'Mario + The Lapins Crétins Kingdom Battle',
      'Mario Kart 8 Deluxe',
      'STAR OCEAN THE SECOND STORY R',
      'Outer Wilds: Archaeologist Edition',
      "Pokémon Let's Go, Eevee!",
      'CRASH BANDICOOTN.SANE TRILOGY',
      'JUST DANCE 2019',
    ])
  })

  it('ne recolle pas deux tranches voisines', () => {
    expect(
      titlesFromSpines([
        { text: 'Metroid Prime', block: 1 },
        { text: 'Final Fantasy X', block: 1 },
      ]),
    ).toEqual(['Metroid Prime', 'Final Fantasy X'])
  })
})

describe('pile couchée (photo du 14/12/2026)', () => {
  it('écarte les numéros de produit et les fragments lus de travers', () => {
    const lines = [
      { text: 'PPSA', block: 0, pass: 0 },
      { text: 'SSe', block: 1, pass: 0 },
      { text: 'PPSA o8668', block: 2, pass: 1 },
      { text: 'o8668', block: 6, pass: 1 },
      { text: 'wwrn', block: 3, pass: 1 },
      { text: 'Crash Bandicoot N. Sane Trilogy', block: 4, pass: 2 },
      { text: 'ASTRO BOT', block: 5, pass: 3 },
    ]
    expect(titlesFromSpines(lines)).toEqual(['Crash Bandicoot N. Sane Trilogy', 'ASTRO BOT'])
  })

  it('garde le sens de lecture de chaque titre et fusionne les relectures', () => {
    expect(
      spineTitles([
        { text: 'Super Mario Odyssey', block: 0, pass: 2 },
        { text: 'ASTRO BOT', block: 1, pass: 3 },
        { text: 'Super Mari0 Odysey', block: 2, pass: 0 },
      ]),
    ).toEqual([
      { title: 'Super Mario Odyssey', pass: 2, top: undefined, bottom: undefined },
      { title: 'ASTRO BOT', pass: 3, top: undefined, bottom: undefined },
    ])
  })

  it('cherche la console tranche par tranche : le jeu PS5 du dessus ne change pas les jeux Switch', () => {
    const lines = [
      // Le jeu PS5 posé à l'envers (lu tourné d'un demi-tour) : son logo est sur sa tranche.
      { text: 'PS5', block: 0, pass: 3, top: 10, bottom: 40 },
      { text: 'Crash Bandicoot N. Sane Trilogy', block: 1, pass: 3, top: 12, bottom: 38 },
      // Les jeux Switch, lus droits : rien sur la console dans leur bande.
      { text: 'Super Mario Odyssey', block: 2, pass: 2, top: 50, bottom: 80 },
      { text: 'ARMS', block: 3, pass: 2, top: 90, bottom: 120 },
      // Un « PS5 » lu dans un autre sens, à la même hauteur : ce n'est pas la même tranche.
      { text: 'PS5', block: 4, pass: 1, top: 50, bottom: 80 },
    ]
    const titles = spineTitles(lines)
    expect(titles.map((t) => t.title)).toEqual(['Crash Bandicoot N. Sane Trilogy', 'Super Mario Odyssey', 'ARMS'])
    expect(spinePlatforms(lines, titles, 'switch')).toEqual(['ps5', 'switch', 'switch'])
    expect(spinePlatforms(lines, titles)).toEqual(['ps5', undefined, undefined])
  })

  it('reconnaît la console d’après le numéro de produit', () => {
    expect(platformFromSerial('PPSA o8668')).toBe('ps5')
    expect(platformFromSerial('CUSA 01234')).toBe('ps4')
    expect(platformFromSerial('Super Mario')).toBeUndefined()
  })

  it('remplace un 0 collé à des lettres par un O, sans toucher aux nombres', () => {
    expect(cleanOcrTitle('0CTOPATH TRAVELER')).toBe('OCTOPATH TRAVELER')
    expect(cleanOcrTitle('Star 0cean')).toBe('Star Ocean')
    expect(cleanOcrTitle('JUST DANCE 2019')).toBe('JUST DANCE 2019')
    expect(cleanOcrTitle('FIFA 20')).toBe('FIFA 20')
  })
})

describe('titleFromCover', () => {
  it('garde le titre, sans console ni mentions légales', () => {
    const lines = ['SWITCH ID0', 'Xenoblade', 'Chronicles', 'Definitive Edition', '12', 'www.pegi.info'].map((text) => ({ text }))
    expect(titleFromCover(lines)).toBe('Xenoblade Chronicles Definitive Edition')
  })
})
