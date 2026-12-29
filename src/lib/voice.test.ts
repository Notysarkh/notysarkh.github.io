import { describe, expect, it } from 'vitest'
import { CRIES } from './voice'

describe('la voix de Mwa', () => {
  it('reste courte, pour enchaîner les scans', () => {
    expect(CRIES.ok.duration).toBeLessThanOrEqual(0.25)
    for (const cry of Object.values(CRIES)) expect(cry.duration).toBeLessThanOrEqual(0.4)
  })
  it('commence et finit en silence, sans claquement, et n’a jamais de valeur nulle', () => {
    for (const { volume, pitch, mouth, duration } of Object.values(CRIES)) {
      expect(volume[0]).toEqual([0, 0.001])
      expect(volume.at(-1)).toEqual([duration, 0.001])
      // Une rampe exponentielle refuse zéro.
      for (const track of [volume, pitch, ...mouth]) expect(track.every(([, v]) => v > 0)).toBe(true)
    }
  })
  it('garde trois sons différents : « déjà là » monte, « illisible » est grave', () => {
    expect(CRIES.warn.pitch.at(-1)![1]).toBeGreaterThan(CRIES.warn.pitch[0][1])
    expect(CRIES.ok.pitch.at(-1)![1]).toBeLessThan(CRIES.warn.pitch.at(-1)![1])
    expect(Math.max(...CRIES.error.pitch.map(([, v]) => v))).toBeLessThan(300)
  })
})
