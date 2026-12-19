import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import { borrowers, isLate, itemPhrase, lateCount, reminderMessage, weeksSince } from './loans'

// « Prêtés » (lot G) : regroupement par personne, rappel, message de relance.

const DAY = 24 * 3600 * 1000
const NOW = new Date(2026, 11, 19, 12).getTime()
let n = 0
const item = (extra: Partial<Cd>): Cd => ({ id: `l${++n}`, title: `T${n}`, media: 'livre', ...extra }) as Cd
/** Espaces insécables du français remplacés par des espaces simples (pour comparer). */
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ')
const lent = (to: string, daysAgo: number, extra: Partial<Cd> = {}) => item({ loan: { to, at: NOW - daysAgo * DAY }, ...extra })

describe('par personne', () => {
  it('regroupe sans tenir compte des majuscules, le plus ancien prêt d’abord', () => {
    const all = [lent('Julie', 10), lent('Paul', 60), lent('paul ', 30), item({})]
    const list = borrowers(all)
    expect(list.map((b) => b.name)).toEqual(['Paul', 'Julie'])
    expect(list[0].items.map((c) => c.loan!.to)).toEqual(['Paul', 'paul '])
    expect(list[0].since).toBe(NOW - 60 * DAY)
    expect(weeksSince(list[0].since, NOW)).toBe(8)
  })
})

describe('rappel', () => {
  it('compte les prêts en retard, sauf si fermé ou désactivé', () => {
    const all = [lent('Paul', 50), lent('Julie', 10)]
    expect(isLate(all[0], 6, NOW)).toBe(true)
    expect(isLate(all[1], 6, NOW)).toBe(false)
    expect(lateCount(all, 6, 0, NOW)).toBe(1)
    expect(lateCount(all, 1, 0, NOW)).toBe(2)
    expect(lateCount(all, 0, 0, NOW)).toBe(0)
    expect(lateCount(all, 6, NOW + DAY, NOW)).toBe(0)
  })
})

describe('message de relance', () => {
  it('nomme chaque objet selon son genre', () => {
    expect(plain(itemPhrase(item({ title: 'Dune' })))).toBe('mon livre « Dune »')
    expect(plain(itemPhrase(item({ title: 'Blacksad', bookKind: 'bd' })))).toBe('ma BD « Blacksad »')
    expect(plain(itemPhrase(item({ title: 'Alien', media: 'video' })))).toBe('mon film « Alien »')
  })

  it('un seul message pour tous les objets de la personne', () => {
    const a = lent('Paul', 66, { title: 'Le Nom du vent' })
    const b = lent('Paul', 66, { title: 'Interstellar', media: 'video' })
    const msg = plain(reminderMessage(borrowers([a, b])[0], NOW))
    expect(msg).toContain('Coucou Paul')
    expect(msg).toContain('mon livre « Le Nom du vent » et mon film « Interstellar »')
    expect(msg).toContain('prêt du 14 octobre')
    const c = lent('Paul', 3, { title: 'Dune' })
    expect(plain(reminderMessage(borrowers([a, c])[0], NOW))).toContain('prêtés depuis le 14 octobre')
  })
})
