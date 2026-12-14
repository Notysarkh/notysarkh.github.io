import { describe, expect, it } from 'vitest'
import { isNotTitle, ocrVariants, titlesFromSpines } from './ocrItems'

// Corpus de non-régression : les lignes réellement lues par ML Kit sur les photos de test (13-14/12/2026),
// avec le verdict attendu (true = c'est un titre). Chaque nouvelle photo de test s'ajoute ici : une règle qui
// corrige un cas ne doit casser aucun des précédents.

const KEEP: string[] = [
  // Pile Switch couchée + jeu PS5 à l'envers
  'JUST DANCE® 2019',
  'CRASH BANDICOOTN.SANE TRILOGY',
  'Pokémon": Let\'s Go, Eevee!',
  'Outer Wilds: Archaeologist Edition',
  'STAR 0CEAN® THE SECOND STORY R™',
  'Mario Kart" 8 Deluxe',
  'Mario + The Lapins Crétins Kingdom Battle',
  '0CTOPATH TRAVELER',
  'Ring Fit Adventure',
  'Super Mario Odyssey',
  'ARMST™',
  'The Legend of ZeldaM: Breath of the Wild',
  'FINAL FANTASY VII REBIRTH',
  // Rangée Switch debout (dont titres japonais)
  'FINAL FANTASY XII THE',
  'ZODIAC AGE',
  'STAR 0CEAN THE SECOND STORY RH',
  'Xenoblade Chronicles" 3',
  'Xenoblade Chroniclesi: Definitive Edition',
  'Eiyuden Chronicle: Hundred Heroes',
  'DRAGON QUEST" III HD-2D REMAKE',
  'DRAGON QUEST VII REIMAGINED',
  'Édition ultime',
  'DRAGON QUEST® XI S: Les Combattants de la destinée"',
  'Kirby\'s Return to Dream Land" Deluxe',
  'CHILDREN OF MORTA',
  // Pile PS2
  'PlayStation 2 Freedom Fighters',
  'PlayStatlon. Theme Park World',
  'SLation e Disney·Pixar Cars',
  'S Medal of Honor Rising Sun',
  'Midnight Club I',
  'Paystation2Prince of Persia the Sands ot Time',
  'PMaystation2 Final Fantasy. X-2',
]

const DROP: string[] = [
  'O8668',
  'PPSA',
  'PPSA o8668',
  '08668',
  'SSe',
  'SS',
  'D',
  'D D',
  'NOA',
  'The Pokémon Company',
  'Nintendo',
  'Nintendo)',
  'Ninterndo)',
  'Gintendo)',
  'SQUARE ENIX',
  'SQUARE ENI',
  'SQUARE ENIX.',
  'SOUARE ENIX.',
  'SQARE ENIX.',
  'SQUARG ENIX',
  'KONAMI',
  'CERO',
  'GERO',
  'RLO15-J1',
  'RLO15-J1|',
  'SE5GAMES',
  '5O5GAMES',
  'DaRN DNNNUNN',
  'aystatio',
  'PlayStation.2',
  'PS5',
]

describe('corpus des photos de test', () => {
  it.each(KEEP)('garde « %s »', (line) => expect(isNotTitle(line)).toBe(false))
  it.each(DROP)('écarte « %s »', (line) => expect(isNotTitle(line)).toBe(true))

  it('écarte un logo inconnu répété sur plusieurs tranches, garde les titres numérotés', () => {
    const lines = ['Atlus West', 'Persona 5 Royal', 'Atlus West', 'Persona 4 Golden', 'Atlvs West', 'Persona 3 Reload'].map(
      (text, block) => ({
        text,
        block,
      }),
    )
    expect(titlesFromSpines(lines)).toEqual(['Persona 5 Royal', 'Persona 4 Golden', 'Persona 3 Reload'])
  })

  it('propose les bonnes variantes de lecture', () => {
    expect(ocrVariants('FINAL FANTASY XI THE ZODIAC AGE', 'FINAL FANTASY XI THE ZODIAC AGE')).toContain('FINAL FANTASY XII THE ZODIAC AGE')
    expect(ocrVariants('STAR 0CEAN THE SECOND STORY RH', 'STAR OCEAN THE SECOND STORY RH')).toContain('STAR OCEAN THE SECOND STORY R')
    expect(ocrVariants('ARMST™', 'ARMST')).toContain('ARMS')
    expect(ocrVariants('Super Mario Odyssey', 'Super Mario Odyssey')).toEqual([])
  })
})
