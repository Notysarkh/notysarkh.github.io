import { describe, expect, it } from 'vitest'
import { findSerials, platformOfCode } from './consoleSerials'
import { mergeSerials, platformFromSerial } from './ocrItems'

const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom })

describe('codes produit Sony', () => {
  it('lit un code sur une ligne, même mal lu', () => {
    expect(
      findSerials([
        { text: 'SLES-02081' },
        { text: 'SLPS 02364~5' },
        { text: '(SLPM 86105~7)' },
        { text: 'BCES 00510/P' },
        { text: 'ULES O1270' },
      ]).map((s) => s.code),
    ).toEqual(['SLES02081', 'SLPS02364', 'SLPM86105', 'BCES00510', 'ULES01270'])
  })

  it('associe un préfixe au numéro juste en dessous, pas à celui de la tranche voisine', () => {
    const lines = [
      { text: 'BLES', box: box(100, 1330, 140, 1350) },
      { text: 'BLES', box: box(220, 1330, 260, 1350) },
      { text: '01016', box: box(98, 1352, 142, 1372) },
      { text: '00902', box: box(218, 1352, 262, 1372) },
      { text: '1085949', box: box(100, 1380, 140, 1390) },
    ]
    expect(findSerials(lines).map((s) => s.code)).toEqual(['BLES01016', 'BLES00902'])
  })

  it('donne la console : PS1 ou PS2 selon le numéro', () => {
    expect(platformOfCode('SLES02688')).toBe('ps1')
    expect(platformOfCode('SLES50114')).toBe('ps2')
    expect(platformOfCode('SLUS20062')).toBe('ps2')
    expect(platformOfCode('SLPM86105')).toBe('ps1')
    expect(platformOfCode('SLPM65000')).toBe('ps2')
    expect(platformOfCode('BLES01016')).toBe('ps3')
    expect(platformOfCode('ULES01505')).toBe('psp')
    expect(platformOfCode('PCSB00245')).toBe('vita')
    expect(platformFromSerial('SCES 50491')).toBe('ps2')
    expect(platformFromSerial('BLES')).toBe('ps3')
    expect(platformFromSerial('SLES')).toBeUndefined()
  })

  it('remplace le titre lu sur la même tranche, ajoute un code sans titre lu', () => {
    const titles = [
      { title: 'GRAN TURISMO 2', box: box(300, 200, 1100, 250) },
      { title: 'TENCHU 2', box: box(600, 480, 1000, 540) },
      // Japonais lu en lettres sur la tranche de Gran Turismo 2 : absorbé par le code.
      { title: 'HARYà', box: box(1150, 205, 1250, 245) },
    ]
    const serials = [
      { code: 'SCES02380', box: box(330, 195, 360, 260), title: 'Gran Turismo 2', platform: 'ps1' as const },
      { code: 'SLPS02364', box: box(2000, 900, 2030, 960), title: 'Chrono Cross', platform: 'ps1' as const },
    ]
    expect(mergeSerials(titles, serials)).toEqual([
      { title: 'Gran Turismo 2', platform: 'ps1', fromSerial: 'SCES02380', index: 0 },
      { title: 'TENCHU 2', index: 1 },
      { title: 'Chrono Cross', platform: 'ps1', fromSerial: 'SLPS02364' },
    ])
  })
})
