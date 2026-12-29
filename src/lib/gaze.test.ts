import { describe, expect, it } from 'vitest'
import { gazeTo, nextBlink } from './gaze'

describe('le regard de Mwa', () => {
  const eye = { x: 100, y: 100 }
  it('va vers le doigt, sans sortir de l’œil', () => {
    expect(gazeTo(eye, { x: 900, y: 100 })).toEqual({ x: 1, y: 0 })
    expect(gazeTo(eye, { x: 100, y: 20 })).toEqual({ x: 0, y: -0.5 })
    const far = gazeTo(eye, { x: 5000, y: -3000 })
    expect(Math.hypot(far.x, far.y)).toBeCloseTo(1)
  })
  it('doigt posé sur la mascotte : regard droit devant', () => {
    expect(gazeTo(eye, eye)).toEqual({ x: 0, y: 0 })
  })
  it('cligne à intervalles irréguliers, jamais en rafale', () => {
    expect(nextBlink(0)).toBe(2500)
    expect(nextBlink(1)).toBe(6500)
  })
})
