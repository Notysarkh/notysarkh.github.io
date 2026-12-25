import { describe, expect, it } from 'vitest'
import { isFold, railSide } from './foldable'

const size = (width: number, height: number) => ({ width, height })

describe('Téléphone pliant', () => {
  it('voit le pliage de l’iPhone Duo, dans les deux sens', () => {
    expect(isFold(size(466, 678), size(951, 669))).toBe(true)
    expect(isFold(size(669, 951), size(466, 678))).toBe(true)
    expect(isFold(size(678, 466), size(951, 669))).toBe(true)
  })
  it('ne prend pas une rotation ni le clavier pour un pliage', () => {
    expect(isFold(size(402, 874), size(874, 402))).toBe(false)
    expect(isFold(size(951, 669), size(669, 951))).toBe(false)
    expect(isFold(size(402, 874), size(402, 380))).toBe(false)
  })
  it('trouve la bande système, d’un seul côté', () => {
    expect(railSide({ left: 0, right: 84 })).toBe('right')
    expect(railSide({ left: 84, right: 0 })).toBe('left')
  })
  it('laisse les téléphones ordinaires tranquilles, debout ou en largeur', () => {
    expect(railSide({ left: 0, right: 0 })).toBeUndefined()
    expect(railSide({ left: 62, right: 62 })).toBeUndefined()
    expect(railSide({ left: 48, right: 0 })).toBeUndefined()
  })
})
