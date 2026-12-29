import { describe, expect, it } from 'vitest'
import { CRIES, vary } from './voice'

describe('la voix de Mwa', () => {
  it('reste très courte, pour enchaîner les scans', () => {
    expect(CRIES.ok[0].duration).toBeLessThanOrEqual(0.1)
    for (const drops of Object.values(CRIES)) for (const d of drops) expect(d.at + d.duration).toBeLessThanOrEqual(0.25)
  })
  it('garde trois sons différents : une goutte, deux gouttes, une goutte qui descend', () => {
    expect(CRIES.ok).toHaveLength(1)
    expect(CRIES.ok[0].to).toBeGreaterThan(CRIES.ok[0].from)
    expect(CRIES.warn).toHaveLength(2)
    expect(CRIES.error[0].to).toBeLessThan(CRIES.error[0].from)
  })
  it('varie à peine d’un scan à l’autre', () => {
    expect(vary(0)).toBeCloseTo(0.98)
    expect(vary(1)).toBeCloseTo(1.02)
  })
})
