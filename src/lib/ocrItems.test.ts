import { describe, expect, it } from 'vitest'
import { titleFromCover, titlesFromSpines } from './ocrItems'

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
      '0CTOPATH TRAVELER',
      'Mario + The Lapins Crétins Kingdom Battle',
      'Mario Kart 8 Deluxe',
      'STAR 0CEAN THE SECOND STORY R',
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

describe('titleFromCover', () => {
  it('garde le titre, sans console ni mentions légales', () => {
    const lines = ['SWITCH ID0', 'Xenoblade', 'Chronicles', 'Definitive Edition', '12', 'www.pegi.info'].map((text) => ({ text }))
    expect(titleFromCover(lines)).toBe('Xenoblade Chronicles Definitive Edition')
  })
})
