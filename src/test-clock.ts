import { afterAll, beforeAll, vi } from 'vitest'

/**
 * Tests : une horloge simulée qui saute d'elle-même au prochain rendez-vous. Le délai entre deux demandes à une base en ligne
 * est respecté dans l'ordre et en durée, mais personne n'attend pour de vrai. À appeler une fois, en haut du fichier.
 */
export function useFastClock(): void {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setTimerTickMode('nextTimerAsync')
  })
  afterAll(() => {
    vi.useRealTimers()
  })
}
