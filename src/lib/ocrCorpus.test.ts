import { describe, expect, it } from 'vitest'
import { findSerials } from './consoleSerials'
import { checkSerials, cleanOcrTitle, consolePrefix, isNotTitle, mergeSerials, ocrVariants, titlesFromSpines } from './ocrItems'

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
  // Rangée PSP debout
  'PJP DISSIDIA° 012[duodecim]" FINAL FANTASY',
  'DISSIDIA FINAL FANTASY i',
  'FINAL FANTASY IV et LES ANNÉES SUIVANTES O',
  'FINAL FANTASYo IV TheComplete Collection',
  'PP CRISIS CORE. -FINAL FANTASY. VII- 91',
  'PP VALKYRIE PROFILE® LENNETH',
  'PJP Valkyria Chronicles" II',
  'PIP WipEout- Pure',
  'FINAL FANTASY. XX-2',
  'PS3. FINAL FANTASYo XIlI',
  'DRIV3R',
  'NBA 2K22',
  // Pile PS2 couchée (20 jeux)
  'PlayStation.2 Gran Turismoo 4',
  'Play5tation.2 Gran Turismoe3 A-spec',
  'PlayStation.2 Kessen II"',
  'PlayStation.2 Soulcalibur"I',
  'a PlayStation.2 Grand Theft Auto : Vice City',
  'ICOTM',
  'Shadow of the Colossus',
  // Pile PS2 couchée (21 jeux, ICO et Shadow of the Colossus debout)
  'Play5tation.2DiEp sosor KINGDOM HEARTS',
  'PlayS tation.2 Final Fantasy.X',
  'PlayStation.? DIRGE of CERBERUS -FINAL FANTASYO VI -!',
  'PlayS ta tion.2 Armored Core: Last Raven',
  'Armored Core:° Nexus',
  // Rangée PS3 debout (photo 8)
  'PSB. inFamous 2',
  'HDARKNESS II',
  "PSB CAL'DUTY WORD AT WAR",
  'Metal Gear Solid®4 :Guns of the Patriots',
  'SOUTH PARK" : LE BÂTON DE LA VÉRITÉM !',
  'TALES OF GRACESf',
  'PS3 Armored Core° V',
  'PSB3. ARMORED CORE: VERDICT DAY',
  'DARK SOULS',
  'PB. Knights Contract',
  'CALLDUTY WORLD AT WAR',
  // Rangée PS2 debout (photo 9)
  'õkami"',
  'AE PlayStation.2 Soulcalibur" ||',
  'PlayStation.2 Kengo": Master of Bushido',
  // Pile PS1 couchée à l'envers (photo 10)
  'THEME PARKTM WORLD',
  'GRAN TURISMO 2"',
  'STAR 0CEANTH THE SECOND STORY',
  'TENCHU" 2',
  'FINAL FANTASY, ORIGINS',
  'VAGRANT STORY"',
  'PlayStation FINAL FANTASY° VIL',
  'METAL GEAR SOLID',
  'Castlevania: Lords of Shadow',
  // Rangée PS1 japonaise debout (photo 11)
  'CHRONO CROSS',
  'TOBAL No.1',
  'Xenogears',
  'FINAL FANTASY VII',
  'STAR OCEAN THE SECOND STORY',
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
  // Rangée PSP debout
  'Essentials',
  'PSP',
  'DƏds-e',
  '890-R-IY-',
  'L916E2-22B1J23E',
  '"ER2229aRI',
  'Platinum',
  'T820',
  '007',
  'BLE',
  'CU66503',
  "MD'",
  'D01/P',
  'CES',
  // Pile PS2 couchée (20 jeux)
  '6Z909',
  'L9019',
  'B350021',
  '3 DISQUES',
  'o202',
  'T21652',
  'PA',
  '11',
  // Pile PS2 couchée (21 jeux)
  '2 DISCS',
  'sLES',
  'S3819',
  'SCES',
  '82003',
  // Rangée PS3 debout (photo 8)
  'PS3.',
  'PSB.',
  'PlayStation 3',
  'yStatior',
  'Netwark',
  'F59',
  'R) ES',
  'AIP',
  'PlayStavos',
  'rM',
  // Rangée PS2 debout (photo 9)
  'SGES',
  'Som',
  'Network',
  '9It4421',
  '00510/P',
  'SLE',
  // Pile PS1 couchée à l'envers (photo 10)
  'L6F09',
  '4 DISCS',
  '2 DISCs',
  'ges8829 SLES-02081',
  'S3TS',
  'ST1S',
  'SH1S',
  'SELLS',
  'RLES',
  'STOS10',
  '606rc01',
  'saton',
  'on02',
  'PNay Station',
  'PuYStatioh',
  'Playśtatlon',
  'r984500',
  // Rangée PS1 japonaise debout (photo 11)
  'Plav5tation',
  'SLPS 02364-5',
  'Play5tation HNRT',
  'SOURESOFT SLPs',
  '00400-~1',
  'PlayStation \\tAK',
  'SLPS 01160 ~1',
  'SOUARESOFT',
  '(SLPM 861057)',
  'PlayStation K-- PRSZKL-',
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

  it('garde deux boîtes du même jeu et deux jeux de la même série', () => {
    const band = (top: number) => ({ left: 640, top, right: 1150, bottom: top + 50 })
    const lines = [
      { text: 'PlayStation.2 DYNASTY WARRIORS 2"', block: 0, pass: 0, box: band(760) },
      { text: 'PlayStation.2 Dynasty Warriors" 5', block: 1, pass: 0, box: band(855) },
      { text: 'PlayStation.2 Kessen II"', block: 2, pass: 0, box: band(950) },
      { text: 'PlayStation.2 Kessen II', block: 3, pass: 0, box: band(1050) },
      { text: 'a PlayStation.2 Grand Theft Auto : Vice City', block: 4, pass: 0, box: band(1600) },
    ]
    expect(titlesFromSpines(lines)).toEqual([
      'DYNASTY WARRIORS 2',
      'Dynasty Warriors 5',
      'Kessen II',
      'Kessen II',
      'Grand Theft Auto: Vice City',
    ])
  })

  it('retire le logo PSP mal lu et le ® lu « o »', () => {
    const lines = ['PJP Valkyria Chronicles" II', 'PIP WipEout- Pure', 'PS3. FINAL FANTASYo XIlI', 'DISSIDIA FINAL FANTASY i'].map(
      (text, block) => ({ text, block }),
    )
    expect(titlesFromSpines(lines)).toEqual(['Valkyria Chronicles II', 'WipEout- Pure', 'FINAL FANTASY XIlI', 'DISSIDIA FINAL FANTASY'])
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

  it('retire « PlayStation » coupé par des espaces ou collé au titre', () => {
    const lines = [
      'Play5tation.2DiEp sosor KINGDOM HEARTS',
      'PlayS tation.2 Final Fantasy.X',
      'PlayStation.? DIRGE of CERBERUS -FINAL FANTASYO VI -!',
      'PlayS ta tion.2 Armored Core: Last Raven',
      '2 DISCS',
    ].map((text, block) => ({ text, block }))
    expect(titlesFromSpines(lines)).toEqual([
      'DiEp sosor KINGDOM HEARTS',
      'Final Fantasy X',
      'DIRGE of CERBERUS -FINAL FANTASYO VI',
      'Armored Core: Last Raven',
    ])
    expect(consolePrefix('PlayS ta tion.2 Armored Core: Last Raven')?.platform).toBe('ps2')
    expect(ocrVariants('DiEp sosor KINGDOM HEARTS', 'DiEp sosor KINGDOM HEARTS')).toContain('KINGDOM HEARTS')
  })

  it('associe un préfixe en minuscules et un numéro dont le 5 est lu « S »', () => {
    const lines = [
      { text: 'sLES', box: { left: 100, top: 100, right: 160, bottom: 130 } },
      { text: 'S3819', box: { left: 95, top: 135, right: 170, bottom: 165 } },
    ]
    expect(findSerials(lines).map((s) => s.code)).toEqual(['SLES53819'])
  })

  it('ne prend pas le numéro de la tranche voisine (rangée PS3 debout, codes sur deux lignes)', () => {
    // Codes lus couchés (tranches debout) : « BLES » puis le numéro à côté, sur la même tranche.
    const lines = [
      { text: 'BCES', box: { left: 160, top: 1440, right: 185, bottom: 1500 } },
      { text: '01143', box: { left: 188, top: 1435, right: 213, bottom: 1510 } },
      { text: 'BLES', box: { left: 290, top: 1440, right: 315, bottom: 1500 } },
      { text: '01388', box: { left: 318, top: 1435, right: 343, bottom: 1510 } },
    ]
    expect(findSerials(lines).map((s) => s.code)).toEqual(['BCES01143', 'BLES01388'])
    // Numéro manquant sur sa tranche : pas de code inventé avec le numéro voisin.
    expect(findSerials([lines[0], lines[3]]).map((s) => s.code)).toEqual([])
  })

  it('rangée PS3 : logo PS3 mal lu, ® collé, Armored Core 4 et V gardés tous les deux', () => {
    const lines = [
      'PSB. inFamous 2',
      'Metal Gear Solid®4 :Guns of the Patriots',
      'ARMORED CORE 4',
      'PS3 Armored Core° V',
      'PSB3. ARMORED CORE: VERDICT DAY',
      'DARK SOULS',
      'Netwark',
    ].map((text, block) => ({ text, block }))
    expect(titlesFromSpines(lines)).toEqual([
      'inFamous 2',
      'Metal Gear Solid 4: Guns of the Patriots',
      'ARMORED CORE 4',
      'Armored Core V',
      'ARMORED CORE: VERDICT DAY',
      'DARK SOULS',
    ])
    expect(ocrVariants('HDARKNESS II', 'HDARKNESS II')).toContain('DARKNESS II')
    expect(ocrVariants('TALES OF GRACESf', 'TALES OF GRACESf')).toContain('TALES OF GRACES f')
    expect(ocrVariants('SOUTH PARK : LE BÂTON DE LA VÉRITÉM !', 'SOUTH PARK: LE BÂTON DE LA VÉRITÉM !')).toContain(
      'SOUTH PARK: LE BÂTON DE LA VÉRITÉ !',
    )
  })

  it('rangée PS2 : ōkami gardé, « || » lu II, préfixe de code mal lu écarté', () => {
    const lines = ['õkami"', 'AE PlayStation.2 Soulcalibur" ||', 'PlayStation.2 God of War"', 'SGES'].map((text, block) => ({
      text,
      block,
    }))
    expect(titlesFromSpines(lines)).toEqual(['õkami', 'Soulcalibur II', 'God of War'])
  })

  it('pile PS1 : ™ collé en capitales, VIL lu VII, deux boîtes du même jeu', () => {
    const band = (top: number) => ({ left: 300, top, right: 1400, bottom: top + 70 })
    const lines = [
      { text: 'THEME PARKTM WORLD', block: 0, pass: 0, box: band(380) },
      { text: 'FINAL FANTASY° VII', block: 1, pass: 0, box: band(1150) },
      { text: 'PlayStation FINAL FANTASY° VIL', block: 2, pass: 0, box: band(1280) },
      { text: 'S3TS', block: 3, pass: 0, box: band(1500) },
    ]
    expect(titlesFromSpines(lines)).toEqual(['THEME PARK WORLD', 'FINAL FANTASY VII', 'FINAL FANTASY VII'])
    expect(ocrVariants('STAR OCEANTH THE SECOND STORY', 'STAR OCEANTH THE SECOND STORY')).toContain('STAR OCEAN THE SECOND STORY')
    expect(ocrVariants('FINAL FANTASY, ORIGINS', 'FINAL FANTASY, ORIGINS')).toContain('FINAL FANTASY ORIGINS')
  })

  it('garde le code du jeu quand il contredit le titre lu, sans réparation possible', () => {
    const lookup = (c: string) => (c === 'SCES50491' ? { title: 'Final Fantasy X', platform: 'ps2' as const } : undefined)
    const box = { left: 100, top: 100, right: 160, bottom: 900 }
    const titles = [{ title: 'Primal', box }]
    const read = [
      { code: 'SCES50491', box: { left: 100, top: 950, right: 160, bottom: 1000 }, title: 'Final Fantasy X', platform: 'ps2' as const },
    ]
    expect(checkSerials(titles, read, lookup).map((s) => s.title)).toEqual(['Final Fantasy X'])
  })

  it('associe un préfixe en fin de ligne après l’éditeur au numéro en dessous (TOBAL No.1)', () => {
    const lines = [
      { text: 'SOURESOFT SLPs', box: { left: 690, top: 930, right: 730, bottom: 1240 } },
      { text: '00400-~1', box: { left: 690, top: 1245, right: 730, bottom: 1340 } },
    ]
    expect(findSerials(lines).map((s) => s.code)).toEqual(['SLPS00400'])
  })

  it('rangée PS3 : un coffret de deux jeux donne un seul objet', () => {
    const band = (left: number) => ({ left, top: 500, right: left + 40, bottom: 1250 })
    const titles = [
      { title: 'TALES OF SYMPHONIA CHRONICLES', box: band(1320) },
      { title: 'TALES OF GRACES', box: { left: 1280, top: 640, right: 1310, bottom: 1120 } },
      { title: 'ARMORED CORE 4', box: band(1400) },
    ]
    const serial = {
      code: 'BLES02156',
      box: { left: 1325, top: 1415, right: 1360, bottom: 1460 },
      title: 'Tales of Symphonia Chronicles + Tales of Graces f',
      platform: 'ps3' as const,
    }
    expect(mergeSerials(titles, [serial]).map((i) => i.title)).toEqual([serial.title, 'ARMORED CORE 4'])
    expect(titlesFromSpines([{ text: 'PB. Knights Contract' }, { text: 'sOUTH PARK™: LE BÂTON DE LA VÉRITÉ" 9E' }])).toEqual([
      'Knights Contract',
      'SOUTH PARK: LE BÂTON DE LA VÉRITÉ 9E',
    ])
    expect(ocrVariants('SOUTH PARK: LE BÂTON DE LA VÉRITÉ 9E', 'SOUTH PARK: LE BÂTON DE LA VÉRITÉ 9E')).toContain(
      'SOUTH PARK: LE BÂTON DE LA VÉRITÉ',
    )
  })

  it('ne déforme pas de vrais titres (cas trouvés avec l’export de la collection, 15/12)', () => {
    for (const t of [
      'Clair Obscur: Expedition 33 (Original Soundtrack)',
      '(What’s the Story) Morning Glory?',
      "Jazz And '80s",
      'Cosmic Machine: A Voyage Across French Cosmic & Electronic Avantgarde 70s-80s',
      "L'anniversaire de Kim Jong-Il",
      'Elle(s)',
    ])
      expect(cleanOcrTitle(t)).toBe(t)
    expect(cleanOcrTitle('FINAL FANTASY VIL')).toBe('FINAL FANTASY VII')
    expect(cleanOcrTitle('Sword)')).toBe('Sword')
  })

  it('propose les bonnes variantes de lecture', () => {
    expect(ocrVariants('FINAL FANTASY XI THE ZODIAC AGE', 'FINAL FANTASY XI THE ZODIAC AGE')).toContain('FINAL FANTASY XII THE ZODIAC AGE')
    expect(ocrVariants('STAR 0CEAN THE SECOND STORY RH', 'STAR OCEAN THE SECOND STORY RH')).toContain('STAR OCEAN THE SECOND STORY R')
    expect(ocrVariants('ARMST™', 'ARMST')).toContain('ARMS')
    expect(ocrVariants('Super Mario Odyssey', 'Super Mario Odyssey')).toEqual([])
    expect(ocrVariants('0ZHeavenly Sword', 'OZHeavenly Sword')).toContain('Heavenly Sword')
  })
})
