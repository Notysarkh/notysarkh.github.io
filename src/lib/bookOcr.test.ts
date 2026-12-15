import { describe, expect, it } from 'vitest'
import { bookItems, isGarbled } from './bookOcr'
import type { OcrBox, OcrTextLine } from './ocrItems'

// Lignes réelles lues par ML Kit sur deux photos de livres (15/12/2026), avec leur place approximative sur la photo.
const at = (text: string, left: number, top: number, right: number, bottom: number, block?: number): OcrTextLine => ({
  text,
  pass: 0,
  ...(block !== undefined ? { block } : {}),
  box: { left, top, right, bottom } satisfies OcrBox,
})

describe('livres sans clé : regroupement par tranche ou couverture', () => {
  it('écarte le texte lu à l’envers ou de travers', () => {
    expect(isGarbled('anVNAREINVHGIIS')).toBe(true)
    expect(isGarbled('NV ld 8anIHEon')).toBe(true)
    expect(isGarbled('Blue Zones Kitchen')).toBe(false)
    expect(isGarbled('WipEout')).toBe(false)
  })

  it('rangée de livres de cuisine debout : titre + auteur par tranche, éditeurs écartés', () => {
    const lines = [
      at('anVNAREINVHGIIS', 20, 780, 110, 1700),
      at('GEOCDAS', 130, 1660, 230, 1690),
      at('APHIC', 130, 1640, 220, 1660),
      at('BMK', 445, 930, 495, 1050),
      at("CUISINES D'AFRIQUE DE PARIS A BAMAKO", 500, 300, 530, 780),
      at('Eliane Cheung', 640, 580, 660, 760),
      at("A la table d'une faite chinoise", 585, 790, 625, 1300),
      at('Sandra Thomann', 795, 325, 975, 360),
      at('JE CUISINE', 800, 450, 940, 475, 9),
      at('2 HEURES', 800, 478, 930, 500, 9),
      at('LE WEEK-END', 805, 505, 930, 525, 9),
      at('ET JE SUIS', 810, 530, 930, 550, 9),
      at('TOP ORGANISÉ !', 800, 555, 945, 578, 9),
      at('LAROUSSE', 600, 1760, 800, 1800),
      at("JE BATCH COOK TOUTE L'ANNÉE", 715, 740, 790, 1590),
      at('Bill', 1070, 545, 1100, 565),
      at('Leung', 1060, 570, 1110, 592),
      at('Judy', 1065, 620, 1100, 640),
      at('Leung', 1060, 645, 1110, 667),
      at('Sarah', 1060, 695, 1105, 715),
      at('Leung', 1060, 720, 1110, 742),
      at('Kaitlin', 1055, 770, 1110, 790),
      at('Leung', 1060, 795, 1110, 817),
      at('The', 990, 935, 1080, 985),
      at('Woks', 965, 1020, 1090, 1080),
      at('of', 990, 1120, 1040, 1170),
      at('Life', 955, 1215, 1050, 1270),
      at('Recipes', 935, 1395, 1025, 1420),
      at('to Know', 935, 1425, 1025, 1450),
      at('Potter', 930, 1890, 970, 1905),
    ]
    expect(bookItems(lines).map((b) => [b.title, b.creator ?? ''])).toEqual([
      ["CUISINES D'AFRIQUE DE PARIS A BAMAKO", ''],
      ["A la table d'une faite chinoise", 'Eliane Cheung'],
      ["JE BATCH COOK TOUTE L'ANNÉE", 'Sandra Thomann'],
      ['The Woks of Life', 'Bill Leung'],
    ])
  })

  it('couvertures posées à plat : lignes d’une même couverture réunies, pas de mélange entre voisines', () => {
    const lines = [
      at('Requiem', 355, 250, 500, 295, 1),
      at('pour Gaza', 420, 295, 490, 320, 1),
      at('Palestine enante', 155, 325, 265, 340),
      at('SALOMÉ SAOUE', 390, 470, 460, 485),
      at('CEST DẠNS', 360, 488, 470, 510, 4),
      at('VOTRE TETE', 365, 510, 470, 530, 4),
      at('LES', 565, 480, 600, 500),
      at('BOUTS', 560, 500, 620, 520),
      at('DE BOIS DE', 505, 520, 640, 545),
      at('DIEU', 580, 545, 630, 565),
      at('PLUIE', 60, 650, 120, 670),
      at('ALCIDE', 65, 672, 140, 695),
      at('MON PEUPLE', 320, 655, 400, 672),
      at('VIVRA', 320, 673, 370, 690),
    ]
    expect(bookItems(lines).map((b) => [b.title, b.creator ?? ''])).toEqual([
      ['Requiem pour Gaza', ''],
      ['Palestine enante', ''],
      ['CEST DẠNS VOTRE TETE', 'SALOMÉ SAOUE'],
      ['LES BOUTS DE BOIS DE DIEU', ''],
      ['PLUIE ALCIDE', ''],
      ['MON PEUPLE VIVRA', ''],
    ])
  })
})
