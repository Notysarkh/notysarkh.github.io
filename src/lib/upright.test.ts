import { expect, test } from 'vitest'
import { heldAngle, uprightTurn } from './upright'

// Écran bloqué debout (téléphone) : c'est le capteur qui dit comment la photo est tournée.
test('photo prise couché : le bon quart de tour, et rien quand l’écran a déjà tourné', () => {
  const G = 9.8
  // Haut du téléphone à gauche, puis à droite, puis tête en bas.
  expect(heldAngle(G, 0.5)).toBe(90)
  expect(heldAngle(-G, 0.5)).toBe(270)
  expect(heldAngle(0.5, -G)).toBe(180)
  expect(heldAngle(0.5, G)).toBe(0)
  expect(uprightTurn(90, 0)).toBe(270)
  expect(uprightTurn(270, 0)).toBe(90)
  // Tablette, ou téléphone dont l'écran tourne encore.
  for (const a of [0, 90, 180, 270]) expect(uprightTurn(a, a)).toBe(0)
  // Posé à plat ou en biais : on ne sait pas, le dernier sens reste.
  expect(heldAngle(1, 1)).toBeUndefined()
  expect(heldAngle(6.5, 6.5)).toBeUndefined()
})
