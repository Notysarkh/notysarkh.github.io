import { describe, expect, it } from 'vitest'
import { createScanFilter, type Detection } from './scanFilter'

const center = { x: 300, y: 300 }
const at = (rawValue: string, y: number): Detection => ({ rawValue, boundingBox: { x: 200, y: y - 50, width: 200, height: 100 } })
const A = '5099902987125'
const B = '3259130172423'

describe('codes-barres vus par la caméra', () => {
  it('un code est accepté à la 2e lecture, puis pas répété pendant 4 s', () => {
    const accept = createScanFilter()
    expect(accept([at(A, 300)], center, 0)).toBeUndefined()
    expect(accept([at(A, 300)], center, 100)).toBe(A)
    expect(accept([at(A, 300)], center, 200)).toBeUndefined()
    expect(accept([at(A, 300)], center, 300)).toBeUndefined()
    expect(accept([at(A, 300)], center, 5000)).toBeUndefined()
    expect(accept([at(A, 300)], center, 5100)).toBe(A)
  })

  it('deux codes dans le cadre : celui du centre est lu (avant : aucun des deux)', () => {
    const accept = createScanFilter()
    const both = [at(B, 500), at(A, 320)]
    expect(accept(both, center, 0)).toBeUndefined()
    expect(accept(both, center, 100)).toBe(A)
  })

  it('une lecture fausse isolée ne passe pas et n’annule pas la bonne', () => {
    const accept = createScanFilter()
    expect(accept([at(A, 300)], center, 0)).toBeUndefined()
    // clé de contrôle juste par hasard, lue une seule fois
    expect(accept([at(B, 300)], center, 100)).toBeUndefined()
    expect(accept([at('5099902987126', 300)], center, 150)).toBeUndefined()
    expect(accept([at(A, 300)], center, 200)).toBe(A)
  })

  it('relu trop tard : il faut recommencer', () => {
    const accept = createScanFilter()
    accept([at(A, 300)], center, 0)
    expect(accept([at(A, 300)], center, 1600)).toBeUndefined()
    expect(accept([at(A, 300)], center, 1700)).toBe(A)
  })
})
