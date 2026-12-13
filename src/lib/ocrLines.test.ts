import { describe, expect, it } from 'vitest'
import { cleanOcrLines } from './ocrLines'

// Lecture sans clé : tri des lignes lues par l'OCR local.

describe('cleanOcrLines', () => {
  it('garde les lignes sûres, sans doublon ni bruit, dans l’ordre de lecture', () => {
    const lines = cleanOcrLines([
      { text: 'Daft Punk  Discovery ', score: 0.93 },
      { text: 'ueod ameuy', score: 0.41 }, // mauvais sens de lecture
      { text: '|', score: 0.99 }, // trait, reflet
      { text: 'Amélie Poulain', score: 0.8 },
      { text: 'Amelie Poulain', score: 0.95 }, // même texte lu dans l'autre sens : le meilleur score l'emporte
    ])
    expect(lines).toEqual([
      { text: 'Daft Punk Discovery', score: 0.93 },
      { text: 'Amelie Poulain', score: 0.95 },
    ])
  })

  it('seuil réglable', () => {
    expect(cleanOcrLines([{ text: 'Metroid Prime', score: 0.6 }], 0.5)).toHaveLength(1)
    expect(cleanOcrLines([{ text: 'Metroid Prime', score: 0.6 }])).toHaveLength(0)
  })
})
