import { describe, expect, it } from 'vitest'
import { findSerials } from './consoleSerials'
import { checkSerials, isNotTitle, ocrVariants, titlesFromSpines } from './ocrItems'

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
  // Rangée PS1 japonaise
  'CHRONO CROSS',
  'TOBAL No.1',
  'Xenogears',
  'FINAL FANTASY VII',
  'STAR OCEAN THE SECOND STORY',
  // Pile PS3 couchée
  'The Glder Serolls IV',
  'OBLIVION',
  'RAYMAN® ORIGINS',
  'PSB. STAR OCEAN® THE LAST HOPE®: INTERNATIONAL',
  "PS3 FIST OF THE NORTH STAR:ENP'S RAGE",
  'FIFA 3',
  'PS3. RED DEAD REDENPTIDN',
  '2S3. ZONE OF THE ENDERS',
  // Pile PS3 couchée à l'envers
  'HD Remaster',
  'PS3. FINAL FANTASY. X/X-2',
  'FINAL EANTAST X2',
  'IGHTNING RTUBNS',
  'AREALM REBORN.',
  'PERSONAs',
  'RESONANCEAFATE',
  'Ratchet & Clank: A Crack in Time',
  'TOMB',
  'Gran Turismo. 5',
  'BAYONETTA"',
  'gRand thert autoY',
  '0ZHeavenly Sword',
  'PSB. DEAD SPACE,I59IER',
  'COAHERNE',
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
  // Rangée PS1 japonaise : codes produit, mentions, japonais lu en lettres
  'Playstation',
  'SLPS 02364-5',
  'SCPS 18002',
  'Play5tat',
  'SOUARESOFT SLPS 00400~~1',
  'Plavstation',
  '2 DISCs',
  '3 DISCS',
  'PlayStation AK',
  'SLPS 011601',
  'SOUARESOFT',
  'SLPS 00700--2',
  '(SLPM 86105-7)',
  'PlayStation K--) PR2KL-5-',
  'SLPM 861057',
  // Rangée PS2 couchée (mentions)
  'NTSC J',
  'NTSC',
  'namco',
  'PlayOnline',
  'PlayStation.2',
  'PAL',
  // Pile PS3 couchée
  'PS3.',
  'PB.',
  'PS3',
  'VTO58',
  '01386/E',
  'BLES',
  'D680',
  'PlayStationa',
  'Move',
  'A',
  'SPORTS',
  'Network',
  'Notwork',
  '1109683',
  'BLUS',
  'Staion-',
  // Pile PS3 couchée à l'envers
  'EA',
  'PSB',
  'sO0',
  'osIN',
  'LO0ZL',
  'ontis',
  'NomoN.',
  '9z910',
  'RAR',
  '783',
  'O1880',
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

  it('lit les codes produit de la rangée PS1 japonaise', () => {
    const read = [
      'SLPS 02364-5',
      'SCPS 18002',
      'SLPS 01750',
      'SOUARESOFT SLPS 00400~~1',
      'SCPS 10020',
      'SLPS 011601',
      'SLPS 00700--2',
      '(SLPM 86105-7)',
      'SLPM 861057',
    ]
    expect(
      findSerials(read.map((text, i) => ({ text, box: { left: i * 100, top: 0, right: i * 100 + 40, bottom: 300 } }))).map((s) => s.code),
    ).toEqual([
      'SLPS02364',
      'SCPS18002',
      'SLPS01750',
      'SLPS00400',
      'SCPS10020',
      'SLPS01160',
      'SLPS00700',
      'SLPM86105',
      // Deux boîtes de Star Ocean (anglaise et japonaise) : deux exemplaires.
      'SLPM86105',
    ])
  })

  it('ne mélange pas une tranche couchée et une tranche debout voisine', () => {
    const lines = [
      { text: 'Gran Turismo. 5', block: 0, pass: 0, box: { left: 760, top: 1310, right: 1110, bottom: 1360 } },
      { text: 'RED DEAD REDEN TIDN', block: 1, pass: 0, box: { left: 1450, top: 1270, right: 1510, bottom: 1800 } },
      { text: 'FIFA B', block: 2, pass: 0, box: { left: 1560, top: 1440, right: 1620, bottom: 1640 } },
    ]
    expect(titlesFromSpines(lines)).toEqual(['Gran Turismo. 5', 'RED DEAD REDEN TIDN', 'FIFA B'])
  })

  it('retire le logo PS3 collé au titre', () => {
    const lines = ['2S3. ZONE OF THE ENDERS', 'PSB. STAR OCEAN® THE LAST HOPE®: INTERNATIONAL', 'PS3. RED DEAD REDENPTIDN'].map(
      (text, block) => ({ text, block }),
    )
    expect(titlesFromSpines(lines)).toEqual(['ZONE OF THE ENDERS', 'STAR OCEAN THE LAST HOPE: INTERNATIONAL', 'RED DEAD REDENPTIDN'])
  })

  it('corrige un code mal lu avec le titre de sa tranche (BLUS 30504 lu 30604)', () => {
    const base: Record<string, [string, 'ps3']> = {
      BLUS30604: ['NASCAR 2011: The Game', 'ps3'],
      BLUS30504: ["Fist of the North Star: Ken's Rage", 'ps3'],
      BLES01676: ['FIFA 13', 'ps3'],
    }
    const lookup = (c: string) => (base[c] ? { title: base[c][0], platform: base[c][1] } : undefined)
    const band = (top: number) => ({ left: 300, top, right: 1900, bottom: top + 60 })
    const titles = [
      { title: "FIST OF THE NORTH STAR:ENP'S RAGE", box: band(940) },
      { title: 'FIFA 3', box: band(1110) },
    ]
    const read = [
      {
        code: 'BLUS30604',
        box: { left: 1950, top: 935, right: 2010, bottom: 1010 },
        title: 'NASCAR 2011: The Game',
        platform: 'ps3' as const,
      },
      { code: 'BLES01676', box: { left: 1950, top: 1105, right: 2010, bottom: 1180 }, title: 'FIFA 13', platform: 'ps3' as const },
    ]
    expect(checkSerials(titles, read, lookup).map((s) => s.title)).toEqual(["Fist of the North Star: Ken's Rage", 'FIFA 13'])
  })

  it('propose les bonnes variantes de lecture', () => {
    expect(ocrVariants('FINAL FANTASY XI THE ZODIAC AGE', 'FINAL FANTASY XI THE ZODIAC AGE')).toContain('FINAL FANTASY XII THE ZODIAC AGE')
    expect(ocrVariants('STAR 0CEAN THE SECOND STORY RH', 'STAR OCEAN THE SECOND STORY RH')).toContain('STAR OCEAN THE SECOND STORY R')
    expect(ocrVariants('ARMST™', 'ARMST')).toContain('ARMS')
    expect(ocrVariants('Super Mario Odyssey', 'Super Mario Odyssey')).toEqual([])
    expect(ocrVariants('0ZHeavenly Sword', 'OZHeavenly Sword')).toContain('Heavenly Sword')
  })
})
