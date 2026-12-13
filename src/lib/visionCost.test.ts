import { describe, expect, it } from 'vitest'
import { addVisionCost, visionCostUsd } from './visionCost'

// Coût estimé d'une lecture de photo (tarifs Haiku 5.5).

describe('visionCostUsd', () => {
  it('compte entrée, sortie et cache au tarif normal', () => {
    // 2 500 jetons d'entrée (photo + consignes) et 600 de sortie : 0,00025 + 0,0003 = 0,00055 $.
    expect(visionCostUsd({ input_tokens: 2500, output_tokens: 600 })).toBeCloseTo(0.00055, 8)
    expect(
      visionCostUsd({ input_tokens: 2000, output_tokens: 0, cache_creation_input_tokens: 800, cache_read_input_tokens: null }),
    ).toBeCloseTo(0.0003, 8)
    expect(visionCostUsd({ input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000 })).toBeCloseTo(0.00001, 8)
  })

  it('multiplie tout par 5 au-delà de 100 000 jetons d’entrée', () => {
    expect(visionCostUsd({ input_tokens: 100_001, output_tokens: 0 })).toBeCloseTo(0.0500005, 8)
    expect(visionCostUsd({ input_tokens: 100_000, output_tokens: 0 })).toBeCloseTo(0.01, 8)
  })
})

describe('addVisionCost', () => {
  it('cumule et garde la date de début', () => {
    const a = addVisionCost({ usd: 0, photos: 0, since: 0 }, { input_tokens: 1000, output_tokens: 0 }, 42)
    expect(a).toEqual({ usd: 0.0001, photos: 1, since: 42 })
    const b = addVisionCost(a, { input_tokens: 1000, output_tokens: 0 }, 99)
    expect(b.photos).toBe(2)
    expect(b.since).toBe(42)
    expect(b.usd).toBeCloseTo(0.0002, 8)
  })
})
