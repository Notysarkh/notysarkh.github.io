import { describe, expect, it } from 'vitest'
import {
  cjkTitles,
  cleanOcrTitle,
  consolePrefix,
  lineConsole,
  isRedSpine,
  platformFromSerial,
  spinePlatforms,
  spineTitles,
  tmMisread,
  titleFromCover,
  titlesFromSpines,
} from './ocrItems'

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
      'CRASH BANDICOOT N.SANE TRILOGY',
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
      { title: 'Super Mario Odyssey', pass: 2, box: undefined },
      { title: 'ASTRO BOT', pass: 3, box: undefined, retry: 'ASTR BOT' },
    ])
  })

  it('cherche la console tranche par tranche, sur la photo d’origine (pile du 14/12/2026)', () => {
    // Cadres sur la photo : le jeu PS5 en haut (bande y 170-360), lu à 90° ; son numéro PPSA lu à 0°.
    const lines = [
      { text: 'O8668', block: 0, pass: 0, box: { left: 200, top: 210, right: 230, bottom: 290 } },
      { text: 'PPSA', block: 1, pass: 0, box: { left: 240, top: 215, right: 270, bottom: 275 } },
      { text: 'JUST DANCE 2019', block: 2, pass: 0, box: { left: 680, top: 350, right: 980, bottom: 400 } },
      { text: 'ARMST™', block: 3, pass: 0, box: { left: 800, top: 1300, right: 920, bottom: 1340 } },
      { text: 'FINAL FANTASY VII REBIRTH', block: 4, pass: 1, box: { left: 490, top: 240, right: 1140, bottom: 300 } },
    ]
    const titles = spineTitles(lines)
    expect(titles.map((t) => t.title)).toEqual(['JUST DANCE 2019', 'ARMST', 'FINAL FANTASY VII REBIRTH'])
    expect(titles[1].retry).toBe('ARMS')
    expect(spinePlatforms(lines, titles, 'switch')).toEqual(['switch', 'switch', 'ps5'])
    expect(spinePlatforms(lines, titles)).toEqual([undefined, undefined, 'ps5'])
    // Sans console choisie : la tranche rouge ou le logo Nintendo suffit.
    titles[0].red = true
    const withLogo = [...lines, { text: 'Nintendo)', block: 9, pass: 0, box: { left: 1400, top: 1310, right: 1540, bottom: 1345 } }]
    expect(spinePlatforms(withLogo, titles)).toEqual(['switch', 'switch', 'ps5'])
  })

  it('reconnaît une tranche rouge (Switch)', () => {
    const px = (r: number, g: number, b: number, n: number) => Array.from({ length: n }, () => [r, g, b, 255]).flat()
    // Rouge Switch avec du texte blanc.
    expect(isRedSpine([...px(220, 40, 40, 70), ...px(250, 250, 250, 30)])).toBe(true)
    // Blanc et bleu (PS5), bois.
    expect(isRedSpine([...px(240, 240, 240, 70), ...px(20, 60, 160, 30)])).toBe(false)
    expect(isRedSpine(px(160, 100, 50, 100))).toBe(false)
  })

  it('relit le ™ pris pour une lettre', () => {
    expect(tmMisread('ARMST™')).toBe('ARMS')
    expect(tmMisread('The Legend of ZeldaM: Breath of the Wild')).toBe('The Legend of Zelda: Breath of the Wild')
    expect(tmMisread('Super Mario Odyssey™')).toBe('Super Mario Odyssey™')
    expect(tmMisread('Xenoblade Chroniclesi: Definitive Edition')).toBe('Xenoblade Chronicles: Definitive Edition')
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
    expect(cleanOcrTitle('CRASH BANDICOOTN.SANE TRILOGY')).toBe('CRASH BANDICOOT N.SANE TRILOGY')
  })
})

describe('pile PS2 (photo du 14/12/2026) : console collée au titre', () => {
  const read = [
    'PlayStation2 Sphinx and the Cursed Mummy',
    'PlayStation 2 Freedom Fighters',
    'Playśtation.2 Rune Viking Warlord',
    'PlayStatlon. Theme Park World',
    'PlayStation.? Devil May Cry',
    'Playstation 2 Hamster HeroesTM',
    'PayStation:2 Harry Potter" wK Zwerkbal',
    'Paystation2 Hitman 2:Silent Assassin',
    'SLation e Disney·Pixar Cars',
    'Play5tation.2 Guitar Hero',
    'aystatio',
    "Paystotlon2 Tom Clancy's Ghost Recon",
    'Playstacion2Tekken 4',
    'PMaystation2 Final Fantasy. X-2',
    'Midnight Club I',
  ]
  const lines = read.map((text, block) => ({ text, block, pass: 0 }))

  it('retire la console du titre, même mal lue', () => {
    expect(titlesFromSpines(lines)).toEqual([
      'Sphinx and the Cursed Mummy',
      'Freedom Fighters',
      'Rune Viking Warlord',
      'Theme Park World',
      'Devil May Cry',
      'Hamster Heroes',
      'Harry Potter wK Zwerkbal',
      'Hitman 2:Silent Assassin',
      'Disney·Pixar Cars',
      'Guitar Hero',
      "Tom Clancy's Ghost Recon",
      'Tekken 4',
      'Final Fantasy. X-2',
      'Midnight Club I',
    ])
  })

  it('donne PS2, et PS2 aussi quand le numéro est illisible (la console la plus lue)', () => {
    const titles = spineTitles(lines)
    const platforms = spinePlatforms(lines, titles)
    expect(platforms.slice(0, 13)).toEqual(Array(13).fill('ps2'))
    // Rien d'écrit devant : pas de console devinée.
    expect(platforms[13]).toBeUndefined()
  })

  it('ne prend pas un vrai titre pour la console', () => {
    expect(consolePrefix('Space Station Silicon Valley')).toBeUndefined()
    expect(consolePrefix('Nation Red')).toBeUndefined()
    expect(consolePrefix('Population: One')).toBeUndefined()
    // « PlayStation.2 » seul n'est pas la PS1.
    expect(lineConsole('PlayStation.2')).toBe('ps2')
    expect(lineConsole('PlayStatlon.')).toBeUndefined()
  })
})

describe('rangée Switch debout (photo du 14/12/2026)', () => {
  // Tranches verticales : cadres sur la photo d'origine, une tranche = une bande verticale.
  const at = (left: number, top: number, bottom: number) => ({ left, top, right: left + 50, bottom })
  const lines = [
    { text: 'FINAL FANTASY XI THE ZODIAC AGE', block: 0, pass: 0, box: at(120, 680, 1360) },
    { text: 'SQUARE ENIX', block: 1, pass: 0, box: at(120, 1600, 1850) },
    { text: 'CERO', block: 2, pass: 0, box: at(450, 1640, 1680) },
    { text: 'RLO15-J1|', block: 3, pass: 0, box: at(670, 1620, 1650) },
    { text: 'GERO', block: 4, pass: 0, box: at(670, 1640, 1680) },
    { text: 'Eiyuden Chronicle: Hundred', block: 5, pass: 0, box: at(780, 700, 1150) },
    { text: 'Heroes', block: 6, pass: 0, box: at(782, 1160, 1300) },
    { text: 'SE5GAMES', block: 7, pass: 0, box: at(780, 1640, 1820) },
    { text: 'DRAGON QUEST VII', block: 8, pass: 0, box: at(1100, 700, 1000) },
    { text: 'REIMAGINED', block: 9, pass: 0, box: at(1100, 1010, 1290) },
    { text: 'Édition ultime', block: 10, pass: 0, box: at(1215, 1050, 1110) },
    { text: 'DRAGON QUESTO XI S: Les Combattants de la destinée"m', block: 11, pass: 0, box: at(1190, 540, 1460) },
    { text: 'STAR 0CEANO THE SECOND STORY R™', block: 12, pass: 0, box: at(230, 670, 1380) },
    { text: 'DaRN DNNNUNN', block: 13, pass: 1 },
  ]

  it('écarte CERO, codes produit, éditeurs et charabia ; recolle les lignes d’une même tranche', () => {
    expect(titlesFromSpines(lines)).toEqual([
      'FINAL FANTASY XI THE ZODIAC AGE',
      'Eiyuden Chronicle: Hundred Heroes',
      'DRAGON QUEST VII REIMAGINED',
      'DRAGON QUESTO XI S: Les Combattants de la destinée Édition ultime',
      'STAR OCEANO THE SECOND STORY R',
    ])
  })

  it('cherche aussi sans le ® lu « O »', () => {
    const titles = spineTitles(lines)
    expect(titles[4].retry).toBe('STAR OCEAN THE SECOND STORY R')
    expect(titles[3].retry).toBe('DRAGON QUEST XI S: Les Combattants de la destinée Édition ultime')
  })

  it('garde les titres japonais, recollés par tranche', () => {
    const ja = [
      { text: 'ゼノブレイドクロス', block: 0, pass: 4, script: 'ja' as const, box: at(450, 300, 900) },
      { text: 'ディフィニティブエディション', block: 1, pass: 4, script: 'ja' as const, box: at(455, 320, 1250) },
      { text: '幻想水滸伝 I&II HDリマスター', block: 2, pass: 4, script: 'ja' as const, box: at(670, 380, 1100) },
      { text: 'C', block: 3, pass: 4, script: 'ja' as const },
    ]
    ja.push({ text: 'ーゼノブレ', block: 4, pass: 4, script: 'ja' as const, box: at(1500, 300, 500) })
    expect(cjkTitles(ja).map((t) => t.title)).toEqual([
      'ゼノブレイドクロス ディフィニティブエディション',
      '幻想水滸伝 I&II HDリマスター',
      'ゼノブレ',
    ])
  })
})

describe('titleFromCover', () => {
  it('garde le titre, sans console ni mentions légales', () => {
    const lines = ['SWITCH ID0', 'Xenoblade', 'Chronicles', 'Definitive Edition', '12', 'www.pegi.info'].map((text) => ({ text }))
    expect(titleFromCover(lines)).toBe('Xenoblade Chronicles Definitive Edition')
  })
})
